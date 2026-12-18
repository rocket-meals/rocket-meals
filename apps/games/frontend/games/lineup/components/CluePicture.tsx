import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AvatarStyle, MyAvatar } from 'repo-depkit-common-ui';
import { getClueAvatarOptions, OUTFIT_COLOR_HEX, type ClueAvatarTrait } from '../LineupAvatar';
import { getHeightStepCm, type Suspect, type TraitKey } from '../LineupCase';

const SIZE = 56;
/** The avatar is drawn larger and cropped, so the beard, the hair or the clothing fills the picture. */
const ZOOM: Record<ClueAvatarTrait, number> = {
	facialHair: 1.9,
	hairStyle: 1.35,
	hairColor: 1.35,
	outfit: 2.5,
};
const RULER_COLOR = 'rgba(127, 127, 127, 0.45)';
const NO_GLASSES_COLOR = '#d64545';

export type CluePictureProps = {
	culprit: Suspect;
	trait: TraitKey;
	backgroundColor: string;
	textColor: string;
};

/** Vertical offset of the cropped avatar: face, head with hair, or the shoulders. */
function getAvatarTop(trait: ClueAvatarTrait, avatarSize: number): number {
	if (trait === 'facialHair') return -avatarSize * 0.3;
	if (trait === 'outfit') return SIZE - avatarSize;
	return -avatarSize * 0.04;
}

/**
 * Small picture next to a clue: the height on a ruler, glasses, the hair or the beard on a
 * neutral face, the clothing on a neutral bust, or a color box. The player sees at once what
 * to look for.
 */
const CluePicture: React.FC<CluePictureProps> = ({ culprit, trait, backgroundColor, textColor }) => {
	const { traits } = culprit;
	if (trait === 'outfitColor') {
		return (
			<View style={[styles.frame, { backgroundColor }]}>
				{/* a plain color box: a shirt icon would be mistaken for the clothing type */}
				<View style={[styles.swatch, { backgroundColor: `#${OUTFIT_COLOR_HEX[traits.outfitColor]}` }]} />
			</View>
		);
	}
	if (trait === 'heightCm') {
		return (
			<View style={[styles.frame, { backgroundColor }]}>
				{[0.2, 0.4, 0.6, 0.8].map((position) => (
					<View key={position} style={[styles.rulerLine, { top: SIZE * position, backgroundColor: RULER_COLOR }]} />
				))}
				<Text style={[styles.heightNumber, { color: textColor }]}>{getHeightStepCm(traits.heightCm)}</Text>
				<Text style={[styles.heightUnit, { color: textColor }]}>cm</Text>
			</View>
		);
	}
	if (trait === 'glasses') {
		return (
			<View style={[styles.frame, { backgroundColor }]}>
				<Ionicons name="glasses-outline" size={SIZE * 0.68} color={textColor} />
				{traits.glasses ? null : <View style={[styles.strike, { backgroundColor: NO_GLASSES_COLOR }]} />}
			</View>
		);
	}
	const avatarSize = SIZE * ZOOM[trait];
	return (
		<View style={[styles.frame, { backgroundColor }]}>
			<View style={[styles.avatar, { top: getAvatarTop(trait, avatarSize), left: (SIZE - avatarSize) / 2 }]}>
				<MyAvatar style={AvatarStyle.AVATAAARS} size={avatarSize} rounded={false} backgroundColor="transparent" options={getClueAvatarOptions(culprit, trait)} />
			</View>
		</View>
	);
};

const styles = StyleSheet.create({
	frame: {
		width: SIZE,
		height: SIZE,
		borderRadius: 12,
		overflow: 'hidden',
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatar: {
		position: 'absolute',
	},
	swatch: {
		width: SIZE * 0.68,
		height: SIZE * 0.68,
		borderRadius: 8,
		borderWidth: 2,
		borderColor: 'rgba(255, 255, 255, 0.35)',
	},
	rulerLine: {
		position: 'absolute',
		left: 0,
		width: SIZE * 0.3,
		height: 1,
	},
	heightNumber: {
		fontSize: 20,
		fontWeight: '800',
		lineHeight: 22,
	},
	heightUnit: {
		fontSize: 11,
		fontWeight: '600',
		lineHeight: 13,
	},
	strike: {
		position: 'absolute',
		width: SIZE * 0.82,
		height: 3,
		borderRadius: 2,
		transform: [{ rotate: '-35deg' }],
	},
});

export default CluePicture;
