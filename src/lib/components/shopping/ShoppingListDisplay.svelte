<script lang="ts">
	import { enhance } from '$app/forms';
	import {
		CheckCheckIcon,
		CheckIcon,
		ListChecksIcon,
		MinusIcon,
		RotateCcwIcon,
		XIcon
	} from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		UNCATEGORIZED,
		type ShoppingItemSuggestion,
		type ShoppingListCategory,
		type ShoppingListDisplay
	} from '#lib/types/shopping-list.js';
	import { CELEBRATION_CONFETTI, COMPACT_CONFETTI } from '#lib/components/ui/confetti.js';
	import AddCustomItemForm from './AddCustomItemForm.svelte';
	import ConfettiBurst from '#lib/components/ui/ConfettiBurst.svelte';
	import IconButton from '#lib/components/ui/IconButton.svelte';
	import ProgressRing from '#lib/components/ui/ProgressRing.svelte';
	import ShoppingAislePicker from './ShoppingAislePicker.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { countLabel } from '#lib/utils/pluralize.js';

	interface Props {
		shoppingList: ShoppingListDisplay | null;
		loading?: boolean;
		/** Aisles offered for anything the config could not place. */
		aisleCategories?: string[];
		/** Existing ingredient names offered by the custom-item form. */
		itemSuggestions?: ShoppingItemSuggestion[];
		returnTo?: string;
	}

	let {
		shoppingList,
		loading = false,
		aisleCategories = [],
		itemSuggestions = [],
		returnTo = '/shopping'
	}: Props = $props();

	/**
	 * Ticking items off is still client-only — it is state about one shopping
	 * trip, not something to write to the recipe directory. It is persisted to
	 * sessionStorage so a refresh mid-trip does not lose the progress, and it
	 * is cleared whenever the generated list itself changes.
	 */
	const STORAGE_KEY = 'cooklang:shopping-checked';

	// SvelteSet rather than Set: this is reactive state, and a plain Set would
	// not notify on mutation, forcing a wholesale replacement on every tick.
	const checked = new SvelteSet<string>();
	let checkedFor = $state('');

	/**
	 * The signature covers item names, not just counts, so adding a recipe that
	 * swaps one ingredient for another still resets the ticks.
	 */
	const listSignature = $derived(
		shoppingList?.categories
			.map((category) => `${category.name}:${category.items.map((item) => item.id).join(',')}`)
			.join('|') ?? ''
	);

	const allKeys = $derived(
		new Set(
			shoppingList?.categories.flatMap((category) =>
				category.items.map((item) => `${category.name}/${item.id}`)
			) ?? []
		)
	);

	/**
	 * Cap the column count to the number of aisles actually present.
	 *
	 * CSS multi-column layouts still divide the available width into the full
	 * responsive column count even when there is only one tile, which left a
	 * single aisle squeezed into a third or quarter of the pane.
	 */
	const categoryColumns = $derived.by(() => {
		const count = shoppingList?.categories.length ?? 0;
		if (count <= 1) return 'columns-1';
		if (count === 2) return 'columns-1 @2xl:columns-2';
		if (count === 3) return 'columns-1 @2xl:columns-2 @5xl:columns-3';
		if (count === 4) return 'columns-1 @2xl:columns-2 @5xl:columns-3 @7xl:columns-4';
		return 'columns-1 @2xl:columns-2 @5xl:columns-3 @7xl:columns-4 @min-[100rem]:columns-5';
	});

	const total = $derived(shoppingList?.totalItems ?? 0);
	const checkedCount = $derived([...checked].filter((key) => allKeys.has(key)).length);
	const remaining = $derived(total - checkedCount);
	const progress = $derived(total === 0 ? 0 : checkedCount / total);
	const percent = $derived(Math.round(progress * 100));
	const allDone = $derived(total > 0 && checkedCount === total);

	/**
	 * The toast is a moment, not a permanent banner: it announces the finish
	 * from wherever the shopper is, then gets out of the way.
	 */
	let showCompleteToast = $state(false);

	$effect(() => {
		if (!allDone) {
			showCompleteToast = false;
			return;
		}

		showCompleteToast = true;
		const timer = setTimeout(() => (showCompleteToast = false), 6000);
		return () => clearTimeout(timer);
	});

	/**
	 * The name of the aisle that just became complete, so its check can pop and
	 * a small burst can fire. Cleared once the animation has played.
	 */
	let celebrating = $state<string | null>(null);

	$effect(() => {
		if (celebrating === null) return;
		const timer = setTimeout(() => (celebrating = null), 900);
		return () => clearTimeout(timer);
	});

	const message = $derived.by(() => {
		if (allDone) return 'Basket packed — nice work!';
		if (checkedCount === 0) return 'Tick items off as they go in your basket.';
		if (remaining === 1) return 'Just one item to go.';
		if (progress >= 0.75) return `Almost there — ${remaining} to go.`;
		if (progress >= 0.5) return `Over halfway — ${remaining} to go.`;
		return `Nice start — ${remaining} to go.`;
	});

	function readSaved(signature: string): string[] {
		try {
			const raw = sessionStorage.getItem(STORAGE_KEY);
			if (!raw) return [];
			const saved = JSON.parse(raw) as { signature?: string; keys?: string[] };
			return saved.signature === signature && Array.isArray(saved.keys) ? saved.keys : [];
		} catch {
			return [];
		}
	}

	$effect(() => {
		if (checkedFor === listSignature) return;

		checkedFor = listSignature;
		checked.clear();
		if (!listSignature) return;

		// Restoring here (rather than in onMount) keeps the reset and the
		// restore in one place: there is never a frame with the old ticks.
		for (const key of readSaved(listSignature)) {
			if (allKeys.has(key)) checked.add(key);
		}
	});

	$effect(() => {
		// Subscribe to every tick so the saved copy follows the on-screen one.
		const keys = [...checked];
		if (!checkedFor || checkedFor !== listSignature) return;
		try {
			sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ signature: listSignature, keys }));
		} catch {
			// Private mode or a full quota: ticking still works for this visit.
		}
	});

	function doneIn(category: ShoppingListCategory): number {
		let count = 0;
		for (const item of category.items) {
			if (checked.has(`${category.name}/${item.id}`)) count++;
		}
		return count;
	}

	/** Fire the small success moment when an aisle crosses the finish line. */
	function celebrateAisle(category: ShoppingListCategory) {
		celebrating = category.name;
	}

	function toggle(key: string, category: ShoppingListCategory) {
		const wasDone = doneIn(category) === category.items.length;

		if (checked.has(key)) {
			checked.delete(key);
			return;
		}

		checked.add(key);
		// The physical half of "done" on phones that support it; desktop
		// browsers simply ignore the call.
		navigator.vibrate?.(8);

		if (!wasDone && doneIn(category) === category.items.length) celebrateAisle(category);
	}

	/**
	 * Ticking an aisle from its heading is all-or-nothing: if anything is still
	 * left, complete the aisle; otherwise clear it.
	 */
	function toggleCategory(category: ShoppingListCategory) {
		const complete = doneIn(category) === category.items.length;

		for (const item of category.items) {
			const key = `${category.name}/${item.id}`;
			if (complete) checked.delete(key);
			else checked.add(key);
		}

		if (complete) return;

		navigator.vibrate?.(8);
		celebrateAisle(category);
	}

	/** The trip count is the list-wide select-all, mirroring the aisle headers. */
	function toggleAll() {
		if (allDone) {
			checked.clear();
			return;
		}

		for (const key of allKeys) checked.add(key);
		navigator.vibrate?.(8);
	}
</script>

{#if loading}
	<div class="flex h-full min-h-0 items-center justify-center gap-3 overflow-y-auto px-4 py-12">
		<Spinner label="Generating shopping list" />
		<span class="text-fg-muted">Generating shopping list…</span>
	</div>
{:else if !shoppingList || shoppingList.categories.length === 0}
	<div class="h-full min-h-0 overflow-y-auto">
		<EmptyState
			icon={ListChecksIcon}
			title="Nothing to buy yet"
			description="Add recipes to generate a shopping list, or add a custom item."
		>
			{#snippet actions()}
				<AddCustomItemForm class="max-w-md" suggestions={itemSuggestions} />
			{/snippet}
		</EmptyState>
	</div>
{:else}
	<div class="flex h-full min-h-0 flex-col">
		<!-- Trip progress: the reason to come back to the page mid-shop. This is
		     a workbench strip rather than a floating card; the aisle sections
		     below supply the divider. -->
		<section
			class="relative shrink-0 overflow-hidden p-4 transition-colors duration-300 sm:p-5 {allDone
				? 'bg-ok-soft/40'
				: 'bg-surface'}"
			aria-label="Shopping progress"
		>
			<div class="flex flex-wrap items-center gap-4">
				<div class="relative shrink-0">
					<ProgressRing {progress} tone={allDone ? 'ok' : 'accent'}>
						{#if allDone}
							<CheckIcon class="text-ok size-7" strokeWidth={2.5} />
						{:else}
							<span class="text-sm font-semibold tabular-nums">{percent}%</span>
						{/if}
					</ProgressRing>

					{#if allDone}
						<ConfettiBurst pieces={CELEBRATION_CONFETTI} />
					{/if}
				</div>

				<div class="min-w-0 flex-1">
					<!-- The trip count is also the list-wide select-all. Keeping it
					     as the only global action means the hero never grows or
					     shrinks a control, which used to shift the mobile layout. -->
					<button
						type="button"
						aria-label={allDone
							? `${checkedCount} of ${total} picked up. Uncheck every item`
							: `${checkedCount} of ${total} picked up. Check off every item`}
						title={allDone ? 'Uncheck everything' : 'Check off everything'}
						onclick={toggleAll}
						class="hover:bg-surface-muted -ml-1 flex max-w-full items-center gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors"
					>
						<span class="text-fg text-xl font-semibold tabular-nums">
							{checkedCount}<span class="text-fg-muted text-base font-medium">
								&nbsp;of {total}
							</span>
							picked up
						</span>
						{#if allDone}
							<RotateCcwIcon class="text-fg-subtle size-4 shrink-0" aria-hidden="true" />
						{:else}
							<CheckCheckIcon class="text-fg-subtle size-4 shrink-0" aria-hidden="true" />
						{/if}
					</button>
					<p class="text-fg-muted text-sm" aria-live="polite">{message}</p>
				</div>
			</div>
		</section>

		<!-- Docked directly above the scrolling list so adding an item stays
		     available while the aisles move underneath. -->
		<div class="border-border bg-surface-muted/30 shrink-0 border-y">
			<AddCustomItemForm docked suggestions={itemSuggestions} />
		</div>

		<!--
			Aisles are tiles, not headings in one long list: it gives each group a
			visible finish line, and two columns use the width the old single
			column left empty. Columns rather than a grid so tiles of different
			heights pack without ragged gaps.
		-->
		<div class="min-h-0 flex-1 overflow-y-auto overscroll-contain">
			<div class="@container flex min-h-full flex-col">
				<div
					class="flex-1 {categoryColumns} [column-gap:0] [column-rule:1px_solid_var(--color-border)]"
				>
					{#each shoppingList.categories as category (category.name)}
						{@const done = doneIn(category)}
						{@const categoryDone = done === category.items.length}
						{@const placeable = category.name === UNCATEGORIZED && aisleCategories.length > 0}
						<!-- A placeable aisle carries a select and a button under every row,
					     which needs the width of a whole column. -->
						<section
							class="border-border break-inside-avoid border-t first:border-t-0 {placeable
								? '[column-span:all]'
								: ''}"
							class:aisle-complete={celebrating === category.name}
						>
							<header class="bg-surface-muted/40 flex items-center justify-between gap-3 px-4 py-2">
								<h3 class="min-w-0 flex-1 text-sm font-semibold">
									<!-- The aisle heading doubles as a select-all: an empty circle
								     when nothing is ticked, a dash when some are, a check when
								     the whole aisle is done. -->
									<button
										type="button"
										role="checkbox"
										aria-checked={categoryDone ? true : done > 0 ? 'mixed' : false}
										aria-label={categoryDone
											? `Uncheck all in ${category.displayName}`
											: `Check off all in ${category.displayName}`}
										title={categoryDone ? 'Uncheck this aisle' : 'Check off this aisle'}
										onclick={() => toggleCategory(category)}
										class="group/all hover:bg-surface-muted -ml-1 flex w-full min-w-0 cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-left transition-colors"
									>
										<span class="relative flex size-5 shrink-0 items-center justify-center">
											<span
												class="group-hover/all:border-ok flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-200 ease-out group-active/all:scale-90 {categoryDone
													? 'border-ok bg-ok text-ok-fg'
													: done > 0
														? 'border-ok bg-surface text-ok'
														: 'border-border-strong bg-surface'}"
												aria-hidden="true"
											>
												{#if categoryDone}
													<span
														class="flex items-center justify-center"
														class:aisle-check-pop={celebrating === category.name}
													>
														<CheckIcon class="size-3.5" strokeWidth={3.5} />
													</span>
												{:else if done > 0}
													<MinusIcon class="size-3.5" strokeWidth={3.5} />
												{/if}
											</span>

											{#if celebrating === category.name}
												<ConfettiBurst pieces={COMPACT_CONFETTI} />
											{/if}
										</span>
										<span class="min-w-0">{category.displayName}</span>
									</button>
								</h3>
								<span
									class="shrink-0 text-xs font-medium tabular-nums {categoryDone
										? 'text-ok'
										: 'text-fg-subtle'}"
								>
									{done}/{category.items.length}
								</span>
							</header>

							<div class="bg-surface-muted h-1 w-full" aria-hidden="true">
								<div
									class="bg-ok h-full transition-[width] duration-500 ease-out"
									style="width: {(done / category.items.length) * 100}%"
								></div>
							</div>

							<ul class="space-y-0.5 p-2">
								{#each category.items as item (item.id)}
									{@const key = `${category.name}/${item.id}`}
									{@const isChecked = checked.has(key)}
									<li
										class="flex flex-wrap items-center gap-x-2 rounded-sm transition-colors duration-200 {isChecked
											? 'bg-ok-soft/60'
											: 'hover:bg-surface-muted'}"
									>
										<!-- The picker is a sibling of the label, never inside it: a
									     select nested in a label ticks the checkbox on every click
									     that opens the dropdown. -->
										<label
											class="group flex min-w-52 flex-1 cursor-pointer items-center gap-3 rounded-sm px-2 py-2"
										>
											<input
												type="checkbox"
												class="peer sr-only"
												checked={isChecked}
												onchange={() => toggle(key, category)}
											/>

											<!-- The native box is hidden, so this is the visible one; the
										     peer variants keep its keyboard focus ring reachable. -->
											<span
												class="peer-focus-visible:ring-ring peer-focus-visible:ring-offset-surface group-hover:border-ok flex size-5 shrink-0 items-center justify-center rounded-full border-2 transition-all duration-200 ease-out group-active:scale-90 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 {isChecked
													? 'border-ok bg-ok text-ok-fg'
													: 'border-border-strong bg-surface'}"
												aria-hidden="true"
											>
												<CheckIcon
													class="size-3.5 transition-transform duration-200 ease-out {isChecked
														? 'scale-100'
														: 'scale-0'}"
													strokeWidth={3.5}
												/>
											</span>

											<span class="min-w-0 flex-1">
												<!-- Inline, so the strike background paints per line box when a
											     long name wraps. -->
												<span class="strike {isChecked ? 'struck text-fg-muted' : 'text-fg'}">
													{item.displayName}
												</span>
											</span>

											{#if item.quantity}
												<span
													class="text-fg-muted shrink-0 text-right text-sm tabular-nums transition-colors duration-200"
												>
													{item.quantity}
												</span>
											{/if}
										</label>

										{#if item.customId}
											<form method="POST" action="?/removeItem" use:enhance class="shrink-0 pr-1">
												<input type="hidden" name="id" value={item.customId} />
												<IconButton
													type="submit"
													size="sm"
													label="Remove {item.displayName} from the list"
													class="hover:text-danger-soft-fg"
												>
													<XIcon class="size-3.5" />
												</IconButton>
											</form>
										{/if}

										{#if placeable}
											<div class="w-full px-2 pb-2">
												<ShoppingAislePicker
													itemName={item.name}
													categories={aisleCategories}
													{returnTo}
												/>
											</div>
										{/if}
									</li>
								{/each}
							</ul>
						</section>
					{/each}
				</div>
			</div>
		</div>

		<!-- Status bar, in the spirit of the editor's: a quiet summary along the
		     bottom edge of the workbench. -->
		<footer
			class="border-border text-fg-subtle flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-1.5 text-xs"
		>
			<span class="inline-flex items-center gap-1.5 tabular-nums">
				{#if allDone}
					<CheckIcon class="text-ok size-3.5" strokeWidth={3} />
				{/if}
				{checkedCount}/{total} picked up
			</span>
			<span class="tabular-nums">{countLabel(shoppingList.categories.length, 'aisle')}</span>
			<span class="tabular-nums">{countLabel(shoppingList.recipeCount, 'recipe')}</span>
			<span class="ml-auto tabular-nums">{allDone ? 'All done' : `${remaining} to go`}</span>
		</footer>
	</div>

	{#if showCompleteToast}
		<!-- The celebration follows the shopper to wherever they are, even when
		     the shopping list pane has been scrolled to its end. -->
		<div
			class="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 md:bottom-6"
			role="status"
		>
			<div
				class="trip-toast bg-ok text-ok-fg shadow-pop flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium"
			>
				<CheckIcon class="size-4" strokeWidth={3} />
				All {total} items in the basket
			</div>
		</div>
	{/if}
{/if}

<style>
	.strike {
		background-image: linear-gradient(currentColor, currentColor);
		background-repeat: no-repeat;
		background-position: 0 58%;
		background-size: 0% 1.5px;
		transition:
			background-size 280ms ease-out,
			color 200ms ease-out;
	}

	.strike.struck {
		background-size: 100% 1.5px;
	}

	/* A green pulse around the finished aisle's header, paired with the check
	   popping in and a short burst from the circle. */
	.aisle-complete > header {
		animation: aisle-flash 900ms ease-out;
	}

	@keyframes aisle-flash {
		0% {
			box-shadow: inset 0 0 0 0 transparent;
		}
		18% {
			box-shadow: inset 0 0 0 3px var(--color-ok);
		}
		100% {
			box-shadow: inset 0 0 0 0 transparent;
		}
	}

	.aisle-check-pop {
		animation: aisle-check-pop 500ms cubic-bezier(0.2, 0.8, 0.3, 1.4);
		transform-origin: center;
	}

	@keyframes aisle-check-pop {
		0% {
			transform: scale(0.2) rotate(-30deg);
			opacity: 0;
		}
		60% {
			transform: scale(1.12) rotate(4deg);
			opacity: 1;
		}
		100% {
			transform: scale(1) rotate(0deg);
			opacity: 1;
		}
	}

	.trip-toast {
		animation: trip-toast-in 300ms cubic-bezier(0.2, 0.7, 0.3, 1);
	}

	@keyframes trip-toast-in {
		from {
			opacity: 0;
			transform: translateY(12px) scale(0.96);
		}
	}
</style>
