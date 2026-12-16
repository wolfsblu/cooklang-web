<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import {
		ArrowLeftIcon,
		CarrotIcon,
		ChevronDownIcon,
		ChevronUpIcon,
		CookingPotIcon,
		InfoIcon,
		ListOrderedIcon
	} from '@lucide/svelte';
	import type { ImageRef, RecipeDisplay, StepDisplay, ActiveTimer } from '#lib/types/recipe.js';
	import {
		formatTimeRemaining,
		isTimerExpired,
		parseTimerQuantity,
		remainingSecondsAt,
		resumedEndsAt
	} from '#lib/utils/timer.js';
	import { formatScale } from '#lib/utils/scale.js';
	import { countLabel, pluralize } from '#lib/utils/pluralize.js';
	import { playAlertSound, unlockAudio } from '#lib/utils/audio.js';
	import { acquireWakeLock, isWakeLockSupported, releaseWakeLock } from '#lib/utils/wake-lock.js';
	import Page from '#lib/components/ui/Page.svelte';
	import RecipeMeta from './RecipeMeta.svelte';
	import RecipeIngredients from './RecipeIngredients.svelte';
	import RecipeCookware from './RecipeCookware.svelte';
	import RecipeSteps from './RecipeSteps.svelte';
	import RecipeImageStrip from './RecipeImageStrip.svelte';
	import RecipeImageDialog from './RecipeImageDialog.svelte';
	import RecipeCoverImage from './RecipeCoverImage.svelte';
	import RecipeActionBar from './RecipeActionBar.svelte';
	import CookWorkbench from './cook/CookWorkbench.svelte';

	interface Props {
		recipe: RecipeDisplay;
		scale: number;
		/** Unscaled, from the index -- `recipe.servings` has the scale applied. */
		baseServings: number | null;
		slug: string;
		/** The recipe's path within the recipe directory, shown in the title bar. */
		relPath?: string;
		image?: ImageRef | null;
		stepImages?: Record<string, ImageRef | null>;
		inShoppingList?: boolean;
		listedScale?: number | null;
	}

	const {
		recipe,
		scale,
		baseServings,
		slug,
		relPath = '',
		image = null,
		stepImages = {},
		inShoppingList = false,
		listedScale = null
	}: Props = $props();

	// URL-derived state
	const cookMode = $derived(page.url.searchParams.has('cook'));

	// The sidebar is a permanent pane from `lg`; below that it is a collapsed
	// panel, so the instructions keep the viewport rather than following a long
	// ingredient list.
	let detailsOpen = $state(false);
	let imageDialogOpen = $state(false);

	type PanelTab = 'details' | 'ingredients' | 'cookware';
	let panelTab = $state<PanelTab>('details');

	// Below `lg` the panel shows one of these at a time instead of stacking
	// everything, so a long ingredient list does not sit between the tabs and
	// the cookware. Empty panes are left out entirely.
	const panelTabs = $derived([
		{ id: 'details' as const, label: 'Details', icon: InfoIcon, count: null as number | null },
		...(recipe.ingredients.length > 0
			? [
					{
						id: 'ingredients' as const,
						label: 'Ingredients',
						icon: CarrotIcon,
						count: recipe.ingredients.length
					}
				]
			: []),
		...(recipe.cookware.length > 0
			? [
					{
						id: 'cookware' as const,
						label: 'Cookware',
						icon: CookingPotIcon,
						count: recipe.cookware.length
					}
				]
			: [])
	]);

	$effect(() => {
		if (!panelTabs.some((tab) => tab.id === panelTab)) panelTab = 'details';
	});

	function onTabKeydown(event: KeyboardEvent, index: number) {
		if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
		event.preventDefault();

		const step = event.key === 'ArrowRight' ? 1 : -1;
		const next = (index + step + panelTabs.length) % panelTabs.length;
		panelTab = panelTabs[next].id;
		detailsOpen = true;

		const tabs = (
			event.currentTarget as HTMLElement
		).parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
		tabs?.[next]?.focus();
	}

	/** A tab opens its pane; tapping the active tab again closes the panel. */
	function selectPanelTab(tab: PanelTab) {
		if (panelTab === tab && detailsOpen) {
			detailsOpen = false;
			return;
		}

		panelTab = tab;
		detailsOpen = true;
	}

	const servingsSummary = $derived.by(() => {
		const servings = recipe.servings;
		if (servings === undefined || servings === null || servings === '') return null;
		return `${servings} ${pluralize(Number(servings), 'serving')}`;
	});

	function minutes(value: number): string {
		if (value < 60) return `${value} min`;

		const hours = Math.floor(value / 60);
		const rest = value % 60;
		return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
	}

	const timeSummary = $derived.by(() => {
		const time = recipe.time;
		if (!time) return null;
		if (typeof time === 'number') return time > 0 ? minutes(time) : null;

		const total = (time.prep_time ?? 0) + (time.cook_time ?? 0);
		return total > 0 ? minutes(total) : null;
	});

	// Get step from URL or default to 1
	function getStepFromURL(): number {
		const stepParam = page.url.searchParams.get('step');
		return stepParam ? parseInt(stepParam, 10) || 1 : 1;
	}

	// The URL is the source of truth for the current step -- every navigation
	// control writes to it -- so this derives from the URL rather than keeping a
	// copy in $state and syncing it back with an effect.
	const currentStep = $derived(getStepFromURL());

	// Ephemeral hover state
	let hoveredIngredientIndex = $state<number | null>(null);
	let hoveredCookwareIndex = $state<number | null>(null);

	// Which way the current step change is travelling. The step pane uses this
	// to slide in from the same direction as the swipe or the arrow key.
	let stepDirection = $state<'next' | 'previous'>('next');

	// Timer state
	let activeTimers = $state<ActiveTimer[]>([]);
	let audioEnabled = $state(true);
	let showTimersPanel = $state(false);
	let timersExpanded = $state(true);
	// Custom timer ids must not collide with the recipe's `timer-step-index`
	// ids, and they need no step number at all.
	let customTimerSequence = 0;

	// `Date.now()` is not reactive, so the tick writes it here and every display
	// value is derived from it. Timers themselves store an expiry timestamp, so
	// a tab that was frozen in the background snaps to the right value instead
	// of resuming a counter from where it stopped.
	let now = $state(Date.now());
	// Expiry is an edge, not a level: this makes the alert fire once even though
	// the display keeps deriving `0` on every later tick.
	const alertedTimerIds = new Set<string>();

	const timerStorageKey = $derived(`cooklang:cook-timers:${slug}`);
	const keepAwakeStorageKey = 'cooklang:keep-awake';

	function readKeepAwakePreference(): boolean {
		try {
			return localStorage.getItem(keepAwakeStorageKey) !== '0';
		} catch {
			return true;
		}
	}

	// Keep the display awake in cook mode so steps and timers stay readable
	// without touching the phone. The lock is re-requested on visibility change,
	// because the browser drops it whenever the page is hidden.
	let keepAwake = $state(true);
	// Feature detection and the stored preference are read on mount rather than
	// during SSR, where both are unknowable and would mismatch the hydrated DOM.
	let wakeLockSupported = $state(false);
	const wantWakeLock = $derived(cookMode && keepAwake);

	onMount(() => {
		wakeLockSupported = isWakeLockSupported();
		keepAwake = readKeepAwakePreference();
	});

	function restoreTimer(value: unknown): ActiveTimer | null {
		if (!value || typeof value !== 'object') return null;

		const timer = value as Record<string, unknown>;
		const status = timer.status;
		if (status !== 'running' && status !== 'paused') return null;
		if (typeof timer.id !== 'string' || timer.id.length === 0) return null;
		if (
			typeof timer.totalSeconds !== 'number' ||
			!Number.isFinite(timer.totalSeconds) ||
			timer.totalSeconds <= 0
		) {
			return null;
		}

		const totalSeconds = Math.round(timer.totalSeconds);
		const storedRemaining =
			typeof timer.remainingSeconds === 'number' && Number.isFinite(timer.remainingSeconds)
				? timer.remainingSeconds
				: totalSeconds;
		const remainingSeconds = Math.min(totalSeconds, Math.max(0, storedRemaining));

		const endsAt =
			status === 'running'
				? typeof timer.endsAt === 'number' && Number.isFinite(timer.endsAt)
					? timer.endsAt
					: Date.now() + remainingSeconds * 1000
				: null;

		return {
			id: timer.id,
			name: typeof timer.name === 'string' && timer.name.trim() ? timer.name : 'Timer',
			totalSeconds,
			remainingSeconds,
			endsAt,
			status,
			stepNumber:
				typeof timer.stepNumber === 'number' && Number.isFinite(timer.stepNumber)
					? timer.stepNumber
					: 0
		};
	}

	// Timers live only in cook mode, so they are restored there rather than on
	// every visit. Refreshing mid-roast is the common case.
	let timersRestored = $state(false);

	$effect(() => {
		if (timersRestored || !cookMode) return;
		timersRestored = true;

		try {
			const raw = localStorage.getItem(timerStorageKey);
			if (!raw) return;

			const stored: unknown = JSON.parse(raw);
			if (!Array.isArray(stored)) return;

			const restored = stored
				.map(restoreTimer)
				.filter((timer): timer is ActiveTimer => timer !== null);
			if (restored.length === 0) return;

			const at = Date.now();
			for (const timer of restored) {
				// Timers that expired while the page was closed were already
				// missed; show them as done without beeping on load.
				if (isTimerExpired(timer, at)) alertedTimerIds.add(timer.id);

				const custom = /^custom-(\d+)$/.exec(timer.id);
				if (custom) customTimerSequence = Math.max(customTimerSequence, Number(custom[1]));
			}

			activeTimers = restored;
			now = at;
			showTimersPanel = true;
			timersExpanded = true;
		} catch {
			// Corrupt or unavailable storage must never break cook mode.
		}
	});

	$effect(() => {
		if (!timersRestored) return;

		try {
			if (activeTimers.length === 0) {
				localStorage.removeItem(timerStorageKey);
			} else {
				localStorage.setItem(timerStorageKey, JSON.stringify(activeTimers));
			}
		} catch {
			// Private mode or a full quota; timers keep working in memory.
		}
	});

	function vibrate(): void {
		try {
			navigator.vibrate?.([200, 100, 200, 100, 200]);
		} catch {
			// Vibration is unsupported or blocked; the beep still fires.
		}
	}

	function syncTimerDisplay(): void {
		const at = Date.now();
		now = at;

		const expired = activeTimers.filter(
			(timer) => isTimerExpired(timer, at) && !alertedTimerIds.has(timer.id)
		);
		if (expired.length === 0) return;

		for (const timer of expired) alertedTimerIds.add(timer.id);
		if (audioEnabled) playAlertSound();
		vibrate();
	}

	const displayTimers = $derived(
		activeTimers.map((timer) => ({ ...timer, remainingSeconds: remainingSecondsAt(timer, now) }))
	);

	// A single interval for as long as something is actually counting down. It
	// depends on `now` rather than on `remainingSeconds`, so it stops once the
	// last deadline passes instead of ticking at a frozen `0:00` forever.
	const anyTimerRunning = $derived(
		activeTimers.some((timer) => timer.status === 'running' && !isTimerExpired(timer, now))
	);

	$effect(() => {
		if (!anyTimerRunning) return;

		// Snap immediately: a restored page, or a tab returning from the
		// background, must not wait for the first interval to be correct.
		syncTimerDisplay();

		const interval = setInterval(syncTimerDisplay, 1000);
		return () => clearInterval(interval);
	});

	$effect(() => {
		if (!wakeLockSupported || !wantWakeLock) return;

		void acquireWakeLock();
		return () => void releaseWakeLock();
	});

	// Flatten steps for index calculation
	const allSteps = $derived(
		recipe.sections.flatMap((section) =>
			section.content.filter((c): c is StepDisplay => c.type === 'step')
		)
	);

	const totalSteps = $derived(allSteps.length);

	// Get current step's ingredient/cookware indices
	const currentStepData = $derived(allSteps[currentStep - 1]);

	// $derived.by, not $derived(() => ...). The latter stores the function
	// itself, so every call site rebuilt the Set from scratch instead of
	// reading a memoized value.
	const currentStepIngredientIndices = $derived.by(() => {
		if (!cookMode || !currentStepData) return null;
		return new Set(
			currentStepData.items.filter((item) => item.type === 'ingredient').map((item) => item.index)
		);
	});

	const currentStepCookwareIndices = $derived.by(() => {
		if (!cookMode || !currentStepData) return null;
		return new Set(
			currentStepData.items.filter((item) => item.type === 'cookware').map((item) => item.index)
		);
	});

	// Active timer indices (for highlighting in steps). Only recipe timers use
	// the `timer-step-index` shape; custom timers must not light up an inline
	// timer that happens to share a numeric suffix.
	const activeTimerIndices = $derived.by(() => {
		const indices = new Set<number>();

		for (const timer of activeTimers) {
			const match = /^timer-\d+-(\d+)$/.exec(timer.id);
			if (match) indices.add(Number(match[1]));
		}

		return indices;
	});

	// The parser rescales the recipe, so this is a navigation rather than local
	// state. `reset: false` matters: the servings field applies as you type, and
	// without it every rescale would pull the caret out of the field you are
	// still typing in.
	function handleScale(newScale: number) {
		const url = new URL(page.url.href);
		url.searchParams.set('scale', String(newScale));
		goto(url.toString(), { replace: true, reset: false });
	}

	function toggleCookMode() {
		const url = new URL(page.url.href);
		if (cookMode) {
			url.searchParams.delete('cook');
			url.searchParams.delete('step');
			// Clear timers when exiting cook mode
			activeTimers = [];
			showTimersPanel = false;
			timersExpanded = true;
		} else {
			url.searchParams.set('cook', '');
			url.searchParams.set('step', '1');
		}
		goto(url.toString(), { replace: true });
	}

	function goToStep(step: number) {
		stepDirection = step >= currentStep ? 'next' : 'previous';
		const url = new URL(page.url.href);
		url.searchParams.set('step', String(step));
		goto(url.toString(), { replace: true, reset: false });
	}

	function goToPreviousStep() {
		if (currentStep > 1) {
			goToStep(currentStep - 1);
		}
	}

	function goToNextStep() {
		if (currentStep < totalSteps) {
			goToStep(currentStep + 1);
		}
	}

	// Timer controls
	function startTimer(index: number, name: string, quantity: string, stepNumber: number) {
		const totalSeconds = parseTimerQuantity(quantity);
		if (totalSeconds <= 0) return;

		const id = `timer-${stepNumber}-${index}`;

		// Don't add duplicate timers
		if (activeTimers.some((t) => t.id === id)) return;

		// Starting a timer is a user gesture, so it is the place to make the
		// alert audible later: mobile browsers keep audio suspended until then.
		unlockAudio();
		const at = Date.now();
		alertedTimerIds.delete(id);

		activeTimers = [
			...activeTimers,
			{
				id,
				name: name || `Timer (${quantity})`,
				totalSeconds,
				remainingSeconds: totalSeconds,
				endsAt: at + totalSeconds * 1000,
				status: 'running',
				stepNumber
			}
		];

		// Auto-open the panel, expanded, when the first timer starts.
		if (activeTimers.length === 1) {
			showTimersPanel = true;
			timersExpanded = true;
		}
	}

	function addCustomTimer(name: string, totalSeconds: number) {
		if (totalSeconds <= 0) return;

		unlockAudio();
		let id = `custom-${++customTimerSequence}`;
		// A restored timer from an earlier visit may already own this id.
		while (activeTimers.some((timer) => timer.id === id)) {
			id = `custom-${++customTimerSequence}`;
		}

		alertedTimerIds.delete(id);
		const at = Date.now();

		activeTimers = [
			...activeTimers,
			{
				id,
				name: name || `Timer ${formatTimeRemaining(totalSeconds)}`,
				totalSeconds,
				remainingSeconds: totalSeconds,
				endsAt: at + totalSeconds * 1000,
				status: 'running',
				// 0 means this timer was created by hand, not read from a step.
				stepNumber: 0
			}
		];

		showTimersPanel = true;
		timersExpanded = true;
	}

	function pauseTimer(id: string) {
		const at = Date.now();

		activeTimers = activeTimers.map((timer) =>
			timer.id === id
				? {
						...timer,
						status: 'paused' as const,
						remainingSeconds: remainingSecondsAt(timer, at),
						endsAt: null
					}
				: timer
		);
	}

	function resumeTimer(id: string) {
		const at = Date.now();

		activeTimers = activeTimers.map((timer) =>
			timer.id === id
				? {
						...timer,
						status: 'running' as const,
						endsAt: resumedEndsAt(timer.remainingSeconds, at)
					}
				: timer
		);

		// A resumed timer that had already finished may ring again.
		alertedTimerIds.delete(id);
	}

	function cancelTimer(id: string) {
		alertedTimerIds.delete(id);
		activeTimers = activeTimers.filter((t) => t.id !== id);
	}

	function toggleAudio() {
		// Turning sound back on is a gesture, so use it to unlock playback too.
		if (!audioEnabled) unlockAudio();
		audioEnabled = !audioEnabled;
	}

	function toggleKeepAwake() {
		keepAwake = !keepAwake;

		try {
			localStorage.setItem(keepAwakeStorageKey, keepAwake ? '1' : '0');
		} catch {
			// Preference just will not survive a reload.
		}
	}

	function toggleTimersPanel() {
		if (!showTimersPanel) {
			showTimersPanel = true;
			timersExpanded = true;
			return;
		}

		timersExpanded = !timersExpanded;
	}

	function toggleTimersExpanded() {
		timersExpanded = !timersExpanded;
	}

	// Keyboard navigation
	function handleKeydown(e: KeyboardEvent) {
		if (!cookMode) return;

		// Arrow keys belong to the text field while the user is editing the
		// servings count; the step must not change and the caret must stay put.
		const target = e.target as HTMLElement | null;
		const editing =
			target?.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target?.tagName ?? '');

		if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
			if (editing) return;
			e.preventDefault();
			if (e.key === 'ArrowLeft') goToPreviousStep();
			else goToNextStep();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			if (showTimersPanel && timersExpanded) {
				timersExpanded = false;
			} else {
				toggleCookMode();
			}
		}
	}

	/**
	 * The tab may have been frozen or discarded while a timer was counting.
	 * Snap every display to the clock and alert for anything that expired in
	 * the background. The wake lock is re-requested here because the browser
	 * releases it whenever the page is hidden.
	 */
	function handleVisibilityChange() {
		if (document.visibilityState !== 'visible') return;

		if (wakeLockSupported && wantWakeLock) void acquireWakeLock();
		syncTimerDisplay();
	}

	/** Restoring from the back/forward cache is the same situation as unfreezing. */
	function handlePageShow() {
		if (wakeLockSupported && wantWakeLock) void acquireWakeLock();
		syncTimerDisplay();
	}
</script>

<svelte:window
	onkeydown={handleKeydown}
	onvisibilitychange={handleVisibilityChange}
	onpageshow={handlePageShow}
/>

<!-- The workspace title bar renders this in the document view. Cook mode has
     its own title bar with cook-only actions. -->
{#snippet actionBar()}
	<RecipeActionBar
		{slug}
		{scale}
		title={recipe.title ?? 'Untitled Recipe'}
		{inShoppingList}
		{listedScale}
		onstartcooking={toggleCookMode}
	/>
{/snippet}

{#snippet recipePanes(tags: boolean)}
	<RecipeMeta {recipe} {baseServings} {scale} onscale={handleScale} showTags={tags} />
	<RecipeIngredients
		ingredients={recipe.ingredients}
		hoveredIndex={hoveredIngredientIndex}
		activeIndices={currentStepIngredientIndices}
		onhover={(i) => (hoveredIngredientIndex = i)}
	/>
	<RecipeCookware
		cookware={recipe.cookware}
		hoveredIndex={hoveredCookwareIndex}
		activeIndices={currentStepCookwareIndices}
		onhover={(i) => (hoveredCookwareIndex = i)}
	/>
{/snippet}

{#snippet steps()}
	<RecipeSteps
		sections={recipe.sections}
		{stepImages}
		{cookMode}
		{currentStep}
		{hoveredIngredientIndex}
		{hoveredCookwareIndex}
		activeIngredientIndices={currentStepIngredientIndices}
		activeCookwareIndices={currentStepCookwareIndices}
		{activeTimerIndices}
		onhoverIngredient={(i) => (hoveredIngredientIndex = i)}
		onhoverCookware={(i) => (hoveredCookwareIndex = i)}
		onstartTimer={startTimer}
	/>
{/snippet}

{#if cookMode}
	<!--
		Cook mode keeps the full-bleed shell (no rail, header or navigation) but
		uses the same workbench grammar as the rest of the app: a title bar,
		split panes, a docked timers panel and a status bar in one frame.
	-->
	<CookWorkbench
		{recipe}
		{slug}
		{relPath}
		{scale}
		{baseServings}
		{stepImages}
		{currentStep}
		direction={stepDirection}
		{timeSummary}
		{servingsSummary}
		{hoveredIngredientIndex}
		{hoveredCookwareIndex}
		activeIngredientIndices={currentStepIngredientIndices}
		activeCookwareIndices={currentStepCookwareIndices}
		{activeTimerIndices}
		timers={displayTimers}
		{audioEnabled}
		{keepAwake}
		{wakeLockSupported}
		timersPanelOpen={showTimersPanel}
		{timersExpanded}
		onhoverIngredient={(i) => (hoveredIngredientIndex = i)}
		onhoverCookware={(i) => (hoveredCookwareIndex = i)}
		onstartTimer={startTimer}
		onscale={handleScale}
		onprevious={goToPreviousStep}
		onnext={goToNextStep}
		ongoto={goToStep}
		onexit={toggleCookMode}
		ontoggletimers={toggleTimersPanel}
		ontoggleaudio={toggleAudio}
		ontogglewake={toggleKeepAwake}
		ontoggleexpanded={toggleTimersExpanded}
		onaddtimer={addCustomTimer}
		onpause={pauseTimer}
		onresume={resumeTimer}
		oncancel={cancelTimer}
	/>
{:else}
	<!--
		The recipe as a workbench, matching the aisles, pantry, shopping list and
		editor: a title bar, a details/ingredients sidebar and an instructions
		pane share one frame with hairline dividers, and a status bar closes the
		bottom edge. Only the sidebar and the instructions scroll.
	-->
	<Page full flush class="flex h-full min-h-0 flex-col">
		<div
			class="border-border bg-surface flex min-h-0 flex-1 flex-col overflow-hidden border border-t-0 md:border-l-0"
		>
			<!--
				On mobile the whole workbench scrolls as one column, so the cover
				image can move out of the way. The title bar sticks to the top.
			-->
			<div class="min-h-0 flex-1 overflow-y-auto lg:flex lg:flex-col lg:overflow-hidden">
				<!--
					The hero image moves out of the collapsed ingredients panel on
					phones and tablets. Above the title bar it reads as the recipe's
					cover; more than one scrolls sideways, never down the page.
				-->
				<RecipeImageStrip
					images={image ? [image] : []}
					title={recipe.title ?? 'Recipe'}
					editable
					onedit={() => (imageDialogOpen = true)}
				/>

				<header
					class="border-border bg-surface sticky top-0 z-20 flex shrink-0 flex-wrap items-center border-b md:gap-x-3 md:px-4 md:py-2 lg:static"
				>
					<div class="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 md:px-0 md:py-0">
						<a
							href="/"
							class="text-fg-muted hover:text-fg inline-flex shrink-0 items-center gap-1 text-sm font-medium transition-colors duration-150"
						>
							<ArrowLeftIcon class="size-4" />
							<span class="hidden sm:inline">Recipes</span>
							<span class="sr-only sm:hidden">Back to recipes</span>
						</a>

						<span class="bg-border hidden h-5 w-px sm:block" aria-hidden="true"></span>

						<div class="min-w-0 flex-1">
							<h1
								class="text-fg truncate text-base font-semibold"
								title={recipe.title ?? 'Untitled Recipe'}
							>
								{recipe.title ?? 'Untitled Recipe'}
							</h1>
							{#if relPath}
								<p class="text-fg-subtle truncate text-xs" title={relPath}>{relPath}</p>
							{/if}
						</div>
					</div>

					<!--
					A toolbar strip of its own on phones and tablets, where sharing a
					row with the title left no room for either. It sits inline at the
					right of the title bar from `md` up.
				-->
					<div
						class="border-border bg-surface-muted/30 flex w-full min-w-0 items-center justify-end border-t px-3 py-1.5 md:ml-auto md:w-auto md:shrink-0 md:border-t-0 md:bg-transparent md:px-0 md:py-0"
					>
						{@render actionBar()}
					</div>
				</header>

				<div
					class="grid min-h-0 flex-1 grid-rows-[auto_auto] lg:grid-cols-[21rem_minmax(0,1fr)] lg:grid-rows-1"
				>
					<!-- The sidebar is the permanent pane from `lg`. Below that it collapses
				     to its tab bar, the way the shopping list's recipe pane does, so a
				     long ingredient list never stands between you and the first step. -->
					<aside
						class="border-border bg-surface-muted/40 order-1 min-h-0 overflow-hidden border-b lg:h-auto lg:border-r lg:border-b-0"
					>
						<div class="flex h-full min-h-0 flex-col">
							<!--
							The tab strip replaces the old "Ingredients & details" bar. It
							mirrors the preview bar in the recipe editor: tabs choose the
							pane, and the active tab, the chevron or the empty strip all
							collapse it.
						-->
							<div
								class="border-border bg-surface-muted/40 hover:bg-surface-muted/70 relative flex items-center gap-1 px-1 transition-colors duration-100 lg:hidden"
							>
								<button
									type="button"
									tabindex="-1"
									aria-hidden="true"
									class="absolute inset-0 z-0 cursor-pointer"
									onclick={() => (detailsOpen = !detailsOpen)}
								></button>

								<div
									class="no-scrollbar relative z-10 flex min-w-0 items-center gap-0.5 overflow-x-auto"
									role="tablist"
									aria-label="Recipe details"
								>
									{#each panelTabs as tab, index (tab.id)}
										<button
											type="button"
											role="tab"
											id="recipe-tab-{tab.id}"
											aria-selected={panelTab === tab.id}
											aria-controls="recipe-panel"
											tabindex={panelTab === tab.id ? 0 : -1}
											class="flex shrink-0 items-center gap-1.5 border-b-2 px-2 py-2 text-xs font-medium transition-colors duration-100 {panelTab ===
											tab.id
												? 'text-fg'
												: 'text-fg-muted hover:text-fg'} {panelTab === tab.id && detailsOpen
												? 'border-accent'
												: 'border-transparent'}"
											onclick={() => selectPanelTab(tab.id)}
											onkeydown={(event) => onTabKeydown(event, index)}
										>
											<tab.icon class="size-3.5" />
											{tab.label}
											{#if tab.count !== null}
												<span class="text-fg-subtle tabular-nums">{tab.count}</span>
											{/if}
										</button>
									{/each}
								</div>

								<button
									type="button"
									class="text-fg-subtle hover:text-fg relative z-10 ml-auto shrink-0 rounded p-1.5 transition-colors duration-100"
									aria-expanded={detailsOpen}
									aria-controls="recipe-panel"
									aria-label={detailsOpen
										? 'Collapse ingredients and details'
										: 'Expand ingredients and details'}
									onclick={() => (detailsOpen = !detailsOpen)}
								>
									{#if detailsOpen}
										<ChevronDownIcon class="size-3.5" aria-hidden="true" />
									{:else}
										<ChevronUpIcon class="size-3.5" aria-hidden="true" />
									{/if}
								</button>
							</div>

							<div
								id="recipe-panel"
								class="border-border max-h-64 overflow-y-auto border-t lg:hidden {detailsOpen
									? 'block'
									: 'hidden'}"
								role="tabpanel"
								aria-labelledby="recipe-tab-{panelTab}"
							>
								{#if panelTab === 'details'}
									{#if recipe.description}
										<div class="border-border border-b px-4 py-3">
											<p class="text-fg-muted text-sm">{recipe.description}</p>
										</div>
									{/if}
									<RecipeMeta {recipe} {baseServings} {scale} onscale={handleScale} />
								{:else if panelTab === 'ingredients'}
									<RecipeIngredients
										ingredients={recipe.ingredients}
										hoveredIndex={hoveredIngredientIndex}
										activeIndices={currentStepIngredientIndices}
										onhover={(i) => (hoveredIngredientIndex = i)}
										header={false}
									/>
								{:else}
									<RecipeCookware
										cookware={recipe.cookware}
										hoveredIndex={hoveredCookwareIndex}
										activeIndices={currentStepCookwareIndices}
										onhover={(i) => (hoveredCookwareIndex = i)}
										header={false}
									/>
								{/if}
							</div>

							<!-- Desktop keeps all three panes stacked, as before. -->
							<div class="hidden min-h-0 flex-1 overflow-y-auto lg:block">
								<RecipeCoverImage
									{image}
									title={recipe.title ?? 'Recipe'}
									onedit={() => (imageDialogOpen = true)}
									class="border-border w-full border-b"
									imageClass="block aspect-[16/9] w-full object-cover"
								/>

								{#if recipe.description}
									<div class="border-border border-b px-4 py-3">
										<p class="text-fg-muted text-sm">{recipe.description}</p>
									</div>
								{/if}

								{@render recipePanes(true)}
							</div>
						</div>
					</aside>

					<section class="order-2 flex min-h-0 min-w-0 flex-col" aria-label="Instructions">
						<div
							class="border-border flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2"
						>
							<h2 class="text-fg flex items-baseline gap-2 text-sm font-semibold">
								<ListOrderedIcon class="text-fg-subtle size-4 self-center" />
								Instructions
								<span class="text-fg-subtle text-xs font-normal tabular-nums">
									{countLabel(totalSteps, 'step')}
								</span>
							</h2>

							{#if timeSummary}
								<span class="text-fg-subtle ml-auto text-xs tabular-nums">{timeSummary}</span>
							{/if}
						</div>

						<div class="lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
							{@render steps()}
						</div>
					</section>
				</div>
			</div>

			<footer
				class="border-border text-fg-subtle flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-t px-4 py-1.5 text-xs"
			>
				{#if servingsSummary}
					<span class="tabular-nums">{servingsSummary}</span>
					<span class="text-border" aria-hidden="true">·</span>
				{/if}
				{#if timeSummary}
					<span class="tabular-nums">{timeSummary}</span>
					<span class="text-border" aria-hidden="true">·</span>
				{/if}
				<span class="tabular-nums">{countLabel(recipe.ingredients.length, 'ingredient')}</span>
				<span class="text-border" aria-hidden="true">·</span>
				<span class="tabular-nums">
					{recipe.cookware.length}
					cookware
				</span>
				<span class="text-border" aria-hidden="true">·</span>
				<span class="tabular-nums">{countLabel(totalSteps, 'step')}</span>

				{#if scale !== 1}
					<span class="ml-auto tabular-nums">{formatScale(scale)}× scale</span>
				{/if}
			</footer>
		</div>
	</Page>
{/if}

<RecipeImageDialog bind:open={imageDialogOpen} {image} title={recipe.title ?? 'Recipe'} />
