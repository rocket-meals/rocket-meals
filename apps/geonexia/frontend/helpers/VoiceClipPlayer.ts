import { createAudioPlayer, type AudioStatus } from 'expo-audio';
import type { VoiceClipStep, VoiceLineSource } from './VoiceLineCatalog';

// ─── Playing a planned announcement from recorded voice lines ────────────────

export type VoiceClipPlaybackOptions = {
	/** 0.0 to 1.0, same as the text to speech volume. */
	volume?: number;
	/** 1.0 = recorded speed, same scale as the text to speech rate. */
	rate?: number;
};

/** How the sequence ended. `playedClips` tells the caller whether anything was audible. */
export type VoiceClipSequenceResult =
	| { outcome: 'done'; playedClips: number }
	| { outcome: 'stopped'; playedClips: number }
	| { outcome: 'error'; playedClips: number; error: string };

/**
 * Plays the steps of one announcement after each other. Only one sequence runs
 * at a time, {@link VoiceClipPlayer.stop} ends it.
 */
export class VoiceClipPlayer {
	/** Silence between two sentences of an announcement. */
	static readonly PAUSE_MS = 250;
	/** A file that has not loaded by then counts as broken. */
	static readonly LOAD_TIMEOUT_MS = 5000;
	/** Extra time on top of the file length before a clip counts as stuck. */
	static readonly FINISH_GRACE_MS = 2000;
	/**
	 * A finished player is released a moment later, when the next clip is
	 * already playing. Every player holds the audio session while it exists
	 * (`keepAudioSessionActive`). Released right away, the session would close
	 * in the pause between two sentences and other apps' music would jump back
	 * to full volume in the middle of an announcement (iOS).
	 */
	static readonly RELEASE_DELAY_MS = 800;
	/** Upper limit for a clip whose length the player does not report. */
	static readonly UNKNOWN_DURATION_MS = 15000;

	private static currentAbort: (() => void) | null = null;
	/** Increases with every start and stop, so callbacks of an old sequence are ignored. */
	private static generation = 0;

	static async playSequence(steps: readonly VoiceClipStep[], options: VoiceClipPlaybackOptions = {}): Promise<VoiceClipSequenceResult> {
		VoiceClipPlayer.generation += 1;
		const generation = VoiceClipPlayer.generation;
		const state = { played: 0 };
		for (const step of steps) {
			if (generation !== VoiceClipPlayer.generation) return { outcome: 'stopped', playedClips: state.played };
			try {
				if (step.kind === 'pause') {
					await VoiceClipPlayer.wait(VoiceClipPlayer.PAUSE_MS);
				} else {
					await VoiceClipPlayer.playClip(step.source, options);
					state.played += 1;
				}
			} catch (err) {
				if (generation !== VoiceClipPlayer.generation) return { outcome: 'stopped', playedClips: state.played };
				const lineId = step.kind === 'clip' ? step.lineId : 'pause';
				const message = err instanceof Error ? err.message : String(err);
				return { outcome: 'error', playedClips: state.played, error: `${lineId}: ${message}` };
			}
		}
		if (generation !== VoiceClipPlayer.generation) return { outcome: 'stopped', playedClips: state.played };
		return { outcome: 'done', playedClips: state.played };
	}

	/** Stops the running sequence, its promise resolves with `stopped`. */
	static stop(): void {
		VoiceClipPlayer.generation += 1;
		const abort = VoiceClipPlayer.currentAbort;
		VoiceClipPlayer.currentAbort = null;
		abort?.();
	}

	private static wait(ms: number): Promise<void> {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => {
				VoiceClipPlayer.currentAbort = null;
				resolve();
			}, ms);
			VoiceClipPlayer.currentAbort = () => {
				clearTimeout(timer);
				reject(new Error('stopped'));
			};
		});
	}

	private static playClip(source: VoiceLineSource, options: VoiceClipPlaybackOptions): Promise<void> {
		return new Promise((resolve, reject) => {
			const player = createAudioPlayer(source, { keepAudioSessionActive: true });
			const timers: { load: ReturnType<typeof setTimeout> | null; finish: ReturnType<typeof setTimeout> | null } = { load: null, finish: null };

			const cleanUp = () => {
				if (timers.load != null) clearTimeout(timers.load);
				if (timers.finish != null) clearTimeout(timers.finish);
				subscription.remove();
				try {
					player.pause();
				} catch {
					// The player may already be released by the system.
				}
				setTimeout(() => {
					try {
						player.remove();
					} catch {
						// The player may already be released by the system.
					}
				}, VoiceClipPlayer.RELEASE_DELAY_MS);
				VoiceClipPlayer.currentAbort = null;
			};
			const fail = (message: string) => {
				cleanUp();
				reject(new Error(message));
			};

			const subscription = player.addListener('playbackStatusUpdate', (status: AudioStatus) => {
				if (status.isLoaded && timers.load != null) {
					clearTimeout(timers.load);
					timers.load = null;
					const rate = options.rate ?? 1;
					const expectedMs = status.duration > 0 ? (status.duration * 1000) / Math.max(rate, 0.25) : VoiceClipPlayer.UNKNOWN_DURATION_MS;
					timers.finish = setTimeout(() => fail('clip did not finish'), expectedMs + VoiceClipPlayer.FINISH_GRACE_MS);
				}
				if (status.didJustFinish) {
					cleanUp();
					resolve();
				}
			});
			VoiceClipPlayer.currentAbort = () => fail('stopped');
			timers.load = setTimeout(() => fail('clip did not load'), VoiceClipPlayer.LOAD_TIMEOUT_MS);

			try {
				player.volume = options.volume ?? 1;
				if (options.rate != null && options.rate !== 1) player.setPlaybackRate(options.rate, 'high');
				player.play();
			} catch (err) {
				fail(err instanceof Error ? err.message : String(err));
			}
		});
	}
}
