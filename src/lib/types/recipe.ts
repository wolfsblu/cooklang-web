export interface IngredientDisplay {
	index: number;
	name: string;
	quantity: string | null;
	note: string | null;
}

export interface CookwareDisplay {
	index: number;
	name: string;
	quantity: string | null;
	note: string | null;
}

export interface TimerDisplay {
	type: 'timer';
	index: number;
	name: string | null;
	quantity: string | null;
}

export interface TextItem {
	type: 'text';
	value: string;
}

export interface IngredientItem {
	type: 'ingredient';
	index: number;
	name: string;
	quantity: string | null;
}

export interface CookwareItem {
	type: 'cookware';
	index: number;
	name: string;
	quantity: string | null;
}

export interface InlineQuantityItem {
	type: 'inlineQuantity';
	index: number;
	quantity: string;
	/**
	 * The quantity already sits inside a parenthetical phrase in the step text.
	 * In that case the parser has consumed the closing `)`, so the renderer
	 * supplies only the closing bracket instead of wrapping the value again.
	 */
	insideParentheses: boolean;
}

export type StepItem = TextItem | IngredientItem | CookwareItem | TimerDisplay | InlineQuantityItem;

export interface StepDisplay {
	type: 'step';
	number: number;
	items: StepItem[];
}

export interface TextContent {
	type: 'text';
	value: string;
}

export type ContentDisplay = StepDisplay | TextContent;

export interface SectionDisplay {
	name: string | null;
	content: ContentDisplay[];
}

export interface RecipeDisplay {
	title?: string;
	description?: string;
	tags: string[];
	author?: { name?: string; url?: string };
	source?: { name?: string; url?: string };
	course?: string | null;
	servings?: number | string;
	time?: number | { prep_time?: number; cook_time?: number };
	ingredients: IngredientDisplay[];
	cookware: CookwareDisplay[];
	sections: SectionDisplay[];
	imageUrl?: string;
}

/** An image reference as sent to the client. */
export interface ImageRef {
	src: string;
	srcset?: string;
	width: number;
	height: number;
}

/**
 * Everything the recipe grid renders, and nothing else.
 *
 * The list page used to ship the raw source, the rendered HTML, the parser
 * report and the full parse tree for every recipe, while RecipeCard read four
 * fields. This type is the contract that keeps that from coming back.
 */
export interface RecipeCardModel {
	slug: string;
	href: string;
	title: string;
	tags: string[];
	course: string | null;
	servings: number | null;
	timeMinutes: number | null;
	image: ImageRef | null;
}

export interface ActiveTimer {
	id: string;
	name: string;
	totalSeconds: number;
	/**
	 * Snapshot of the remaining time. The authoritative value while a timer is
	 * running is `endsAt`; this is what a paused timer resumes from.
	 */
	remainingSeconds: number;
	/**
	 * Wall-clock expiry (`Date.now()` based), or `null` while paused. Counting
	 * down against a timestamp keeps the timer correct when the browser
	 * throttles or freezes the page in the background.
	 */
	endsAt: number | null;
	status: 'running' | 'paused';
	/** 1-based recipe step, or 0 for a timer created by hand. */
	stepNumber: number;
}
