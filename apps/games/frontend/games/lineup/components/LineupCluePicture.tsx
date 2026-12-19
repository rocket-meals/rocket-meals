import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import CluePicture from './CluePicture';
import { ClueKind, HairStyle, type Feature, type LineupClue, type Suspect, type SuspectTraits } from '../LineupCase';

const SIZE = 56;
const BADGE_SIZE = 22;
const STRIKE_COLOR = '#d64545';

export type LineupCluePictureProps = {
	clue: LineupClue;
	/** Only used as a base for the look pictures, the picture never shows who it is. */
	culprit: Suspect;
	/** The suspect a height comparison refers to. */
	otherSuspect?: Suspect;
	backgroundColor: string;
	textColor: string;
	badgeColor: string;
};

/** A suspect that has exactly the look of the feature, so the existing look pictures can draw it. */
function withFeature(suspect: Suspect, feature: Feature): Suspect {
	const value = feature.trait === 'glasses' ? feature.value === 'true' : feature.value;
	const traits = { ...suspect.traits, [feature.trait]: value } as SuspectTraits;
	// A hair color needs hair to be seen.
	const hairStyle = feature.trait === 'hairColor' && traits.hairStyle === HairStyle.BALD ? HairStyle.SHORT : traits.hairStyle;
	return { ...suspect, traits: { ...traits, hairStyle } };
}

const BADGE_ICONS: Partial<Record<ClueKind, React.ComponentProps<typeof Ionicons>['name']>> = {
	[ClueKind.NEXT_TO]: 'people',
	[ClueKind.NOT_NEXT_TO]: 'people',
	[ClueKind.EITHER_OR]: 'git-compare',
};

const STRUCK_KINDS: readonly ClueKind[] = [ClueKind.HAS_NOT, ClueKind.NOT_NEXT_TO, ClueKind.NOT_AT_EDGE];

/**
 * Small picture next to a clue: the look it names (crossed out when the culprit did not have
 * it, with a badge for neighbors or either or), an arrow with the letter for height
 * comparisons, or the two ends of the row.
 */
const LineupCluePicture: React.FC<LineupCluePictureProps> = ({ clue, culprit, otherSuspect, backgroundColor, textColor, badgeColor }) => {
	const struck = STRUCK_KINDS.includes(clue.kind);
	const badgeIcon = BADGE_ICONS[clue.kind];
	const content = (() => {
		if (clue.kind === ClueKind.HEIGHT) {
			const heightCm = clue.heightCm ?? culprit.traits.heightCm;
			return <CluePicture culprit={{ ...culprit, traits: { ...culprit.traits, heightCm } }} trait="heightCm" backgroundColor={backgroundColor} textColor={textColor} />;
		}
		if (clue.kind === ClueKind.TALLER_THAN || clue.kind === ClueKind.SHORTER_THAN) {
			return (
				<View style={[styles.frame, { backgroundColor }]}>
					<Ionicons name={clue.kind === ClueKind.TALLER_THAN ? 'arrow-up' : 'arrow-down'} size={22} color={textColor} />
					<Text style={[styles.letter, { color: textColor }]}>{otherSuspect?.letter ?? ''}</Text>
				</View>
			);
		}
		if (clue.kind === ClueKind.AT_EDGE || clue.kind === ClueKind.NOT_AT_EDGE) {
			return (
				<View style={[styles.frame, styles.row, { backgroundColor }]}>
					<Ionicons name="arrow-back" size={20} color={textColor} />
					<Ionicons name="arrow-forward" size={20} color={textColor} />
				</View>
			);
		}
		const feature = clue.feature as Feature;
		return <CluePicture culprit={withFeature(culprit, feature)} trait={feature.trait} backgroundColor={backgroundColor} textColor={textColor} />;
	})();
	return (
		<View style={styles.container}>
			{content}
			{struck ? <View pointerEvents="none" style={[styles.strike, { backgroundColor: STRIKE_COLOR }]} /> : null}
			{badgeIcon ? (
				<View style={[styles.badge, { backgroundColor: badgeColor }]}>
					<Ionicons name={badgeIcon} size={14} color={textColor} />
				</View>
			) : null}
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: SIZE,
		height: SIZE,
		alignItems: 'center',
		justifyContent: 'center',
	},
	frame: {
		width: SIZE,
		height: SIZE,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	row: {
		flexDirection: 'row',
		gap: 2,
	},
	letter: {
		fontSize: 18,
		fontWeight: '800',
		lineHeight: 20,
	},
	strike: {
		position: 'absolute',
		width: SIZE * 0.82,
		height: 3,
		borderRadius: 2,
		transform: [{ rotate: '-35deg' }],
	},
	badge: {
		position: 'absolute',
		right: -4,
		bottom: -4,
		width: BADGE_SIZE,
		height: BADGE_SIZE,
		borderRadius: BADGE_SIZE / 2,
		alignItems: 'center',
		justifyContent: 'center',
	},
});

export default LineupCluePicture;
