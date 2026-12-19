import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { horizontalScreenPadding, MyButton, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../locales/keys';
import { PRIMARY_COLOR } from '../../constants/colors';
import {
	ClueKind,
	createLineupCase,
	createRandomSeed,
	getCulprit,
	getRuledOutBy,
	getScore,
	LineupDifficulty,
	type Feature,
	type LineupCaseData,
	type LineupClue,
	type Suspect,
} from '../../games/lineup/LineupCase';
import {
	addCaseResult,
	loadCurrentLineupCase,
	loadLineupStats,
	saveCurrentLineupCase,
	saveLineupStats,
	cycleSuspect,
	toggleClue,
	type StoredLineupCase,
} from '../../games/lineup/LineupStorage';
import LineupCluePicture from '../../games/lineup/components/LineupCluePicture';
import LineupScene, { type LineupSceneTexts } from '../../games/lineup/components/LineupScene';

const DIFFICULTY_LABELS: Record<LineupDifficulty, GamesTranslationKeys> = {
	[LineupDifficulty.EASY]: GamesTranslationKeys.difficulty_easy,
	[LineupDifficulty.NORMAL]: GamesTranslationKeys.difficulty_normal,
	[LineupDifficulty.HARD]: GamesTranslationKeys.difficulty_hard,
};

type Translate = (key: GamesTranslationKeys, params?: Record<string, string | number>) => string;

/** A look as words, e.g. `feature_outfitColor_red` → "in Rot". */
function getFeatureText(translate: Translate, feature: Feature | undefined): string {
	return feature ? translate(`feature_${feature.trait}_${feature.value}` as GamesTranslationKeys) : '';
}

/** The text of a clue: one template per kind (`clue_nextTo`, ...), filled with looks, names or the height. */
function getClueText(translate: Translate, clue: LineupClue, lineupCase: LineupCaseData): string {
	if (clue.kind === ClueKind.HEIGHT) return translate(GamesTranslationKeys.clue_heightCm, { height: clue.heightCm ?? 0 });
	const other = lineupCase.suspects.find((suspect) => suspect.id === clue.otherSuspectId);
	return translate(`clue_${clue.kind}` as GamesTranslationKeys, {
		feature: getFeatureText(translate, clue.feature),
		a: getFeatureText(translate, clue.feature),
		b: getFeatureText(translate, clue.otherFeature),
		name: other?.name ?? '',
		letter: other?.letter ?? '',
	});
}

const CLUE_SOURCE_ICONS: Record<LineupClue['source'], React.ComponentProps<typeof Ionicons>['name']> = {
	camera: 'videocam-outline',
	witness: 'chatbubble-ellipses-outline',
	notes: 'document-text-outline',
};

function newStoredCase(difficulty: LineupDifficulty): StoredLineupCase {
	return { seed: createRandomSeed(), difficulty, revealedClueCount: 0, selectedId: null, accusedId: null, excludedIds: [], checkedClueIds: [] };
}

/** The lineup sits above the clue list, so it stays in one row and lower than on its own. */
const COMPACT_MIN_COLUMN_WIDTH = 50;
const COMPACT_MAX_ROW_HEIGHT = 200;
const CONTENT_MAX_WIDTH = 720;

export default function LineupCaseScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const [stored, setStored] = useState<StoredLineupCase | null>(null);
	const [nextDifficulty, setNextDifficulty] = useState<LineupDifficulty>(LineupDifficulty.NORMAL);

	useEffect(() => {
		void loadCurrentLineupCase().then((current) => {
			const value = current ?? newStoredCase(LineupDifficulty.NORMAL);
			setStored(value);
			setNextDifficulty(value.difficulty);
			if (!current) void saveCurrentLineupCase(value);
		});
	}, []);

	const update = useCallback((value: StoredLineupCase) => {
		setStored(value);
		void saveCurrentLineupCase(value);
	}, []);

	const lineupCase = useMemo(() => (stored ? createLineupCase({ seed: stored.seed, difficulty: stored.difficulty }) : null), [stored?.seed, stored?.difficulty]);

	if (!stored || !lineupCase) {
		return (
			<View style={[styles.loading, { backgroundColor: theme.screen.background }]}>
				<ActivityIndicator />
			</View>
		);
	}

	const culprit = getCulprit(lineupCase);
	const finished = stored.accusedId !== null;
	const solved = stored.accusedId === lineupCase.culpritId;
	const points = getScore(lineupCase.difficulty);
	const selectedSuspect = lineupCase.suspects.find((suspect) => suspect.id === stored.selectedId);
	const accusedSuspect = lineupCase.suspects.find((suspect) => suspect.id === stored.accusedId);
	const textColor = theme.screen.text;
	const mutedColor = theme.screen.placeholder;
	const cardStyle = [styles.card, { backgroundColor: theme.card.background }];

	const startNewCase = () => update(newStoredCase(nextDifficulty));


	const excludedIds = stored.excludedIds ?? [];

	const tapSuspect = (suspectId: string) => {
		if (!finished) update(cycleSuspect(stored, suspectId));
	};

	const accuse = () => {
		if (!selectedSuspect) return;
		update({ ...stored, accusedId: selectedSuspect.id });
		const caseSolved = selectedSuspect.id === lineupCase.culpritId;
		void loadLineupStats().then((stats) => saveLineupStats(addCaseResult(stats, caseSolved, points)));
	};

	const suspectParams = (suspect: Suspect) => ({ letter: suspect.letter, name: suspect.name });
	const sceneTexts: LineupSceneTexts = {
		suspectLabel: (suspect) => translate(GamesTranslationKeys.lineup_suspect_label, suspectParams(suspect)),
		excluded: translate(GamesTranslationKeys.lineup_excluded),
		tapHint: translate(GamesTranslationKeys.lineup_tap_hint),
	};

	const checkedClueIds = stored.checkedClueIds ?? [];
	const toggleCheckedClue = (clueId: string) => update(toggleClue(stored, clueId));
	const clueNumber = (clue: LineupClue) => lineupCase.clues.indexOf(clue) + 1;

	const getClueSource = (clue: LineupClue) => {
		if (clue.source === 'camera') return translate(GamesTranslationKeys.lineup_camera_says, { time: lineupCase.cameraTime.slice(0, 5) });
		if (clue.source === 'witness') return translate(GamesTranslationKeys.lineup_witness_says, { witness: clue.witnessName });
		return translate(GamesTranslationKeys.lineup_notes_says);
	};

	return (
		<View style={[styles.screen, { backgroundColor: theme.screen.background }]}>
			{/* Top area: the suspects stay in view while the clues scroll below */}
			<View style={[styles.top, { borderBottomColor: theme.screen.border }]}>
				<View style={styles.topInner}>
					<View style={styles.caseHeader}>
						<Text style={[styles.caseTitleSmall, { color: textColor }]} numberOfLines={1}>
							{translate(`case_${lineupCase.caseType}_title` as GamesTranslationKeys)}
						</Text>
						<Text style={[styles.caseNumber, styles.noShrink, { color: mutedColor }]} numberOfLines={1}>
							{translate(DIFFICULTY_LABELS[lineupCase.difficulty])}
						</Text>
					</View>
					<LineupScene
						suspects={lineupCase.suspects}
						selectedId={finished ? stored.accusedId : stored.selectedId}
						excludedIds={excludedIds}
						revealedCulpritId={finished ? lineupCase.culpritId : null}
						onTap={finished ? undefined : tapSuspect}
						selectionColor={finished ? '#d64545' : PRIMARY_COLOR}
						textColor={textColor}
						mutedColor={mutedColor}
						texts={sceneTexts}
						minColumnWidth={COMPACT_MIN_COLUMN_WIDTH}
						maxRowHeight={COMPACT_MAX_ROW_HEIGHT}
					/>
					{finished ? (
						<View testID={solved ? 'lineup-result-solved' : 'lineup-result-failed'} style={styles.actionRow}>
							<Ionicons name={solved ? 'checkmark-circle' : 'close-circle'} size={26} color={solved ? '#2e9d57' : '#d64545'} />
							<Text style={[styles.resultTitle, { color: textColor }]} numberOfLines={2}>
								{translate(solved ? GamesTranslationKeys.lineup_solved_title : GamesTranslationKeys.lineup_failed_title)}
							</Text>
							<MyButton text={translate(GamesTranslationKeys.lineup_new_case)} icon="refresh" onPress={startNewCase} />
						</View>
					) : (
						<View style={styles.actionRow}>
							<Text style={[styles.remaining, { color: mutedColor }]}>
								{translate(GamesTranslationKeys.lineup_remaining, { count: lineupCase.suspects.length - excludedIds.length, total: lineupCase.suspects.length })}
							</Text>
							<MyButton
								text={selectedSuspect ? translate(GamesTranslationKeys.lineup_accuse, { name: selectedSuspect.name }) : translate(GamesTranslationKeys.lineup_accuse_none)}
								icon="gavel"
								disabled={!selectedSuspect}
								onPress={accuse}
							/>
						</View>
					)}
				</View>
			</View>

			{/* Bottom area: story, clues to check off, result and the next case */}
			<ScrollView style={styles.bottom} contentContainerStyle={styles.content}>
				{finished ? (
					<View style={[cardStyle, styles.resultCard, { borderColor: solved ? '#2e9d57' : '#d64545' }]}>
						<Text style={[styles.body, { color: textColor }]}>
							{solved
								? translate(GamesTranslationKeys.lineup_solved_text, { name: culprit.name, points })
								: translate(GamesTranslationKeys.lineup_failed_text, { accused: accusedSuspect?.name ?? '', name: culprit.name })}
						</Text>
						<Text style={[styles.sectionTitleSmall, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_explanation_title)}</Text>
						{lineupCase.suspects.map((suspect) => {
							const ruledOutBy = getRuledOutBy(lineupCase, suspect.id);
							const isCulprit = suspect.id === lineupCase.culpritId;
							return (
								<View key={suspect.id} testID={isCulprit ? `lineup-culprit-${suspect.letter}` : undefined} style={styles.explanationRow}>
									<Ionicons name={isCulprit ? 'checkmark-circle' : 'close-circle-outline'} size={20} color={isCulprit ? '#2e9d57' : mutedColor} />
									<Text style={[styles.explanationText, { color: textColor }]}>
										<Text style={styles.bold}>{`${suspect.letter} ${suspect.name}: `}</Text>
										{isCulprit
											? translate(GamesTranslationKeys.lineup_explanation_culprit)
											: translate(GamesTranslationKeys.lineup_explanation_mismatch, {
													clues: ruledOutBy.map(clueNumber).join(', '),
												})}
									</Text>
								</View>
							);
						})}
					</View>
				) : null}

				<View style={cardStyle}>
					<Text style={[styles.caseNumber, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_case_number, { number: lineupCase.seed % 100000 })}</Text>
					<Text style={[styles.body, { color: textColor }]}>{translate(`case_${lineupCase.caseType}_story` as GamesTranslationKeys)}</Text>
					{finished ? null : <Text style={[styles.hint, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_tap_to_select)}</Text>}
				</View>

				<View style={styles.cluesHeader}>
					<Text style={[styles.sectionTitle, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_clues_title)}</Text>
					<Text style={[styles.hint, { color: mutedColor }]}>
						{translate(GamesTranslationKeys.lineup_clues_checked, { count: checkedClueIds.length, total: lineupCase.clues.length })}
					</Text>
				</View>
				{lineupCase.clues.map((clue) => {
					const checked = checkedClueIds.includes(clue.id);
					const clueText = getClueText(translate, clue, lineupCase);
					const number = translate(GamesTranslationKeys.lineup_clue_number, { number: clueNumber(clue) });
					return (
						<Pressable
							key={clue.id}
							testID={`lineup-clue-${clue.id}`}
							onPress={() => toggleCheckedClue(clue.id)}
							accessibilityRole="checkbox"
							accessibilityState={{ checked }}
							accessibilityLabel={`${number}. ${getClueSource(clue)} ${clueText}`}
							accessibilityHint={translate(GamesTranslationKeys.lineup_clue_check_hint)}
							style={[cardStyle, styles.clueCard, checked ? styles.clueChecked : null]}
						>
							<LineupCluePicture
								clue={clue}
								culprit={culprit}
								otherSuspect={lineupCase.suspects.find((suspect) => suspect.id === clue.otherSuspectId)}
								backgroundColor={theme.screen.background}
								textColor={textColor}
								badgeColor={theme.card.background}
							/>
							<View style={styles.clueTexts}>
								<View style={styles.clueSourceRow}>
									<Text style={[styles.clueNumber, { color: textColor }]}>{number}</Text>
									<Ionicons name={CLUE_SOURCE_ICONS[clue.source]} size={14} color={mutedColor} />
									<Text style={[styles.clueWitness, { color: mutedColor }]}>{getClueSource(clue)}</Text>
								</View>
								<Text style={[styles.clueText, { color: textColor }, checked ? styles.clueTextChecked : null]}>{clueText}</Text>
							</View>
							<Ionicons name={checked ? 'checkmark-circle' : 'ellipse-outline'} size={28} color={checked ? '#2e9d57' : mutedColor} />
						</Pressable>
					);
				})}

				{/* Next case */}
				<View style={[cardStyle, styles.newCaseCard]}>
					<Text style={[styles.sectionTitleSmall, { color: textColor }]}>{translate(GamesTranslationKeys.difficulty_title)}</Text>
					<View style={styles.chips}>
						{Object.values(LineupDifficulty).map((difficulty) => {
							const active = difficulty === nextDifficulty;
							return (
								<Pressable
									key={difficulty}
									onPress={() => setNextDifficulty(difficulty)}
									accessibilityRole="button"
									accessibilityState={{ selected: active }}
									style={[styles.chip, { backgroundColor: active ? PRIMARY_COLOR : 'transparent', borderColor: active ? PRIMARY_COLOR : theme.screen.border }]}
								>
									<Text style={[styles.chipLabel, { color: active ? '#1b2233' : textColor }]}>{translate(DIFFICULTY_LABELS[difficulty])}</Text>
								</Pressable>
							);
						})}
					</View>
					<MyButton text={translate(GamesTranslationKeys.lineup_new_case)} icon="refresh" variant="secondary" onPress={startNewCase} />
				</View>
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	loading: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	screen: {
		flex: 1,
	},
	top: {
		borderBottomWidth: StyleSheet.hairlineWidth,
		paddingHorizontal: horizontalScreenPadding,
		paddingTop: 8,
		paddingBottom: 10,
	},
	topInner: {
		width: '100%',
		maxWidth: CONTENT_MAX_WIDTH,
		alignSelf: 'center',
		gap: 8,
	},
	caseHeader: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		gap: 8,
	},
	noShrink: {
		flexShrink: 0,
	},
	caseTitleSmall: {
		flexShrink: 1,
		fontSize: 17,
		fontWeight: '700',
	},
	actionRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	remaining: {
		flex: 1,
		fontSize: 13,
		lineHeight: 18,
	},
	resultTitle: {
		flex: 1,
		fontSize: 16,
		fontWeight: '700',
	},
	bottom: {
		flex: 1,
	},
	content: {
		padding: horizontalScreenPadding,
		paddingBottom: 48,
		gap: 10,
		width: '100%',
		maxWidth: CONTENT_MAX_WIDTH,
		alignSelf: 'center',
	},
	cluesHeader: {
		flexDirection: 'row',
		alignItems: 'baseline',
		justifyContent: 'space-between',
		marginTop: 4,
	},
	clueChecked: {
		opacity: 0.5,
	},
	clueSourceRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 4,
	},
	clueTextChecked: {
		textDecorationLine: 'line-through',
	},
	card: {
		borderRadius: 14,
		padding: 16,
		gap: 6,
	},
	caseNumber: {
		fontSize: 13,
	},
	body: {
		fontSize: 15,
		lineHeight: 21,
	},
	sectionTitle: {
		fontSize: 18,
		fontWeight: '700',
	},
	sectionTitleSmall: {
		fontSize: 16,
		fontWeight: '700',
		marginTop: 6,
	},
	hint: {
		fontSize: 13,
		lineHeight: 18,
	},
	clueCard: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
	},
	clueTexts: {
		flex: 1,
		gap: 2,
	},
	clueWitness: {
		fontSize: 13,
		flexShrink: 1,
	},
	clueNumber: {
		fontSize: 13,
		fontWeight: '800',
	},
	clueText: {
		fontSize: 15,
		fontWeight: '600',
	},
	resultCard: {
		borderWidth: 2,
	},
	explanationRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 8,
	},
	explanationText: {
		flex: 1,
		fontSize: 14,
		lineHeight: 20,
	},
	bold: {
		fontWeight: '700',
	},
	newCaseCard: {
		marginTop: 12,
		gap: 10,
	},
	chips: {
		flexDirection: 'row',
		gap: 8,
	},
	chip: {
		borderWidth: 1,
		borderRadius: 18,
		paddingHorizontal: 14,
		paddingVertical: 7,
	},
	chipLabel: {
		fontSize: 14,
		fontWeight: '600',
	},
});
