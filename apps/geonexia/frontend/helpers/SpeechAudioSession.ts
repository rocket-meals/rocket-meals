import { Platform } from 'react-native';
import { setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';

// ─── Releasing the audio session after an announcement ───────────────────────
//
// During a recording the app's audio session is configured with `duckOthers`
// (see enableBackgroundAudio in TTSHelper). The speech synthesizer activates
// that session when it starts speaking, which lowers other apps' music. It
// does NOT deactivate it when the utterance ends: iOS keeps the session (and
// with it the ducking) alive for a while longer, so the music stayed quiet
// noticeably longer than the spoken text.
//
// This helper deactivates the session as soon as the announcement queue has
// drained. Deactivation notifies other apps, their music returns to full
// volume immediately. The session's category and mode stay untouched, the
// synthesizer simply activates it again for the next announcement.

type ReleaseTimer = ReturnType<typeof setTimeout>;

export class SpeechAudioSession {
	/**
	 * Short pause before the release. Back-to-back announcements keep one
	 * continuous ducking window instead of pumping the music volume up and down.
	 */
	static readonly RELEASE_DELAY_MS = 150;
	/**
	 * iOS refuses to deactivate a session while the synthesizer is still
	 * tearing down its audio output. Try again a few times.
	 */
	static readonly RETRY_DELAY_MS = 300;
	static readonly MAX_RETRIES = 5;

	private static releaseTimer: ReleaseTimer | null = null;
	/** Whether the app has set up its audio session since it started. */
	private static modeConfigured = false;

	/**
	 * Sets up how the app plays sound. `background` is on during a recording,
	 * announcements then keep playing with the screen off.
	 *
	 * Sound always plays with the iPhone's mute switch on. Without this the
	 * recorded voice lines stay silent on a muted phone, while the system
	 * voice was still audible: the test buttons in the settings seemed broken.
	 */
	static async configure(background: boolean): Promise<void> {
		SpeechAudioSession.modeConfigured = true;
		try {
			await setAudioModeAsync({
				shouldPlayInBackground: background,
				playsInSilentMode: true,
				interruptionMode: 'duckOthers',
				interruptionModeAndroid: 'duckOthers',
			});
		} catch (err) {
			console.warn('[SpeechAudioSession] Could not set the audio mode:', err);
		}
	}

	/** Whether this platform needs the explicit release at all. */
	private static isSupported(): boolean {
		return Platform.OS === 'ios';
	}

	private static clearTimer(): void {
		if (SpeechAudioSession.releaseTimer != null) {
			clearTimeout(SpeechAudioSession.releaseTimer);
			SpeechAudioSession.releaseTimer = null;
		}
	}

	/** Call right before an announcement starts: cancels a pending release. */
	static keep(): void {
		SpeechAudioSession.clearTimer();
	}

	/**
	 * Call before recorded voice lines are played. The release above switches
	 * audio off for the whole app (expo-audio ignores `play()` until it is
	 * switched on again). The speech synthesizer wakes the session on its own,
	 * audio players do not: without this every announcement after the first
	 * one would stay silent.
	 */
	static async activate(): Promise<void> {
		SpeechAudioSession.clearTimer();
		if (!SpeechAudioSession.isSupported()) return;
		// Before the first recording nobody has set up the session yet.
		if (!SpeechAudioSession.modeConfigured) await SpeechAudioSession.configure(false);
		try {
			await setIsAudioActiveAsync(true);
		} catch (err) {
			console.warn('[SpeechAudioSession] Could not activate the audio session:', err);
		}
	}

	/** Call when the announcement queue is empty and nothing is being spoken. */
	static scheduleRelease(): void {
		if (!SpeechAudioSession.isSupported()) return;
		SpeechAudioSession.scheduleAttempt(0, SpeechAudioSession.RELEASE_DELAY_MS);
	}

	private static scheduleAttempt(attempt: number, delayMs: number): void {
		SpeechAudioSession.clearTimer();
		SpeechAudioSession.releaseTimer = setTimeout(() => {
			SpeechAudioSession.releaseTimer = null;
			void SpeechAudioSession.release(attempt);
		}, delayMs);
	}

	private static async release(attempt: number): Promise<void> {
		try {
			await setIsAudioActiveAsync(false);
		} catch (err) {
			if (attempt + 1 < SpeechAudioSession.MAX_RETRIES) {
				// A new announcement may have started meanwhile: keep() clears the
				// timer set here, so the retry never cuts into running speech.
				SpeechAudioSession.scheduleAttempt(attempt + 1, SpeechAudioSession.RETRY_DELAY_MS);
			} else {
				console.warn('[SpeechAudioSession] Could not release the audio session:', err);
			}
		}
	}
}
