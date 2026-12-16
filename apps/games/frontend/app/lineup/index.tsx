import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { horizontalScreenPadding, MyButton, useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GamesTranslationKeys } from '../../locales/keys';
import { PRIMARY_COLOR } from '../../constants/colors';
import {
	createLineupCase,
	createRandomSeed,
	getContradictions,
	getCulprit,
	getScore,
	LineupDifficulty,
	SCORE_PER_CLUE,
	type LineupCaseData,
	type Suspect,
	type TraitKey,
	type WitnessClue,
} from '../../games/lineup/LineupCase';
import {
	addCaseResult,
	loadCurrentLineupCase,
	loadLineupStats,
	saveCurrentLineupCase,
	saveLineupStats,
	toggleExcludedSuspect,
	type StoredLineupCase,
} from '../../games/lineup/LineupStorage';
import CameraScene from '../../games/lineup/components/CameraScene';
import LineupScene, { type LineupSceneTexts } from '../../games/lineup/components/LineupScene';

const DIFFICULTY_LABELS: Record<LineupDifficulty, GamesTranslationKeys> = {
	[LineupDifficulty.EASY]: GamesTranslationKeys.difficulty_easy,
	[LineupDifficulty.NORMAL]: GamesTranslationKeys.difficulty_normal,
	[LineupDifficulty.HARD]: GamesTranslationKeys.difficulty_hard,
};

/** Texts of the statements are keyed by trait and value, e.g. `clue_outfit_hoodie`. */
function getClueKey(clue: WitnessClue, lineupCase: LineupCaseData): GamesTranslationKeys {
	const culprit = getCulprit(lineupCase);
	return `clue_${clue.trait}_${String(culprit.traits[clue.trait])}` as GamesTranslationKeys;
}

function getTraitKey(trait: TraitKey): GamesTranslationKeys {
	return `trait_${trait}` as GamesTranslationKeys;
}

function newStoredCase(difficulty: LineupDifficulty): StoredLineupCase {
	return { seed: createRandomSeed(), difficulty, revealedClueCount: 0, selectedId: null, accusedId: null, excludedIds: [] };
}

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
	const points = getScore(stored.revealedClueCount);
	const selectedSuspect = lineupCase.suspects.find((suspect) => suspect.id === stored.selectedId);
	const accusedSuspect = lineupCase.suspects.find((suspect) => suspect.id === stored.accusedId);
	const textColor = theme.screen.text;
	const mutedColor = theme.screen.placeholder;
	const cardStyle = [styles.card, { backgroundColor: theme.card.background }];

	const startNewCase = () => update(newStoredCase(nextDifficulty));

	const revealClue = () => update({ ...stored, revealedClueCount: Math.min(stored.revealedClueCount + 1, lineupCase.clues.length) });

	const excludedIds = stored.excludedIds ?? [];

	const selectSuspect = (suspectId: string) => {
		if (finished) return;
		// Selecting a crossed out suspect means the player changed their mind about them.
		update({ ...stored, selectedId: suspectId, excludedIds: excludedIds.filter((id) => id !== suspectId) });
	};

	const toggleExcluded = (suspectId: string) => {
		if (!finished) update(toggleExcludedSuspect(stored, suspectId));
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
		exclude: (suspect) => translate(GamesTranslationKeys.lineup_exclude, suspectParams(suspect)),
		include: (suspect) => translate(GamesTranslationKeys.lineup_include, suspectParams(suspect)),
		excluded: translate(GamesTranslationKeys.lineup_excluded),
	};

	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			{/* Case */}
			<View style={cardStyle}>
				<Text style={[styles.caseNumber, { color: mutedColor }]}>
					{translate(GamesTranslationKeys.lineup_case_number, { number: lineupCase.seed % 100000 })} · {translate(DIFFICULTY_LABELS[lineupCase.difficulty])}
				</Text>
				<Text style={[styles.caseTitle, { color: textColor }]}>{translate(`case_${lineupCase.caseType}_title` as GamesTranslationKeys)}</Text>
				<Text style={[styles.body, { color: textColor }]}>{translate(`case_${lineupCase.caseType}_story` as GamesTranslationKeys)}</Text>
			</View>

			{/* Camera */}
			<Text style={[styles.sectionTitle, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_camera_title)}</Text>
			<CameraScene culprit={culprit} time={lineupCase.cameraTime} />
			<Text style={[styles.hint, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_camera_caption)}</Text>

			{/* Witnesses */}
			<Text style={[styles.sectionTitle, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_witnesses_title)}</Text>
			{lineupCase.clues.map((clue, index) => {
				const revealed = finished || index < stored.revealedClueCount;
				const isNext = index === stored.revealedClueCount && !finished;
				if (revealed) {
					return (
						<View key={clue.trait} style={[cardStyle, styles.clueCard]}>
							<Ionicons name="chatbubble-ellipses-outline" size={22} color={textColor} />
							<View style={styles.clueTexts}>
								<Text style={[styles.clueWitness, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_witness_says, { witness: clue.witnessName })}</Text>
								<Text style={[styles.clueText, { color: textColor }]}>{translate(getClueKey(clue, lineupCase))}</Text>
							</View>
						</View>
					);
				}
				return (
					<Pressable
						key={clue.trait}
						disabled={!isNext}
						onPress={revealClue}
						accessibilityRole="button"
						style={({ pressed }) => [cardStyle, styles.clueCard, styles.hiddenClue, { borderColor: theme.screen.border, opacity: isNext ? (pressed ? 0.7 : 1) : 0.5 }]}
					>
						<Ionicons name="lock-closed-outline" size={22} color={mutedColor} />
						<View style={styles.clueTexts}>
							<Text style={[styles.clueText, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_witness_hidden, { witness: clue.witnessName })}</Text>
							<Text style={[styles.clueWitness, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_witness_cost, { points: SCORE_PER_CLUE })}</Text>
						</View>
					</Pressable>
				);
			})}

			{/* Lineup */}
			<Text style={[styles.sectionTitle, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_lineup_title)}</Text>
			{finished ? null : (
				<Text style={[styles.hint, { color: mutedColor }]}>
					{translate(GamesTranslationKeys.lineup_remaining, { count: lineupCase.suspects.length - excludedIds.length, total: lineupCase.suspects.length })}
				</Text>
			)}
			<LineupScene
				suspects={lineupCase.suspects}
				selectedId={finished ? stored.accusedId : stored.selectedId}
				excludedIds={excludedIds}
				revealedCulpritId={finished ? lineupCase.culpritId : null}
				onSelect={finished ? undefined : selectSuspect}
				onToggleExcluded={finished ? undefined : toggleExcluded}
				selectionColor={finished ? '#d64545' : PRIMARY_COLOR}
				textColor={textColor}
				mutedColor={mutedColor}
				texts={sceneTexts}
			/>
			{finished ? (
				<View style={[cardStyle, styles.resultCard, { borderColor: solved ? '#2e9d57' : '#d64545' }]}>
					<Text style={[styles.caseTitle, { color: textColor }]}>
						{translate(solved ? GamesTranslationKeys.lineup_solved_title : GamesTranslationKeys.lineup_failed_title)}
					</Text>
					<Text style={[styles.body, { color: textColor }]}>
						{solved
							? translate(GamesTranslationKeys.lineup_solved_text, { name: culprit.name, points })
							: translate(GamesTranslationKeys.lineup_failed_text, { accused: accusedSuspect?.name ?? '', name: culprit.name })}
					</Text>
					<Text style={[styles.sectionTitleSmall, { color: textColor }]}>{translate(GamesTranslationKeys.lineup_explanation_title)}</Text>
					{lineupCase.suspects.map((suspect) => {
						const contradictions = getContradictions(suspect.traits, culprit.traits);
						const isCulprit = suspect.id === lineupCase.culpritId;
						return (
							<View key={suspect.id} style={styles.explanationRow}>
								<Ionicons name={isCulprit ? 'checkmark-circle' : 'close-circle-outline'} size={20} color={isCulprit ? '#2e9d57' : mutedColor} />
								<Text style={[styles.explanationText, { color: textColor }]}>
									<Text style={styles.bold}>{`${suspect.letter} ${suspect.name}: `}</Text>
									{isCulprit
										? translate(GamesTranslationKeys.lineup_explanation_culprit)
										: translate(GamesTranslationKeys.lineup_explanation_mismatch, {
												traits: contradictions.map((trait) => translate(getTraitKey(trait))).join(', '),
											})}
								</Text>
							</View>
						);
					})}
				</View>
			) : (
				<>
					<Text style={[styles.hint, { color: mutedColor }]}>{translate(GamesTranslationKeys.lineup_tap_to_select)}</Text>
					<MyButton
						text={selectedSuspect ? translate(GamesTranslationKeys.lineup_accuse, { name: selectedSuspect.name }) : translate(GamesTranslationKeys.lineup_accuse_none)}
						icon="gavel"
						disabled={!selectedSuspect}
						onPress={accuse}
					/>
				</>
			)}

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
				<MyButton text={translate(GamesTranslationKeys.lineup_new_case)} icon="refresh" variant={finished ? 'primary' : 'secondary'} onPress={startNewCase} />
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	loading: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
	content: {
		padding: horizontalScreenPadding,
		paddingBottom: 48,
		gap: 12,
		width: '100%',
		maxWidth: 720,
		alignSelf: 'center',
	},
	card: {
		borderRadius: 14,
		padding: 16,
		gap: 6,
	},
	caseNumber: {
		fontSize: 13,
	},
	caseTitle: {
		fontSize: 22,
		fontWeight: '700',
	},
	body: {
		fontSize: 15,
		lineHeight: 21,
	},
	sectionTitle: {
		fontSize: 18,
		fontWeight: '700',
		marginTop: 8,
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
	hiddenClue: {
		borderWidth: 1,
		borderStyle: 'dashed',
	},
	clueTexts: {
		flex: 1,
		gap: 2,
	},
	clueWitness: {
		fontSize: 13,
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
