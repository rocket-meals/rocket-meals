/**
 * Recorded voice lines for announcements (helpers/VoiceLineCatalog.ts).
 *
 * Every text the app announces in German or English must split into lines of
 * assets/voices/voiceLines.json, otherwise a fully recorded voice would still
 * fall back to text to speech for that announcement.
 */
import fs from 'node:fs';

jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: jest.fn() }));
jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(), setIsAudioActiveAsync: jest.fn(), createAudioPlayer: jest.fn() }));

import {
	ANNOUNCEMENT_VOICE_AUTO,
	ANNOUNCEMENT_VOICE_TTS,
	planVoiceClips,
	resolveVoicePack,
	splitIntoVoiceLines,
	type VoicePackDefinition,
} from '../helpers/VoiceLineCatalog';
import {
	buildBackgroundAnnouncement,
	buildKmAnnouncement,
	buildOnTargetAnnouncement,
	buildPaceHintAnnouncement,
	buildPeriodicAnnouncement,
} from '../helpers/TTSHelper';
import voiceLines from '../assets/voices/voiceLines.json';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const generator = require('../scripts/generate-voice-packs.js') as {
	buildOutputs: () => { generatedTs: string; linesMd: string; lineLists: Array<{ file: string; content: string }> };
	GENERATED_TS: string;
	LINES_MD: string;
};

const ALL_ON = {
	announceDistance: true,
	announcePace: true,
	announceDuration: true,
	announceSpeed: true,
	announceCalories: false,
	announceHeartRate: false,
	announcePaceAvg: true,
	announceSpeedAvg: true,
};

function sampleAnnouncements(locale: string): string[] {
	const texts: string[] = [buildBackgroundAnnouncement(locale), buildOnTargetAnnouncement(locale)];
	for (const km of [1, 2, 7, 21, 42, 100]) {
		texts.push(buildKmAnnouncement(km, 5.5, locale, { announcePace: true, announceSpeedKmh: true }));
		texts.push(buildKmAnnouncement(km, null, locale));
	}
	for (const distanceKm of [0.05, 0.42, 0.97, 1, 2.5, 9.96, 12.4, 99.4]) {
		for (const elapsedSeconds of [45, 1500, 3599, 3600, 7322]) {
			texts.push(buildPeriodicAnnouncement(locale, { distanceKm, elapsedSeconds, paceMinPerKm: 5.25, speedKmh: 11.43 }, ALL_ON));
		}
	}
	for (const pace of [3.1, 4.5, 5.99, 7.25, 12]) {
		texts.push(buildPaceHintAnnouncement('too_fast', pace, 5.5, locale));
		texts.push(buildPaceHintAnnouncement('too_slow', pace, 5.5, locale));
	}
	return texts;
}

describe('voice line catalog', () => {
	it.each(['de-DE', 'en-US'])('covers every %s announcement the app builds', (locale) => {
		const languageCode = locale.split('-')[0]!;
		for (const text of sampleAnnouncements(locale)) {
			expect({ text, lines: splitIntoVoiceLines(text, languageCode) }).toEqual({ text, lines: expect.any(Array) });
		}
	});

	it('covers the samples of the speech settings', () => {
		for (const text of [
			'2 Kilometer. Pace: 5 Minuten und 30 Sekunden.',
			'Zu schnell. Aktuelle Pace 4 Minuten 30 Sekunden. Ziel Pace 5 Minuten 30 Sekunden.',
		]) {
			expect(splitIntoVoiceLines(text, 'de')).not.toBeNull();
		}
		expect(splitIntoVoiceLines('2 kilometers. Pace: 5 minutes and 30 seconds.', 'en')).not.toBeNull();
	});

	it('prefers the longest phrase and splits decimals', () => {
		expect(splitIntoVoiceLines('1 Kilometer, Tempo 5 Minuten 30 Sekunden pro Kilometer', 'de')).toEqual([
			'one_kilometer', null, 'tempo', 'number_5', 'minutes', 'number_30', 'seconds', 'per_kilometer',
		]);
		expect(splitIntoVoiceLines('2.5 Kilometer', 'de')).toEqual(['number_2', 'decimal_point', 'number_5', 'kilometer']);
	});

	it('gives up on unknown words, numbers and languages', () => {
		expect(splitIntoVoiceLines('Hallo Welt', 'de')).toBeNull();
		expect(splitIntoVoiceLines('123 Kilometer', 'de')).toBeNull();
		expect(splitIntoVoiceLines('2 kilomètres', 'fr')).toBeNull();
	});

	it('has unique line ids and unique phrases per language', () => {
		for (const lines of Object.values(voiceLines)) {
			expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
			expect(new Set(lines.map((line) => line.match.toLowerCase())).size).toBe(lines.length);
		}
	});
});

describe('voice packs', () => {
	const fullGerman: VoicePackDefinition = {
		id: 'nils',
		name: 'Nils',
		languages: { de: Object.fromEntries(voiceLines.de.map((line, index) => [line.id, index + 1])) },
	};
	const partialGerman: VoicePackDefinition = { id: 'half', name: 'Half', languages: { de: { too_fast: 1 } } };

	it('plays a complete voice and falls back when a line is missing', () => {
		expect(planVoiceClips('Zu schnell. Zu langsam', 'de', fullGerman)).toEqual([
			{ kind: 'clip', lineId: 'too_fast', source: expect.any(Number) },
			{ kind: 'pause' },
			{ kind: 'clip', lineId: 'too_slow', source: expect.any(Number) },
		]);
		expect(planVoiceClips('Zu schnell. Zu langsam', 'de', partialGerman)).toBeNull();
		expect(planVoiceClips('Too fast', 'en', fullGerman)).toBeNull();
	});

	it('resolves the voice from the settings value', () => {
		const packs = [partialGerman, fullGerman];
		expect(resolveVoicePack(ANNOUNCEMENT_VOICE_AUTO, 'de', packs)).toBe(partialGerman);
		expect(resolveVoicePack(ANNOUNCEMENT_VOICE_AUTO, 'en', packs)).toBeNull();
		expect(resolveVoicePack(ANNOUNCEMENT_VOICE_TTS, 'de', packs)).toBeNull();
		expect(resolveVoicePack('nils', 'de', packs)).toBe(fullGerman);
		expect(resolveVoicePack('removed-voice', 'de', packs)).toBeNull();
	});

	it('committed generated files match assets/voices (run yarn workspace geonexia generate:voices)', () => {
		const outputs = generator.buildOutputs();
		expect(fs.readFileSync(generator.GENERATED_TS, 'utf8')).toBe(outputs.generatedTs);
		expect(fs.readFileSync(generator.LINES_MD, 'utf8')).toBe(outputs.linesMd);
		for (const list of outputs.lineLists) {
			expect(fs.readFileSync(list.file, 'utf8')).toBe(list.content);
		}
	});
});
