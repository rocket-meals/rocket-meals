import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AvatarStyle, MyAvatar } from 'repo-depkit-common-ui';
import { getClueAvatarOptions, OUTFIT_COLOR_HEX } from '../LineupAvatar';
import type { Suspect, TraitKey } from '../LineupCase';

const SIZE = 56;
/** The avatar is drawn larger and cropped, so the beard or the clothing fills the picture. */
const FACE_ZOOM = 1.9;
const CLOTHING_ZOOM = 2.5;

export type CluePictureProps = {
	culprit: Suspect;
	trait: TraitKey;
	backgroundColor: string;
};

/**
 * Small picture next to a witness statement: the beard on a neutral face, the clothing on a
 * neutral bust, or a shirt in the color. The player sees at once what to look for.
 */
const CluePicture: React.FC<CluePictureProps> = ({ culprit, trait, backgroundColor }) => {
	if (trait === 'outfitColor') {
		return (
			<View style={[styles.frame, { backgroundColor }]}>
				{/* a plain color box: a shirt icon would be mistaken for the clothing type */}
				<View style={[styles.swatch, { backgroundColor: `#${OUTFIT_COLOR_HEX[culprit.traits.outfitColor]}` }]} />
			</View>
		);
	}
	if (trait !== 'facialHair' && trait !== 'outfit') return null;
	const avatarSize = SIZE * (trait === 'facialHair' ? FACE_ZOOM : CLOTHING_ZOOM);
	// face: lower half of the head, clothing: the bottom edge of the bust with the shoulders
	const top = trait === 'facialHair' ? -avatarSize * 0.3 : SIZE - avatarSize;
	return (
		<View style={[styles.frame, { backgroundColor }]}>
			<View style={[styles.avatar, { top, left: (SIZE - avatarSize) / 2 }]}>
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
});

export default CluePicture;
