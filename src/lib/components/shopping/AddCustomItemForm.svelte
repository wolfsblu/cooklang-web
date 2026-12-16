<script lang="ts">
	import { enhance } from '$app/forms';
	import { PlusIcon, SearchIcon } from '@lucide/svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import type { ShoppingItemSuggestion } from '#lib/types/shopping-list.js';

	/**
	 * Inline form for adding a free-form item to the shopping list.
	 *
	 * The name field is a free-text combobox: typing filters existing recipe
	 * ingredients and aisle entries, but arbitrary text can still be submitted.
	 * Suggestions are only a shortcut; duplicates are kept as separate rows.
	 */
	interface Props {
		suggestions?: ShoppingItemSuggestion[];
		/** Remove the outer card border when the form sits in its own docked bar. */
		docked?: boolean;
		class?: string;
	}

	const { suggestions = [], docked = false, class: className }: Props = $props();

	let name = $state('');
	let quantity = $state('');
	let error = $state<string | null>(null);
	let submitting = $state(false);

	let field = $state<HTMLDivElement | null>(null);
	let actionsEnd = $state<HTMLDivElement | null>(null);
	let nameInput = $state<HTMLInputElement | null>(null);
	let listbox = $state<HTMLUListElement | null>(null);
	let open = $state(false);
	let highlighted = $state(-1);
	let menuStyle = $state('');

	const MAX_VISIBLE = 50;

	const filtered = $derived.by(() => {
		const query = name.trim().toLowerCase();
		if (!query) return suggestions.slice(0, MAX_VISIBLE);

		return suggestions
			.filter((suggestion) => suggestion.name.toLowerCase().includes(query))
			.sort((a, b) => {
				const aStarts = a.name.toLowerCase().startsWith(query);
				const bStarts = b.name.toLowerCase().startsWith(query);
				if (aStarts !== bStarts) return aStarts ? -1 : 1;
				return 0;
			})
			.slice(0, MAX_VISIBLE);
	});

	const showMenu = $derived(open && (filtered.length > 0 || name.trim().length > 0));

	function categoryLabel(category: string): string {
		return category ? category.charAt(0).toUpperCase() + category.slice(1) : category;
	}

	function updateMenuPosition(): void {
		if (!field || !actionsEnd) return;

		const fieldRect = field.getBoundingClientRect();
		const endRect = actionsEnd.getBoundingClientRect();
		const viewportWidth = window.innerWidth;
		const left = Math.max(8, fieldRect.left);
		const right = Math.min(endRect.right, viewportWidth - 8);
		const width = Math.max(right - left, 160);
		menuStyle = `top: ${Math.round(fieldRect.bottom + 4)}px; left: ${Math.round(left)}px; width: ${Math.round(width)}px;`;
	}

	function openMenu(): void {
		open = true;
		updateMenuPosition();
	}

	function closeMenu(): void {
		open = false;
		highlighted = -1;
	}

	function selectSuggestion(suggestion: ShoppingItemSuggestion): void {
		name = suggestion.name;
		closeMenu();
		nameInput?.focus();
	}

	function onInput(event: Event & { currentTarget: HTMLInputElement }): void {
		name = event.currentTarget.value;
		open = true;
		updateMenuPosition();
		highlighted = filtered.length > 0 ? 0 : -1;
	}

	function onFocus(): void {
		openMenu();
		highlighted = filtered.length > 0 ? 0 : -1;
	}

	function onKeydown(event: KeyboardEvent): void {
		if (event.isComposing) return;

		if (event.key === 'ArrowDown') {
			event.preventDefault();
			if (!open) openMenu();
			if (filtered.length > 0) {
				highlighted = highlighted < 0 ? 0 : (highlighted + 1) % filtered.length;
			}
			return;
		}

		if (event.key === 'ArrowUp') {
			event.preventDefault();
			if (!open) openMenu();
			if (filtered.length > 0) {
				highlighted = highlighted <= 0 ? filtered.length - 1 : (highlighted - 1) % filtered.length;
			}
			return;
		}

		if (event.key === 'Escape') {
			if (open) {
				event.preventDefault();
				closeMenu();
			}
			return;
		}

		if (event.key === 'Tab') {
			closeMenu();
			return;
		}

		if (event.key === 'Enter') {
			const selected = highlighted >= 0 ? filtered[highlighted] : undefined;
			if (open && selected) {
				event.preventDefault();
				selectSuggestion(selected);
				return;
			}
			// No suggestion highlighted: let the form submit free text normally.
			closeMenu();
		}
	}

	function onWindowPointerDown(event: PointerEvent): void {
		if (!open) return;
		if (event.target instanceof Node && field?.contains(event.target)) return;
		closeMenu();
	}

	$effect(() => {
		if (!open || highlighted < 0 || !listbox) return;
		const option = listbox.querySelectorAll<HTMLElement>('[role="option"]')[highlighted];
		option?.scrollIntoView({ block: 'nearest' });
	});

	function actionError(data: unknown, fallback: string): string {
		const message = (data as { message?: unknown } | null)?.message;
		return typeof message === 'string' ? message : fallback;
	}
</script>

<svelte:window
	onpointerdown={onWindowPointerDown}
	onresize={() => {
		if (open) updateMenuPosition();
	}}
/>

<form
	method="POST"
	action="?/addItem"
	use:enhance={() => {
		submitting = true;
		error = null;

		return async ({ result, update }) => {
			submitting = false;

			if (result.type === 'success') {
				name = '';
				quantity = '';
				closeMenu();
				await update();
				if (nameInput?.isConnected) {
					nameInput.focus({ preventScroll: true });
					closeMenu();
				}
				return;
			}

			if (result.type === 'failure') {
				error = actionError(result.data, 'The item could not be added.');
			} else if (result.type === 'error') {
				error = result.error?.message ?? 'The item could not be added.';
			}
		};
	}}
	class="w-full {className ?? ''}"
>
	<div
		class="flex flex-wrap items-center gap-2 p-2 {docked
			? 'bg-surface-muted/30'
			: 'border-border bg-surface-muted/50 rounded-xl border'}"
	>
		<div bind:this={field} class="relative min-w-0 flex-1 basis-36">
			<SearchIcon
				class="text-fg-subtle pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
				aria-hidden="true"
			/>
			<input
				bind:this={nameInput}
				name="name"
				class="field h-9 py-1 pl-8"
				required
				maxlength="120"
				bind:value={name}
				role="combobox"
				aria-label="Item name"
				aria-autocomplete="list"
				aria-expanded={showMenu}
				aria-controls="shopping-item-suggestions"
				aria-activedescendant={highlighted >= 0 && filtered[highlighted]
					? `shopping-item-option-${highlighted}`
					: undefined}
				placeholder="Add an item…"
				autocomplete="off"
				oninput={onInput}
				onfocus={onFocus}
				onkeydown={onKeydown}
			/>

			{#if showMenu}
				<div
					class="bg-surface border-border shadow-pop fixed z-50 overflow-hidden rounded-md border"
					style={menuStyle}
				>
					{#if filtered.length > 0}
						<ul
							bind:this={listbox}
							id="shopping-item-suggestions"
							role="listbox"
							aria-label="Existing ingredients"
							class="max-h-72 overflow-y-auto p-1"
						>
							{#each filtered as suggestion, index (suggestion.name)}
								<li role="none">
									<button
										type="button"
										id="shopping-item-option-{index}"
										role="option"
										aria-selected={index === highlighted}
										tabindex="-1"
										class="flex w-full cursor-pointer flex-col items-start gap-0.5 rounded-sm px-2 py-1.5 text-left text-sm {index ===
										highlighted
											? 'bg-accent-soft text-accent-soft-fg'
											: 'text-fg hover:bg-surface-muted'}"
										onmousedown={(event) => event.preventDefault()}
										onclick={() => selectSuggestion(suggestion)}
										onmouseenter={() => (highlighted = index)}
									>
										<span class="w-full text-sm leading-snug break-words">
											{suggestion.name}
										</span>
										<span class="text-fg-muted text-xs leading-snug">
											{categoryLabel(suggestion.category)}
										</span>
									</button>
								</li>
							{/each}
						</ul>
					{:else}
						<p class="text-fg-subtle px-3 py-2 text-xs">
							Press Enter to add “{name.trim()}”
						</p>
					{/if}
				</div>
			{/if}
		</div>

		<input
			name="quantity"
			class="field h-9 w-32 shrink-0 py-1"
			maxlength="120"
			bind:value={quantity}
			aria-label="Quantity (optional)"
			placeholder="Qty (optional)"
			autocomplete="off"
			onfocus={closeMenu}
		/>
		<div bind:this={actionsEnd} class="shrink-0">
			<Button
				type="submit"
				size="sm"
				loading={submitting}
				class="h-9 px-3"
				aria-label="Add item"
				title="Add item"
			>
				{#if !submitting}
					<PlusIcon class="size-4" />
				{/if}
				<span class="hidden sm:inline">Add</span>
			</Button>
		</div>
	</div>

	{#if error}
		<p class="text-danger-soft-fg mt-1.5 text-sm" role="alert">{error}</p>
	{/if}
</form>
