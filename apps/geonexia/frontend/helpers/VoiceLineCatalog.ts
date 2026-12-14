import voiceLines from '../assets/voices/voiceLines.json';
import { GENERATED_VOICE_PACKS } from '../assets/voices/voicePacks.generated';

// ─── Recorded voice lines for announcements ──────────────────────────────────
//
// Announcements can be played from recorded audio files instead of the system
// text to speech voice. A voice pack holds one file per line of
// `assets/voices/voiceLines.json` (words, phrases and the numbers 0 to 100 plus
// the hundreds). An announcement text is split into those lines, longest
// phrase first. When a single piece is missing in the chosen voice, the whole
// announcement falls back to text to speech, so a half recorded voice never
// produces a half spoken sentence.
//
// Adding a voice: see `assets/voices/VOICE_LINES.md`.

/** What `require('./x.mp3')` returns, or a remote file. */
export type VoiceLineSource = number | { uri: string };

/** One recorded voice, generated into `assets/voices/voicePacks.generated.ts`. */
export interface VoicePackDefinition {
	id: string;
	name: string;
	/** language code ("de") → line id → audio file */
	languages: Record<string, Record<string, VoiceLineSource>>;
}

/** One line of `voiceLines.json`. */
export interface VoiceLine {
	id: string;
	/** Text to record. */
	text: string;
	/** How the line appears in the announcement text (digits for numbers). */
	match: string;
}

export type VoiceLineCatalogData = Record<string, VoiceLine[]>;

/** A step of a planned announcement: play a file, or pause between sentences. */
export type VoiceClipStep = { kind: 'clip'; lineId: string; source: VoiceLineSource } | { kind: 'pause' };

/** Settings value: use the first voice pack that speaks the language. */
export const ANNOUNCEMENT_VOICE_AUTO = 'auto';
/** Settings value: always use the system text to speech voice. */
export const ANNOUNCEMENT_VOICE_TTS = 'tts';

const DECIMAL_POINT_LINE_ID = 'decimal_point';
const TOKEN_REGEX = /\d+(?:\.\d+)?|\p{L}+|[.,:!?]/gu;
const PAUSE_CHARACTERS = new Set(['.', ',', ':', '!', '?']);

type Token = { kind: 'word'; value: string } | { kind: 'pause' };

function normalizeWords(text: string): string[] {
	return (text.match(TOKEN_REGEX) ?? []).filter((token) => !PAUSE_CHARACTERS.has(token)).map((token) => token.toLowerCase());
}

/**
 * Splits an announcement into words and sentence pauses. A decimal number such
 * as "2.5" becomes "2", the decimal point word of the language and "5".
 */
export function tokenizeAnnouncement(text: string, decimalPointWord: string): Token[] {
	const tokens: Token[] = [];
	for (const raw of text.match(TOKEN_REGEX) ?? []) {
		if (PAUSE_CHARACTERS.has(raw)) {
			const previous = tokens.at(-1);
			if (previous !== undefined && previous.kind !== 'pause') tokens.push({ kind: 'pause' });
			continue;
		}
		const decimal = /^(\d+)\.(\d+)$/.exec(raw);
		if (decimal !== null) {
			tokens.push({ kind: 'word', value: decimal[1]! }, { kind: 'word', value: decimalPointWord }, { kind: 'word', value: decimal[2]! });
			continue;
		}
		tokens.push({ kind: 'word', value: raw.toLowerCase() });
	}
	while (tokens.at(-1)?.kind === 'pause') tokens.pop();
	return tokens;
}

/**
 * Splits `text` into line ids of the catalog for `languageCode`, longest
 * phrase first. Returns null when a part of the text has no line.
 */
export function splitIntoVoiceLines(
	text: string,
	languageCode: string,
	catalog: VoiceLineCatalogData = voiceLines,
): Array<string | null> | null {
	const lines = catalog[languageCode];
	if (lines === undefined) return null;
	const decimalPoint = lines.find((line) => line.id === DECIMAL_POINT_LINE_ID);
	const decimalPointWord = decimalPoint !== undefined ? (normalizeWords(decimalPoint.match)[0] ?? '') : '';
	const phrases = lines
		.map((line) => ({ id: line.id, words: normalizeWords(line.match) }))
		.filter((phrase) => phrase.words.length > 0)
		.sort((a, b) => b.words.length - a.words.length);

	const tokens = tokenizeAnnouncement(text, decimalPointWord);
	const result: Array<string | null> = [];
	const position = { index: 0 };
	while (position.index < tokens.length) {
		const start = position.index;
		if (tokens[start]?.kind === 'pause') {
			result.push(null);
			position.index += 1;
			continue;
		}
		const phrase = phrases.find((candidate) =>
			candidate.words.every((word, offset) => {
				const token = tokens[start + offset];
				return token !== undefined && token.kind === 'word' && token.value === word;
			}),
		);
		if (phrase === undefined) return null;
		result.push(phrase.id);
		position.index += phrase.words.length;
	}
	return result.some((entry) => entry !== null) ? result : null;
}

/**
 * Plans an announcement from the files of `pack`. Returns null (use text to
 * speech) when the text cannot be split into lines or a line is not recorded.
 */
export function planVoiceClips(
	text: string,
	languageCode: string,
	pack: VoicePackDefinition,
	catalog: VoiceLineCatalogData = voiceLines,
): VoiceClipStep[] | null {
	const files = pack.languages[languageCode];
	if (files === undefined) return null;
	const lineIds = splitIntoVoiceLines(text, languageCode, catalog);
	if (lineIds === null) return null;
	const steps: VoiceClipStep[] = [];
	for (const lineId of lineIds) {
		if (lineId === null) {
			steps.push({ kind: 'pause' });
			continue;
		}
		const source = files[lineId];
		if (source === undefined) return null;
		steps.push({ kind: 'clip', lineId, source });
	}
	return steps;
}

/** Picks the voice pack for a settings value, or null for text to speech. */
export function resolveVoicePack(
	preference: string,
	languageCode: string,
	packs: readonly VoicePackDefinition[],
): VoicePackDefinition | null {
	if (preference === ANNOUNCEMENT_VOICE_TTS) return null;
	const speaksLanguage = (pack: VoicePackDefinition) => pack.languages[languageCode] !== undefined;
	if (preference === ANNOUNCEMENT_VOICE_AUTO) return packs.find(speaksLanguage) ?? null;
	return packs.find((pack) => pack.id === preference && speaksLanguage(pack)) ?? null;
}

/**
 * The voice the announcement queue uses right now. The store keeps
 * `preference` in sync with the speech settings (see store/store.ts).
 */
export class AnnouncementVoice {
	static preference: string = ANNOUNCEMENT_VOICE_AUTO;
	static packs: readonly VoicePackDefinition[] = GENERATED_VOICE_PACKS;

	/** Clips for `text` in the chosen voice, or null to use text to speech. */
	static plan(text: string, languageCode: string): VoiceClipStep[] | null {
		const pack = resolveVoicePack(AnnouncementVoice.preference, languageCode, AnnouncementVoice.packs);
		return pack === null ? null : planVoiceClips(text, languageCode, pack);
	}
}
