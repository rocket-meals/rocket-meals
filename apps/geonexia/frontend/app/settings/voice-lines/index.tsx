import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { SettingsList, SettingsListGroupTitle, useTheme } from 'repo-depkit-common-ui';
import { useSelector } from 'react-redux';

import voiceLines from '../../../assets/voices/voiceLines.json';
import {
	buildBackgroundAnnouncement,
	buildKmAnnouncement,
	buildOnTargetAnnouncement,
	buildPaceHintAnnouncement,
	buildPeriodicAnnouncement,
	speechRateToNumber,
} from '../../../helpers/TTSHelper';
import { clearAudioQueue, enqueueAnnouncement } from '../../../helpers/AudioQueueHelper';
import { SpeechAudioSession } from '../../../helpers/SpeechAudioSession';
import { VoiceClipPlayer } from '../../../helpers/VoiceClipPlayer';
import {
	ANNOUNCEMENT_VOICE_TTS,
	AnnouncementVoice,
	planVoiceClips,
	type VoiceClipStep,
	type VoiceLine,
	type VoiceLineCatalogData,
	type VoicePackDefinition,
} from '../../../helpers/VoiceLineCatalog';
import { useTranslation } from '../../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../../locales/keys';
import type { RootState } from '../../../store/store';

// ─── Constants ────────────────────────────────────────────────────────────────

const VOICE_COLOR = '#0284c7';
const EXAMPLE_COLOR = '#16a34a';
const STOP_COLOR = '#e53935';
const WHITE = '#ffffff';
const NUMBER_LINE_PREFIX = 'number_';
const CATALOG: VoiceLineCatalogData = voiceLines;

type LineGroup = 'numbers' | 'words';

const GROUP_TITLE_KEYS: Record<LineGroup, GeonexiaTranslationKeys> = {
	words: GeonexiaTranslationKeys.voice_lines_group_words,
	numbers: GeonexiaTranslationKeys.voice_lines_group_numbers,
};
const GROUP_ORDER: LineGroup[] = ['words', 'numbers'];

const ALL_ANNOUNCEMENTS_OFF = {
	announceDistance: false,
	announcePace: false,
	announceDuration: false,
	announceSpeed: false,
	announceCalories: false,
	announceHeartRate: false,
	announcePaceAvg: false,
	announceSpeedAvg: false,
};

/** Announcements exactly as the recording screen builds them, in the language of the voice. */
function buildExamples(locale: string): string[] {
	const stats = { distanceKm: 2.5, elapsedSeconds: 3725, paceMinPerKm: 5.5, speedKmh: 10.9 };
	return [
		buildKmAnnouncement(1, 6.5, locale),
		buildKmAnnouncement(21, 4.75, locale, { announcePace: true, announceSpeedKmh: true }),
		buildPeriodicAnnouncement(locale, stats, { ...ALL_ANNOUNCEMENTS_OFF, announceDistance: true, announcePace: true }),
		buildPeriodicAnnouncement(locale, { ...stats, distanceKm: 0.4 }, { ...ALL_ANNOUNCEMENTS_OFF, announceDistance: true, announceDuration: true }),
		buildPeriodicAnnouncement(locale, { ...stats, distanceKm: 123, paceMinPerKm: 8 }, {
			...ALL_ANNOUNCEMENTS_OFF,
			announceDistance: true,
			announcePaceAvg: true,
			announceSpeed: true,
			announceSpeedAvg: true,
		}),
		buildPaceHintAnnouncement('too_fast', 4.5, 5.5, locale),
		buildPaceHintAnnouncement('too_slow', 6.5, 5.5, locale),
		buildOnTargetAnnouncement(locale),
		buildBackgroundAnnouncement(locale),
	];
}

/** The voice from the speech settings when it is a recorded one, else the first recorded voice. */
function pickVoicePack(preference: string): VoicePackDefinition | null {
	const packs = AnnouncementVoice.packs;
	return packs.find((pack) => pack.id === preference) ?? packs[0] ?? null;
}

function groupPositionAt(index: number, length: number): 'single' | 'top' | 'middle' | 'bottom' {
	if (length === 1) return 'single';
	if (index === 0) return 'top';
	if (index === length - 1) return 'bottom';
	return 'middle';
}

// ─── Voice Lines Test Screen ──────────────────────────────────────────────────

export default function VoiceLinesScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const volume = useSelector((state: RootState) => state.speechSettings.volume);
	const speechRate = useSelector((state: RootState) => state.speechSettings.speechRate);
	const voicePreference = useSelector((state: RootState) => state.speechSettings.announcementVoice);

	/** Row, chip or group that is playing right now. */
	const [activeKey, setActiveKey] = useState<string | null>(null);

	const pack = useMemo(() => pickVoicePack(voicePreference), [voicePreference]);
	const language = pack == null ? null : (Object.keys(pack.languages)[0] ?? null);

	/** The recorded lines of the voice, in the order of the catalogue. */
	const linesByGroup = useMemo(() => {
		const grouped: Record<LineGroup, VoiceLine[]> = { words: [], numbers: [] };
		if (pack == null || language == null) return grouped;
		const files = pack.languages[language] ?? {};
		for (const line of CATALOG[language] ?? []) {
			if (files[line.id] === undefined) continue;
			grouped[line.id.startsWith(NUMBER_LINE_PREFIX) ? 'numbers' : 'words'].push(line);
		}
		return grouped;
	}, [pack, language]);
	const lineCount = linesByGroup.words.length + linesByGroup.numbers.length;
	const examples = useMemo(() => (language == null ? [] : buildExamples(language)), [language]);

	const stop = useCallback(() => {
		clearAudioQueue();
		VoiceClipPlayer.stop();
		setActiveKey(null);
	}, []);

	// Leaving the screen ends the playback.
	useEffect(() => stop, [stop]);

	const playSteps = useCallback(
		(key: string, steps: VoiceClipStep[]) => {
			clearAudioQueue();
			setActiveKey(key);
			void SpeechAudioSession.activate()
				.then(() => VoiceClipPlayer.playSequence(steps, { volume, rate: speechRateToNumber(speechRate) }))
				.then((result) => {
					if (result.outcome === 'error') console.warn('[VoiceLinesScreen] Playback failed:', result.error);
					// A newer playback has taken over when the sequence was stopped.
					if (result.outcome !== 'stopped') setActiveKey((current) => (current === key ? null : current));
				});
		},
		[volume, speechRate],
	);

	const playLines = useCallback(
		(key: string, lines: VoiceLine[]) => {
			if (pack == null || language == null) return;
			const files = pack.languages[language] ?? {};
			const steps: VoiceClipStep[] = [];
			for (const line of lines) {
				const source = files[line.id];
				if (source === undefined) continue;
				if (steps.length > 0) steps.push({ kind: 'pause' });
				steps.push({ kind: 'clip', lineId: line.id, source });
			}
			playSteps(key, steps);
		},
		[pack, language, playSteps],
	);

	const playExample = useCallback(
		(key: string, text: string) => {
			if (pack == null || language == null) return;
			const steps = planVoiceClips(text, language, pack);
			if (steps != null) {
				playSteps(key, steps);
				return;
			}
			// A line is missing: play it the way the app would, with the voice of the device.
			stop();
			const previous = AnnouncementVoice.preference;
			AnnouncementVoice.preference = ANNOUNCEMENT_VOICE_TTS;
			enqueueAnnouncement(text, language, { volume, rate: speechRateToNumber(speechRate) }, 'voice_lines_test');
			AnnouncementVoice.preference = previous;
		},
		[pack, language, playSteps, stop, volume, speechRate],
	);

	if (pack == null || language == null) {
		return (
			<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
				<Text style={[styles.intro, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.voice_lines_none)}</Text>
			</ScrollView>
		);
	}

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			<Text style={[styles.intro, { color: theme.screen.text }]}>{translate(GeonexiaTranslationKeys.voice_lines_intro)}</Text>
			<SettingsList
				iconBgColor={VOICE_COLOR}
				leftIcon={<MaterialCommunityIcons name="account-voice" size={22} color={WHITE} />}
				label={pack.name}
				value={translate(GeonexiaTranslationKeys.voice_lines_clip_count, { count: lineCount })}
				groupPosition="single"
			/>

			{/* ── Example announcements ─────────────────────────────────── */}
			<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.voice_lines_examples)} />
			{examples.map((text, index) => {
				const key = `example_${index}`;
				const isRecorded = planVoiceClips(text, language, pack) != null;
				const isActive = activeKey === key;
				return (
					<SettingsList
						key={key}
						iconBgColor={EXAMPLE_COLOR}
						leftIcon={<MaterialCommunityIcons name="run" size={22} color={WHITE} />}
						label={text}
						value={translate(
							isRecorded ? GeonexiaTranslationKeys.voice_lines_recorded : GeonexiaTranslationKeys.voice_lines_system_fallback,
						)}
						rightIcon={
							<MaterialIcons
								name={isActive ? 'stop-circle' : 'play-circle-filled'}
								size={32}
								color={isActive ? STOP_COLOR : EXAMPLE_COLOR}
							/>
						}
						handleFunction={isActive ? stop : () => playExample(key, text)}
						groupPosition={groupPositionAt(index, examples.length)}
					/>
				);
			})}

			{/* ── Every recorded line ───────────────────────────────────── */}
			{GROUP_ORDER.map((group) => {
				const lines = linesByGroup[group];
				if (lines.length === 0) return null;
				const isGroupActive = activeKey === group;
				return (
					<View key={group}>
						<View style={styles.groupHeader}>
							<View style={styles.groupTitle}>
								<SettingsListGroupTitle
									title={`${translate(GROUP_TITLE_KEYS[group])} (${translate(GeonexiaTranslationKeys.voice_lines_clip_count, { count: lines.length })})`}
								/>
							</View>
							<TouchableOpacity
								style={[styles.playAllButton, { backgroundColor: isGroupActive ? STOP_COLOR : VOICE_COLOR }]}
								onPress={isGroupActive ? stop : () => playLines(group, lines)}
								accessibilityRole="button"
							>
								<MaterialIcons name={isGroupActive ? 'stop' : 'play-arrow'} size={18} color={WHITE} />
								<Text style={styles.playAllText}>
									{translate(isGroupActive ? GeonexiaTranslationKeys.voice_lines_stop : GeonexiaTranslationKeys.voice_lines_play_all)}
								</Text>
							</TouchableOpacity>
						</View>
						<View style={styles.chips}>
							{lines.map((line) => {
								const isActive = activeKey === line.id;
								return (
									<TouchableOpacity
										key={line.id}
										style={[styles.chip, { borderColor: VOICE_COLOR, backgroundColor: isActive ? VOICE_COLOR : 'transparent' }]}
										onPress={() => playLines(line.id, [line])}
										accessibilityRole="button"
										accessibilityLabel={line.text}
									>
										<Text style={[styles.chipText, { color: isActive ? WHITE : theme.screen.text }]}>
											{group === 'numbers' ? line.match : line.text}
										</Text>
									</TouchableOpacity>
								);
							})}
						</View>
					</View>
				);
			})}
		</ScrollView>
	);
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
	content: {
		padding: 16,
		paddingBottom: 48,
	},
	intro: {
		fontSize: 14,
		opacity: 0.75,
		marginBottom: 12,
	},
	groupHeader: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		justifyContent: 'space-between',
		gap: 8,
		marginTop: 12,
	},
	groupTitle: {
		flex: 1,
	},
	playAllButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
		paddingHorizontal: 12,
		paddingVertical: 6,
		borderRadius: 16,
		marginBottom: 8,
	},
	playAllText: {
		color: WHITE,
		fontSize: 13,
		fontWeight: '600',
	},
	chips: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
	},
	chip: {
		minWidth: 44,
		paddingHorizontal: 12,
		paddingVertical: 8,
		borderRadius: 18,
		borderWidth: 1,
		alignItems: 'center',
	},
	chipText: {
		fontSize: 14,
		fontWeight: '500',
	},
});
