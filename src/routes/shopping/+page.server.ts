import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { categoryOrder } from '#lib/server/aisle/format.js';
import { readAisle } from '#lib/server/aisle/store.js';
import { getIndex } from '#lib/server/recipes/index.js';
import { buildItemSuggestions, mergeCustomItems } from '#lib/server/shopping/custom.js';
import { getShoppingList } from '#lib/server/shopping/generate.js';
import {
	addCustomItem,
	clearSelections,
	readCustomItems,
	removeCustomItem,
	removeSelection,
	resolveSelections,
	upsertSelection
} from '#lib/server/shopping/store.js';

export const load: PageServerLoad = async () => {
	const [selections, customItems, aisle, index] = await Promise.all([
		resolveSelections(),
		readCustomItems(),
		readAisle(),
		getIndex()
	]);
	const { list, error, cliMissing, warnings } = await getShoppingList(selections);

	// Hand-added items are merged after generation and categorised against the
	// aisle config, so they still appear when no recipes are selected or the
	// CLI is unavailable.
	const mergedList = mergeCustomItems(
		list,
		customItems,
		selections.length,
		aisle,
		categoryOrder(aisle)
	);

	return {
		selections,
		customItems,
		list: mergedList,
		error,
		cliMissing,
		warnings,
		aisleCategories: aisle.categories,
		itemSuggestions: buildItemSuggestions(index.allIngredients, aisle)
	};
};

function readSlug(data: FormData): string | null {
	const slug = data.get('slug');
	return typeof slug === 'string' && slug.length > 0 ? slug : null;
}

function readScale(data: FormData): number {
	const scale = Number(data.get('scale'));
	return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function readText(data: FormData, key: string): string | null {
	const value = data.get(key);
	if (typeof value !== 'string') return null;
	const trimmed = value.trim();
	return trimmed.length > 0 ? trimmed : null;
}

const MAX_CUSTOM_ITEM_TEXT = 120;

/**
 * Form actions rather than a client store.
 *
 * The previous store was a module-level $state singleton, which on the server
 * is shared by every SSR request -- one visitor's list could be rendered into
 * another's page, and `hasRecipe()` was evaluated during SSR against whatever
 * the last request happened to leave behind. Actions also mean add and remove
 * work without JavaScript.
 */
export const actions: Actions = {
	add: async ({ request }) => {
		const data = await request.formData();
		const slug = readSlug(data);
		if (!slug) return fail(400, { message: 'Missing recipe' });

		if (!(await upsertSelection(slug, readScale(data)))) {
			return fail(404, { message: `No recipe named "${slug}"` });
		}

		return { success: true };
	},

	setScale: async ({ request }) => {
		const data = await request.formData();
		const slug = readSlug(data);
		if (!slug) return fail(400, { message: 'Missing recipe' });

		if (!(await upsertSelection(slug, readScale(data)))) {
			return fail(404, { message: `No recipe named "${slug}"` });
		}

		return { success: true };
	},

	remove: async ({ request }) => {
		const data = await request.formData();
		const slug = readSlug(data);
		if (!slug) return fail(400, { message: 'Missing recipe' });

		await removeSelection(slug);
		return { success: true };
	},

	addItem: async ({ request }) => {
		const data = await request.formData();
		const name = readText(data, 'name');
		const quantity = readText(data, 'quantity');

		if (!name) return fail(400, { message: 'Enter an item name' });
		if (name.length > MAX_CUSTOM_ITEM_TEXT) {
			return fail(400, { message: 'That item name is too long' });
		}
		if (quantity && quantity.length > MAX_CUSTOM_ITEM_TEXT) {
			return fail(400, { message: 'That quantity is too long' });
		}

		await addCustomItem(name, quantity);
		return { success: true };
	},

	removeItem: async ({ request }) => {
		const data = await request.formData();
		const id = readText(data, 'id');
		if (!id) return fail(400, { message: 'Missing item' });

		await removeCustomItem(id);
		return { success: true };
	},

	clear: async () => {
		await clearSelections();
		return { success: true };
	}
};
