import * as Speech from 'expo-speech';
import { appendTTSLogEntry, SpokenTextFields } from './TTSLogStorage';
import { SpeechAudioSession } from './SpeechAudioSession';
import { AnnouncementVoice, type VoiceClipStep } from './VoiceLineCatalog';
import { VoiceClipPlayer } from './VoiceClipPlayer';

// ─── Types ────────────────────────────────────────────────────────────────────

interface QueueItem extends SpokenTextFields {
	options?: Omit<Speech.SpeechOptions, 'language' | 'onDone' | 'onError' | 'onStopped'>;
	/** Recorded voice lines for this text, or null to use text to speech. */
	clips: VoiceClipStep[] | null;
}

// ─── Module-level queue state ─────────────────────────────────────────────────

const _queue: QueueItem[] = [];

class QueueState {
	static isPlaying = false;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function finishItem(): void {
	QueueState.isPlaying = false;
	processNext();
}

/**
 * Plays an item from recorded voice lines. When the first file already fails,
 * nothing was audible yet and text to speech reads the whole text instead.
 */
function playRecordedVoice(item: QueueItem, clips: VoiceClipStep[]): void {
	void SpeechAudioSession.activate()
		.then(() => VoiceClipPlayer.playSequence(clips, { volume: item.options?.volume, rate: item.options?.rate }))
		.then((result) => {
		if (result.outcome === 'stopped') {
			QueueState.isPlaying = false;
			SpeechAudioSession.scheduleRelease();
			return;
		}
		if (result.outcome === 'error') {
			console.warn('[AudioQueueHelper] Voice line error:', result.error);
			void appendTTSLogEntry({
				timestamp: Date.now(),
				text: item.text,
				languageCode: item.languageCode,
				success: false,
				error: `voice: ${result.error}`,
				source: item.source,
			});
			if (result.playedClips === 0) {
				speakWithTextToSpeech(item);
				return;
			}
			finishItem();
			return;
		}
		void appendTTSLogEntry({
			timestamp: Date.now(),
			text: item.text,
			languageCode: item.languageCode,
			success: true,
			source: `${item.source}:voice`,
		});
		finishItem();
	});
}

function processNext(): void {
	if (QueueState.isPlaying) return;
	if (_queue.length === 0) {
		// Nothing left to say: hand the audio session back so other apps' music
		// returns to full volume right away instead of staying ducked.
		SpeechAudioSession.scheduleRelease();
		return;
	}
	const item = _queue.shift();
	if (item == null) return;
	QueueState.isPlaying = true;
	SpeechAudioSession.keep();

	if (item.clips !== null) {
		playRecordedVoice(item, item.clips);
		return;
	}
	speakWithTextToSpeech(item);
}

function speakWithTextToSpeech(item: QueueItem): void {
	try {
		Speech.speak(item.text, {
			useApplicationAudioSession: true,
			...item.options,
			language: item.languageCode,
			onDone: () => {
				void appendTTSLogEntry({
					timestamp: Date.now(),
					text: item.text,
					languageCode: item.languageCode,
					success: true,
					source: item.source,
				});
				finishItem();
			},
			onError: (err) => {
				const message = err instanceof Error ? err.message : String(err);
				console.warn('[AudioQueueHelper] Speech error:', message);
				void appendTTSLogEntry({
					timestamp: Date.now(),
					text: item.text,
					languageCode: item.languageCode,
					success: false,
					error: message,
					source: item.source,
				});
				finishItem();
			},
			onStopped: () => {
				// Manual stop via clearAudioQueue – do not advance to next item.
				QueueState.isPlaying = false;
				SpeechAudioSession.scheduleRelease();
			},
		});
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.warn('[AudioQueueHelper] Speech.speak threw:', message);
		void appendTTSLogEntry({
			timestamp: Date.now(),
			text: item.text,
			languageCode: item.languageCode,
			success: false,
			error: message,
			source: item.source,
		});
		finishItem();
	}
}

function planRecordedVoice(text: string, languageCode: string): VoiceClipStep[] | null {
	try {
		return AnnouncementVoice.plan(text, languageCode);
	} catch (err) {
		console.warn('[AudioQueueHelper] Could not plan voice lines:', err);
		return null;
	}
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Add an announcement to the queue. It is played from the recorded voice
 * chosen in the speech settings when that voice has every piece of the text
 * (see helpers/VoiceLineCatalog.ts), otherwise text to speech reads it.
 * If nothing is currently playing the item is spoken immediately; otherwise it
 * waits until all preceding items have finished.
 *
 * @param text          Text to speak.
 * @param languageCode  BCP-47 language code (e.g. "de", "en").
 * @param options       Additional expo-speech options (excluding `language`,
 *                      `onDone`, `onError`, `onStopped`).
 * @param source        Label for logging (e.g. `"km_milestone"`, `"pace_hint"`).
 */
export function enqueueAnnouncement(
	text: string,
	languageCode: string,
	options?: Omit<Speech.SpeechOptions, 'language' | 'onDone' | 'onError' | 'onStopped'>,
	source: string = 'unknown',
): void {
	_queue.push({ text, languageCode, options, source, clips: planRecordedVoice(text, languageCode) });
	processNext();
}

/**
 * Clear all pending queue items and stop any currently playing speech.
 * Call this when recording stops or when the user cancels announcements.
 */
export function clearAudioQueue(): void {
	_queue.length = 0;
	VoiceClipPlayer.stop();
	try {
		Speech.stop();
	} catch (err) {
		console.warn('[AudioQueueHelper] Speech.stop threw:', err);
	}
	// QueueState.isPlaying is reset by the onStopped callback of Speech.speak,
	// or by the "stopped" result of a recorded voice sequence.
}
