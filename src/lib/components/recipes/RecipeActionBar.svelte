<script lang="ts">
	import { enhance } from '$app/forms';
	import { CookingPotIcon, PencilIcon, Trash2Icon } from '@lucide/svelte';
	import AddToShoppingListButton from '#lib/components/shopping/AddToShoppingListButton.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import ConfirmDialog from '#lib/components/ui/ConfirmDialog.svelte';
	import IconButton from '#lib/components/ui/IconButton.svelte';

	/**
	 * What you can do with the recipe, as a flat icon toolbar in the title bar.
	 *
	 * Every action is an icon button with a tooltip, separated from the primary
	 * action by a hairline rule. This used to be a bordered strip of full-size
	 * labelled buttons, which read as a segmented control and took enough
	 * width to truncate the recipe title on a tablet or a phone.
	 */
	interface Props {
		slug: string;
		scale: number;
		title: string;
		inShoppingList: boolean;
		listedScale: number | null;
		onstartcooking: () => void;
	}

	const { slug, scale, title, inShoppingList, listedScale, onstartcooking }: Props = $props();

	let confirmingDelete = $state(false);
	let deleteForm = $state<HTMLFormElement | null>(null);
</script>

<div class="flex shrink-0 items-center gap-0.5" role="toolbar" aria-label="Recipe actions">
	<AddToShoppingListButton {slug} {scale} inList={inShoppingList} {listedScale} toolbar />

	<Button
		href="/recipes/edit/{slug}"
		variant="toolbar"
		size="sm"
		class="size-8 shrink-0 p-0"
		aria-label="Edit recipe"
		title="Edit recipe"
	>
		<PencilIcon class="size-4" />
	</Button>

	<form method="POST" action="?/delete" use:enhance bind:this={deleteForm} class="flex">
		<IconButton
			type="button"
			label="Delete recipe"
			variant="toolbar"
			size="sm"
			class="hover:text-danger-soft-fg"
			onclick={() => (confirmingDelete = true)}
		>
			<Trash2Icon class="size-4" />
		</IconButton>
	</form>

	<span class="bg-border mx-1 h-5 w-px shrink-0" aria-hidden="true"></span>

	<IconButton label="Start cooking" variant="primary" size="sm" onclick={onstartcooking}>
		<CookingPotIcon class="size-4" />
	</IconButton>
</div>

<ConfirmDialog
	bind:open={confirmingDelete}
	title="Delete this recipe?"
	description={`“${title}” will be permanently deleted from disk, along with its images. It will also be removed from your shopping list and meal plan. This cannot be undone.`}
	confirmLabel="Delete recipe"
	destructive
	onconfirm={() => deleteForm?.requestSubmit()}
/>
