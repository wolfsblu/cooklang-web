/**
 * Recipe creation dates, persisted beside the recipes.
 *
 * Filesystem birthtime is the starting point, but the editor saves recipes
 * with an atomic temp-file rename, which replaces the inode and resets
 * birthtime on most filesystems. Storing the first date seen for each relative
 * path keeps "date created" stable across edits.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { createLock, writeFileAtomic } from '../storage.js';

interface DatesFileV1 {
	version: 1;
	recipes: Record<string, number>;
}

const FILE_NAME = '.recipe-dates.json';

function filePath(): string {
	return path.join(config.RECIPE_PATH, FILE_NAME);
}

/** One writer at a time, matching the other on-disk stores. */
const withLock = createLock();

/**
 * Pick the best creation timestamp from a stat result.
 *
 * Some network mounts report a zero birthtime. ctime is the closest fallback,
 * and mtime is the final fallback for an odd filesystem that reports neither.
 */
export function createdAtFromStat(stat: {
	birthtimeMs?: number;
	ctimeMs?: number;
	mtimeMs?: number;
}): number {
	const birth = stat.birthtimeMs;
	if (typeof birth === 'number' && Number.isFinite(birth) && birth > 0) return Math.round(birth);

	const changed = stat.ctimeMs;
	if (typeof changed === 'number' && Number.isFinite(changed) && changed > 0) {
		return Math.round(changed);
	}

	const modified = stat.mtimeMs;
	return typeof modified === 'number' && Number.isFinite(modified) ? Math.round(modified) : 0;
}

async function readDateFile(): Promise<Map<string, number>> {
	const dates = new Map<string, number>();

	let raw: string;
	try {
		raw = await fs.readFile(filePath(), 'utf8');
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return dates;
		throw error;
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(raw);
	} catch {
		console.warn('Recipe dates file is not valid JSON; rebuilding it');
		return dates;
	}

	const recipes = (parsed as Partial<DatesFileV1> | null)?.recipes;
	if (!recipes || typeof recipes !== 'object' || Array.isArray(recipes)) return dates;

	for (const [relPath, value] of Object.entries(recipes)) {
		if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
		dates.set(relPath, Math.round(value));
	}

	return dates;
}

async function writeDateFile(dates: ReadonlyMap<string, number>): Promise<void> {
	const payload: DatesFileV1 = {
		version: 1,
		recipes: Object.fromEntries(dates)
	};
	await writeFileAtomic(filePath(), JSON.stringify(payload, null, 2));
}

/**
 * Resolve creation dates for every recipe currently in the index.
 *
 * Existing metadata wins over filesystem stat results; newly seen recipes get
 * their filesystem date and are persisted. Entries for files that disappeared
 * are pruned. `candidates` maps relative recipe paths to their filesystem date.
 */
export async function resolveRecipeDates(
	candidates: ReadonlyMap<string, number>
): Promise<Map<string, number>> {
	return withLock(async () => {
		let stored: Map<string, number>;
		try {
			stored = await readDateFile();
		} catch (error) {
			console.warn('Failed to read recipe creation dates:', error);
			stored = new Map();
		}

		const resolved = new Map<string, number>();
		let changed = false;

		for (const [relPath, filesystemDate] of candidates) {
			const existing = stored.get(relPath);
			if (existing !== undefined) {
				resolved.set(relPath, existing);
			} else {
				resolved.set(relPath, filesystemDate);
				stored.set(relPath, filesystemDate);
				changed = true;
			}
		}

		for (const relPath of [...stored.keys()]) {
			if (!candidates.has(relPath)) {
				stored.delete(relPath);
				changed = true;
			}
		}

		if (changed) {
			try {
				await writeDateFile(stored);
			} catch (error) {
				console.warn('Failed to save recipe creation dates:', error);
			}
		}

		return resolved;
	});
}
