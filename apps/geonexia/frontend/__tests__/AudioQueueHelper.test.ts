/**
 * The announcement queue must hand the audio session back as soon as it has
 * nothing left to say, otherwise other apps' music stays ducked longer than
 * the spoken text. iOS only, see helpers/SpeechAudioSession.ts.
 */
type SpeakOptions = { onDone?: () => void; onError?: (err: Error) => void; onStopped?: () => void };

const mockSpeak = jest.fn<void, [string, SpeakOptions]>();
const mockStop = jest.fn();
const mockSetIsAudioActiveAsync = jest.fn<Promise<void>, [boolean]>();
const mockSetAudioModeAsync = jest.fn<Promise<void>, [{ playsInSilentMode: boolean }]>();

jest.mock('expo-speech', () => ({
	speak: (text: string, options: SpeakOptions) => mockSpeak(text, options),
	stop: () => mockStop(),
}));
jest.mock('expo-audio', () => ({
	setIsAudioActiveAsync: (active: boolean) => mockSetIsAudioActiveAsync(active),
	setAudioModeAsync: (mode: { playsInSilentMode: boolean }) => mockSetAudioModeAsync(mode),
}));
jest.mock('../helpers/TTSLogStorage', () => ({ appendTTSLogEntry: jest.fn(async () => {}) }));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

type SequenceResult = { outcome: 'done' | 'stopped' | 'error'; playedClips: number; error?: string };
const mockPlaySequence = jest.fn<Promise<SequenceResult>, [unknown[], unknown]>();
jest.mock('../helpers/VoiceClipPlayer', () => ({
	VoiceClipPlayer: { playSequence: (steps: unknown[], options: unknown) => mockPlaySequence(steps, options), stop: jest.fn() },
}));

import { enqueueAnnouncement, clearAudioQueue } from '../helpers/AudioQueueHelper';
import { SpeechAudioSession } from '../helpers/SpeechAudioSession';
import { AnnouncementVoice, ANNOUNCEMENT_VOICE_AUTO } from '../helpers/VoiceLineCatalog';

function lastSpeakOptions(): SpeakOptions {
	const call = mockSpeak.mock.calls.at(-1);
	if (!call) throw new Error('Speech.speak was not called');
	return call[1];
}

async function flush(): Promise<void> {
	// Enough turns for the chain "activate the session, play, handle the result".
	for (const _ of Array.from({ length: 8 })) {
		await Promise.resolve();
	}
}

describe('AudioQueueHelper releases the audio session', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		mockSpeak.mockClear();
		mockStop.mockClear();
		mockSetIsAudioActiveAsync.mockReset();
		mockSetIsAudioActiveAsync.mockResolvedValue(undefined);
	});

	afterEach(() => {
		jest.runOnlyPendingTimers();
		jest.useRealTimers();
	});

	it('does not release while an announcement is being spoken', () => {
		enqueueAnnouncement('eins', 'de');
		jest.advanceTimersByTime(10_000);
		expect(mockSetIsAudioActiveAsync).not.toHaveBeenCalled();
		lastSpeakOptions().onDone?.();
	});

	it('releases right after the last announcement finished', () => {
		enqueueAnnouncement('eins', 'de');
		lastSpeakOptions().onDone?.();
		expect(mockSetIsAudioActiveAsync).not.toHaveBeenCalled();
		jest.advanceTimersByTime(SpeechAudioSession.RELEASE_DELAY_MS);
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledTimes(1);
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledWith(false);
	});

	it('keeps the session between two queued announcements', () => {
		enqueueAnnouncement('eins', 'de');
		enqueueAnnouncement('zwei', 'de');
		expect(mockSpeak).toHaveBeenCalledTimes(1);
		lastSpeakOptions().onDone?.();
		expect(mockSpeak).toHaveBeenCalledTimes(2);
		jest.advanceTimersByTime(10_000);
		expect(mockSetIsAudioActiveAsync).not.toHaveBeenCalled();
		lastSpeakOptions().onDone?.();
		jest.advanceTimersByTime(SpeechAudioSession.RELEASE_DELAY_MS);
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledTimes(1);
	});

	it('cancels a pending release when a new announcement starts', () => {
		enqueueAnnouncement('eins', 'de');
		lastSpeakOptions().onDone?.();
		enqueueAnnouncement('zwei', 'de');
		jest.advanceTimersByTime(10_000);
		expect(mockSetIsAudioActiveAsync).not.toHaveBeenCalled();
		lastSpeakOptions().onDone?.();
	});

	it('retries when iOS refuses to deactivate, then gives up quietly', async () => {
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
		mockSetIsAudioActiveAsync.mockRejectedValue(new Error('busy'));
		enqueueAnnouncement('eins', 'de');
		lastSpeakOptions().onDone?.();
		jest.advanceTimersByTime(SpeechAudioSession.RELEASE_DELAY_MS);
		for (const _ of Array.from({ length: SpeechAudioSession.MAX_RETRIES })) {
			await flush();
			jest.advanceTimersByTime(SpeechAudioSession.RETRY_DELAY_MS);
		}
		await flush();
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledTimes(SpeechAudioSession.MAX_RETRIES);
		warn.mockRestore();
	});

	it('releases after a failed announcement and after a manual stop', () => {
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
		enqueueAnnouncement('eins', 'de');
		lastSpeakOptions().onError?.(new Error('kaputt'));
		jest.advanceTimersByTime(SpeechAudioSession.RELEASE_DELAY_MS);
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledTimes(1);

		enqueueAnnouncement('zwei', 'de');
		clearAudioQueue();
		expect(mockStop).toHaveBeenCalled();
		lastSpeakOptions().onStopped?.();
		jest.advanceTimersByTime(SpeechAudioSession.RELEASE_DELAY_MS);
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledTimes(2);
		warn.mockRestore();
	});
});

describe('AudioQueueHelper with a recorded voice', () => {
	const pack = { id: 'test', name: 'Test', languages: { de: { too_fast: 1, too_slow: 2 } } };

	beforeEach(() => {
		mockSpeak.mockClear();
		mockPlaySequence.mockReset();
		AnnouncementVoice.packs = [pack];
		AnnouncementVoice.preference = ANNOUNCEMENT_VOICE_AUTO;
	});

	afterAll(() => {
		AnnouncementVoice.packs = [];
	});

	it('plays the recorded lines instead of text to speech', async () => {
		mockPlaySequence.mockResolvedValue({ outcome: 'done', playedClips: 2 });
		enqueueAnnouncement('Zu schnell. Zu langsam', 'de', { volume: 0.5 });
		await flush();
		expect(mockPlaySequence).toHaveBeenCalledTimes(1);
		expect(mockPlaySequence.mock.calls[0]![1]).toEqual({ volume: 0.5, rate: undefined });
		expect(mockSpeak).not.toHaveBeenCalled();
	});

	it('switches audio back on before it plays files', async () => {
		// After an announcement the queue switches audio off for the whole app (iOS).
		// Audio players stay silent until it is switched on again.
		mockSetIsAudioActiveAsync.mockReset();
		mockSetIsAudioActiveAsync.mockResolvedValue(undefined);
		mockPlaySequence.mockResolvedValue({ outcome: 'done', playedClips: 1 });
		enqueueAnnouncement('Zu schnell', 'de');
		await flush();
		expect(mockSetIsAudioActiveAsync).toHaveBeenCalledWith(true);
		expect(mockSetIsAudioActiveAsync.mock.invocationCallOrder[0]!).toBeLessThan(mockPlaySequence.mock.invocationCallOrder[0]!);
	});

	it('keeps files audible with the mute switch on, in and outside a recording', async () => {
		mockSetAudioModeAsync.mockReset();
		mockSetAudioModeAsync.mockResolvedValue(undefined);
		await SpeechAudioSession.configure(false);
		await SpeechAudioSession.configure(true);
		expect(mockSetAudioModeAsync.mock.calls.map(([mode]) => mode.playsInSilentMode)).toEqual([true, true]);
	});

	it('uses text to speech when a line is missing', () => {
		enqueueAnnouncement('Zielgeschwindigkeit erreicht', 'de');
		expect(mockPlaySequence).not.toHaveBeenCalled();
		expect(mockSpeak).toHaveBeenCalledWith('Zielgeschwindigkeit erreicht', expect.anything());
		lastSpeakOptions().onDone?.();
	});

	it('falls back to text to speech when the first file cannot be played', async () => {
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
		mockPlaySequence.mockResolvedValue({ outcome: 'error', playedClips: 0, error: 'too_fast: clip did not load' });
		enqueueAnnouncement('Zu schnell', 'de');
		await flush();
		expect(mockSpeak).toHaveBeenCalledWith('Zu schnell', expect.anything());
		lastSpeakOptions().onDone?.();
		warn.mockRestore();
	});
});
