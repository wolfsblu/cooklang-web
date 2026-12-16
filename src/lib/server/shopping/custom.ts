/**
 * Merge hand-added shopping items into the generated list.
 *
 * Custom items are re-categorised on every read against aisle.conf, so
 * assigning an aisle from the shopping page moves the item under its new
 * heading just like a recipe ingredient. Anything the config does not know
 * lands in "other".
 */

import type { AisleDoc } from '../aisle/format.js';
import { lookupEntry } from '../aisle/format.js';
import {
	UNCATEGORIZED,
	type CustomShoppingItem,
	type ShoppingItemSuggestion
} from '#lib/types/shopping-list.js';
import type { ShoppingListCategory, ShoppingListDisplay } from '#lib/types/shopping-list.js';
import { sortByAisle } from './aisle.js';

function capitalize(value: string): string {
	return value ? value.charAt(0).toUpperCase() + value.slice(1) : value;
}

/** The aisle category for a custom item, falling back to "other". */
export function customItemCategory(doc: AisleDoc, name: string): string {
	const entry = lookupEntry(doc, name);
	const category = entry?.category.trim().toLowerCase();
	return category ? category : UNCATEGORIZED;
}

/**
 * Build autocomplete suggestions for the custom-item form.
 *
 * Recipe ingredients come first so their own spelling wins when the same term
 * appears in aisle.conf. Aisle entries and aliases are added afterwards so an
 * ingredient known to the shop layout is offered even before a recipe uses it.
 * Matching is case-insensitive and the first spelling seen is kept.
 */
export function buildItemSuggestions(
	recipeIngredients: readonly string[],
	aisle: AisleDoc
): ShoppingItemSuggestion[] {
	const suggestions = new Map<string, ShoppingItemSuggestion>();

	const add = (rawName: string, rawCategory: string): void => {
		const name = rawName.trim();
		if (!name) return;

		const key = name.toLowerCase();
		if (suggestions.has(key)) return;

		const category = rawCategory.trim().toLowerCase();
		suggestions.set(key, { name, category: category || UNCATEGORIZED });
	};

	for (const ingredient of recipeIngredients) {
		add(ingredient, customItemCategory(aisle, ingredient));
	}

	for (const entry of aisle.entries) {
		for (const name of [entry.name, ...entry.aliases]) {
			add(name, entry.category);
		}
	}

	return [...suggestions.values()].sort((a, b) =>
		a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
	);
}

/**
 * Combine a generated list (which may be null when no recipes are selected)
 * with custom items, returning a sorted display model.
 */
export function mergeCustomItems(
	list: ShoppingListDisplay | null,
	customItems: readonly CustomShoppingItem[],
	recipeCount: number,
	aisle: AisleDoc,
	order: ReadonlyMap<string, number>
): ShoppingListDisplay | null {
	if (!list && customItems.length === 0) return null;

	const categories: ShoppingListCategory[] = (list?.categories ?? []).map((category) => ({
		...category,
		items: [...category.items]
	}));

	for (const custom of customItems) {
		const categoryName = customItemCategory(aisle, custom.name);
		let category = categories.find(
			(candidate) => candidate.name.toLowerCase() === categoryName.toLowerCase()
		);

		if (!category) {
			category = {
				name: categoryName,
				displayName: capitalize(categoryName),
				items: []
			};
			categories.push(category);
		}

		category.items.push({
			id: `custom:${custom.id}`,
			name: custom.name,
			displayName: custom.name,
			quantity: custom.quantity,
			customId: custom.id
		});
	}

	for (const category of categories) {
		category.items.sort((a, b) => a.displayName.localeCompare(b.displayName));
	}

	const sorted = sortByAisle(categories, order);

	return {
		categories: sorted,
		recipeCount,
		totalItems: sorted.reduce((sum, category) => sum + category.items.length, 0)
	};
}
