/**
 * Display types for the shopping list.
 *
 * Recipe selections are a server concern and live in
 * $lib/server/shopping/store.ts; they are no longer modelled here, because the
 * client no longer owns that state.
 */

/**
 * The category the CLI emits for anything aisle.conf could not place.
 *
 * Lives here rather than beside sortByAisle so the display component can import
 * it too -- it decides which items get an "assign an aisle" control, and
 * components cannot import from $lib/server.
 */
export const UNCATEGORIZED = 'other';

/** A single item on the list, from a recipe or added by hand. */
export interface ShoppingListItem {
	/** Stable identity used for keys and ticked state. */
	id: string;
	/** Lowercase ingredient name as the CLI emits it, or the custom item's name. */
	name: string;
	displayName: string;
	/** Formatted amount, e.g. "250 g" or "2 cups and 1 tsp". Null when unquantified. */
	quantity: string | null;
	/** Set for hand-added items, which can be removed from the list. */
	customId?: string;
}

/** A free-form item added directly to the shopping list. */
export interface CustomShoppingItem {
	id: string;
	name: string;
	quantity: string | null;
}

/** An autocomplete option for the custom-item name field. */
export interface ShoppingItemSuggestion {
	name: string;
	/** Aisle category the item will land in, or "other". */
	category: string;
}

/** A shop aisle, e.g. "fruit and veg". */
export interface ShoppingListCategory {
	name: string;
	displayName: string;
	items: ShoppingListItem[];
}

export interface ShoppingListDisplay {
	categories: ShoppingListCategory[];
	recipeCount: number;
	totalItems: number;
}

/**
 * A recipe in the shopping list after its stored slug has been joined against
 * the recipe index.
 *
 * The title and servings are deliberately not stored in the shopping-list
 * file: they would go stale as soon as a recipe was edited or renamed.
 */
export interface RecipeSelection {
	slug: string;
	scale: number;
	title: string;
	relPath: string;
	servings: number | null;
}
