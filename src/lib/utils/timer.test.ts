import { describe, expect, it } from 'vitest';
import { formatTimeRemaining, isTimerExpired, remainingSecondsAt, resumedEndsAt } from './timer.js';

describe('remainingSecondsAt', () => {
	it('derives the remainder from the expiry timestamp', () => {
		expect(
			remainingSecondsAt({ status: 'running', endsAt: 10_000, remainingSeconds: 10 }, 4_000)
		).toBe(6);
	});

	it('rounds part-seconds up so the full duration is shown first', () => {
		expect(
			remainingSecondsAt({ status: 'running', endsAt: 10_000, remainingSeconds: 10 }, 9_500)
		).toBe(1);
	});

	it('never goes below zero after the deadline', () => {
		expect(
			remainingSecondsAt({ status: 'running', endsAt: 10_000, remainingSeconds: 10 }, 60_000)
		).toBe(0);
	});

	it('ignores the clock while paused', () => {
		expect(
			remainingSecondsAt({ status: 'paused', endsAt: null, remainingSeconds: 42 }, 999_999)
		).toBe(42);
	});
});

describe('isTimerExpired', () => {
	it('is true only for a running timer past its deadline', () => {
		const expired = { status: 'running' as const, endsAt: 1_000, remainingSeconds: 1 };

		expect(isTimerExpired(expired, 999)).toBe(false);
		expect(isTimerExpired(expired, 1_000)).toBe(true);
		expect(isTimerExpired({ ...expired, status: 'paused', endsAt: null }, 2_000)).toBe(false);
	});

	it('treats a running timer with no deadline as not expired', () => {
		expect(isTimerExpired({ status: 'running', endsAt: null, remainingSeconds: 0 }, 2_000)).toBe(
			false
		);
	});
});

describe('resumedEndsAt', () => {
	it('rebases the expiry on resume', () => {
		expect(resumedEndsAt(90, 1_000)).toBe(91_000);
	});

	it('clamps negative remainders to the current moment', () => {
		expect(resumedEndsAt(-5, 1_000)).toBe(1_000);
	});
});

describe('formatTimeRemaining', () => {
	it('formats minutes and seconds, and adds hours when needed', () => {
		expect(formatTimeRemaining(0)).toBe('0:00');
		expect(formatTimeRemaining(65)).toBe('1:05');
		expect(formatTimeRemaining(3_665)).toBe('1:01:05');
	});
});
