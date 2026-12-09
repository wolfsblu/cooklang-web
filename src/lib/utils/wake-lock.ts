/**
 * Screen Wake Lock, with a single shared sentinel.
 *
 * The API keeps the display awake but never stops a deliberate power-button
 * lock, and the browser drops the lock whenever the page is hidden. Callers
 * therefore re-acquire it on `visibilitychange` instead of assuming it
 * survives a trip to another app.
 *
 * Only Chromium and Safari 16.4+ implement this; Firefox ships it behind a
 * flag, so everything here degrades to a no-op.
 */

let sentinel: WakeLockSentinel | null = null;

function wakeLockApi(): WakeLock | null {
	if (typeof navigator === 'undefined') return null;
	return (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock ?? null;
}

export function isWakeLockSupported(): boolean {
	return wakeLockApi() !== null;
}

export function isWakeLockActive(): boolean {
	return sentinel !== null && !sentinel.released;
}

/** Request (or re-request) the screen lock. Safe to call repeatedly. */
export async function acquireWakeLock(): Promise<boolean> {
	const api = wakeLockApi();
	if (!api) return false;
	if (isWakeLockActive()) return true;

	try {
		const lock = await api.request('screen');
		sentinel = lock;
		lock.addEventListener('release', () => {
			if (sentinel === lock) sentinel = null;
		});
		return true;
	} catch {
		// Denied, not visible, or unsupported at runtime.
		sentinel = null;
		return false;
	}
}

export async function releaseWakeLock(): Promise<void> {
	const current = sentinel;
	sentinel = null;
	if (!current) return;

	try {
		await current.release();
	} catch {
		// Already released by the browser.
	}
}
