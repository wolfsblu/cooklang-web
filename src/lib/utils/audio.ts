let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext {
	if (!audioContext) {
		audioContext = new AudioContext();
	}
	return audioContext;
}

/**
 * Create and resume the audio context from inside a user gesture.
 *
 * Mobile browsers keep an `AudioContext` suspended until it has been started
 * by a gesture; a timer that expires 40 minutes later is not one, so without
 * this the alert would be silent. Call this from the "start timer" click.
 */
export function unlockAudio(): void {
	try {
		const ctx = getAudioContext();
		if (ctx.state === 'suspended') {
			void ctx.resume();
		}

		// A zero-length silent buffer marks the context as running on iOS.
		const buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
		const source = ctx.createBufferSource();
		source.buffer = buffer;
		source.connect(ctx.destination);
		source.start(0);
	} catch (e) {
		console.warn('Could not unlock audio:', e);
	}
}

/**
 * Play a simple alert sound using Web Audio API
 * Creates a two-tone beep pattern
 */
export function playAlertSound(): void {
	try {
		const ctx = getAudioContext();

		// Resume if suspended (browser autoplay policy)
		if (ctx.state === 'suspended') {
			void ctx.resume();
		}

		const now = ctx.currentTime;

		// First beep
		playTone(ctx, 880, now, 0.15);
		// Second beep (slightly lower)
		playTone(ctx, 660, now + 0.2, 0.15);
		// Third beep (back to high)
		playTone(ctx, 880, now + 0.4, 0.2);
	} catch (e) {
		console.warn('Could not play alert sound:', e);
	}
}

function playTone(ctx: AudioContext, frequency: number, startTime: number, duration: number): void {
	const oscillator = ctx.createOscillator();
	const gainNode = ctx.createGain();

	oscillator.connect(gainNode);
	gainNode.connect(ctx.destination);

	oscillator.frequency.value = frequency;
	oscillator.type = 'sine';

	gainNode.gain.setValueAtTime(0.3, startTime);
	gainNode.gain.exponentialRampToValueAtTime(0.01, startTime + duration);

	oscillator.start(startTime);
	oscillator.stop(startTime + duration);
}
