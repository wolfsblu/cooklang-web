import { describe, expect, it } from 'vitest';
import { createdAtFromStat } from './dates';

describe('createdAtFromStat', () => {
	it('uses birthtime when the filesystem reports one', () => {
		expect(createdAtFromStat({ birthtimeMs: 1700000000123.4, ctimeMs: 1800000000000 })).toBe(
			1700000000123
		);
	});

	it('falls back to ctime when birthtime is zero', () => {
		expect(
			createdAtFromStat({ birthtimeMs: 0, ctimeMs: 1800000000123, mtimeMs: 1900000000000 })
		).toBe(1800000000123);
	});

	it('falls back to mtime when both creation fields are unavailable', () => {
		expect(createdAtFromStat({ birthtimeMs: 0, ctimeMs: 0, mtimeMs: 1900000000123.6 })).toBe(
			1900000000124
		);
	});

	it('returns zero for an empty stat', () => {
		expect(createdAtFromStat({})).toBe(0);
	});
});
