import { describe, expect, it } from 'vitest';
import { categoryOrder, parseAisle } from '../aisle/format.js';
import { buildItemSuggestions, mergeCustomItems } from './custom.js';
import type { CustomShoppingItem, ShoppingListDisplay } from '#lib/types/shopping-list.js';

const aisle = parseAisle(
	'[fruit and veg]\napples\nbananas\n\n[milk and dairy]\nmilk | whole milk\n'
);
const order = categoryOrder(aisle);

const item = (overrides: Partial<CustomShoppingItem> = {}): CustomShoppingItem => ({
	id: 'one',
	name: 'Paper towels',
	quantity: null,
	...overrides
});

describe('mergeCustomItems', () => {
	it('returns null when there is no list and no custom items', () => {
		expect(mergeCustomItems(null, [], 0, aisle, order)).toBeNull();
	});

	it('builds a list from custom items alone and categorises known items', () => {
		const merged = mergeCustomItems(
			null,
			[
				item({ id: 'milk', name: 'Milk', quantity: '2 L' }),
				item({ id: 'towels', name: 'Paper towels', quantity: '1 pack' })
			],
			0,
			aisle,
			order
		);

		expect(merged?.categories.map((category) => category.name)).toEqual([
			'milk and dairy',
			'other'
		]);
		expect(merged?.categories[0].items[0]).toMatchObject({
			id: 'custom:milk',
			displayName: 'Milk',
			quantity: '2 L',
			customId: 'milk'
		});
		expect(merged?.totalItems).toBe(2);
	});

	it('adds custom items to an existing category and keeps it sorted', () => {
		const list: ShoppingListDisplay = {
			categories: [
				{
					name: 'fruit and veg',
					displayName: 'Fruit and veg',
					items: [{ id: 'apples', name: 'apples', displayName: 'Apples', quantity: '4' }]
				},
				{
					name: 'other',
					displayName: 'Other',
					items: [{ id: 'foil', name: 'foil', displayName: 'Foil', quantity: null }]
				}
			],
			recipeCount: 1,
			totalItems: 2
		};

		const merged = mergeCustomItems(
			list,
			[item({ id: 'bananas', name: 'Bananas' })],
			1,
			aisle,
			order
		);

		expect(merged?.categories[0].items.map((entry) => entry.displayName)).toEqual([
			'Apples',
			'Bananas'
		]);
		expect(merged?.categories.map((category) => category.name)).toEqual(['fruit and veg', 'other']);
		expect(merged?.totalItems).toBe(3);
		// The input list is left untouched.
		expect(list.categories[0].items).toHaveLength(1);
	});

	it('places custom items into a new known aisle in aisle order', () => {
		const merged = mergeCustomItems(
			{
				categories: [
					{
						name: 'other',
						displayName: 'Other',
						items: [{ id: 'foil', name: 'foil', displayName: 'Foil', quantity: null }]
					}
				],
				recipeCount: 1,
				totalItems: 1
			},
			[item({ id: 'milk', name: 'whole milk' })],
			1,
			aisle,
			order
		);

		expect(merged?.categories.map((category) => category.name)).toEqual([
			'milk and dairy',
			'other'
		]);
	});
});

describe('buildItemSuggestions', () => {
	it('combines recipe ingredients with aisle entries and aliases', () => {
		const suggestions = buildItemSuggestions(['Apples', 'Milk'], aisle);

		expect(suggestions).toEqual([
			{ name: 'Apples', category: 'fruit and veg' },
			{ name: 'bananas', category: 'fruit and veg' },
			{ name: 'Milk', category: 'milk and dairy' },
			{ name: 'whole milk', category: 'milk and dairy' }
		]);
	});

	it('keeps recipe spelling and marks unknown ingredients as other', () => {
		const suggestions = buildItemSuggestions(['apples', 'Mystery spice'], aisle);

		expect(suggestions.find((entry) => entry.name === 'apples')).toEqual({
			name: 'apples',
			category: 'fruit and veg'
		});
		expect(suggestions.find((entry) => entry.name === 'Mystery spice')).toEqual({
			name: 'Mystery spice',
			category: 'other'
		});
	});
});
