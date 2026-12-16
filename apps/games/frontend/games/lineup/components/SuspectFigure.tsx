import React from 'react';
import { StyleSheet, View } from 'react-native';
import { AvatarStyle, MyAvatar } from 'repo-depkit-common-ui';
import { getBodyColor, getSuspectAvatarOptions, MASK_COLOR_HEX } from '../LineupAvatar';
import { Outfit, type Suspect } from '../LineupCase';

/**
 * Real size of the avatar picture (head and shoulders) in centimeters. The avataaars bust
 * shows the head roughly in its upper 60 percent, which makes heads of about 23 cm.
 */
const AVATAR_SIZE_CM = 40;
/** Space above the hair inside the avatar picture, as part of its size. */
const AVATAR_TOP_GAP = 0.1;
/** The avatar shoulders end at its bottom edge, the torso continues there. */
const TORSO_WIDTH = 0.715;
/** Arms hang along the sides of the torso, as part of its width. */
const ARM_WIDTH = 0.19;
const HAND_HEIGHT_CM = 9;
const LEG_WIDTH = 0.26;
const SHOE_HEIGHT_CM = 4;

export type SuspectFigureProps = {
	suspect: Suspect;
	/** Pixels per centimeter of the scene. */
	pxPerCm: number;
	/** Draws the culprit as the surveillance camera saw them (mask, black hoodie). */
	masked?: boolean;
};

/** Width in pixels a figure needs at the given scale. */
export function getFigureWidth(pxPerCm: number): number {
	return AVATAR_SIZE_CM * pxPerCm;
}

/** Pixels between the top edge of a figure and the top of its head. */
export function getFigureTopGap(pxPerCm: number): number {
	return AVATAR_TOP_GAP * Math.round(AVATAR_SIZE_CM * pxPerCm);
}

/**
 * A suspect standing on the floor: the shared avatar as head and shoulders, plus a simple
 * torso and legs below, so the top of the head sits exactly at the suspect's height. The
 * parent positions the figure with its bottom edge on the floor line.
 */
const SuspectFigure: React.FC<SuspectFigureProps> = ({ suspect, pxPerCm, masked = false }) => {
	const avatarSize = Math.round(AVATAR_SIZE_CM * pxPerCm);
	const heightPx = suspect.traits.heightCm * pxPerCm;
	const avatarTop = AVATAR_TOP_GAP * avatarSize;
	const figureHeight = heightPx + avatarTop;
	const bustBottom = avatarSize;
	const hipFromTop = figureHeight - heightPx * 0.48;
	const bodyColor = getBodyColor(suspect, masked);
	const pantsColor = masked ? '#1d2328' : `#${suspect.pantsColor}`;
	const shoeHeight = SHOE_HEIGHT_CM * pxPerCm;
	const torsoWidth = avatarSize * TORSO_WIDTH;
	const legWidth = avatarSize * LEG_WIDTH;
	const legGap = avatarSize * 0.03;
	const torsoLeft = (avatarSize - torsoWidth) / 2;
	const armWidth = torsoWidth * ARM_WIDTH;
	const armTop = bustBottom - avatarSize * 0.02;
	const armBottom = hipFromTop + heightPx * 0.04;
	const handHeight = HAND_HEIGHT_CM * pxPerCm;
	const handColor = `#${masked ? MASK_COLOR_HEX : suspect.skinColor}`;

	return (
		<View style={{ width: avatarSize, height: figureHeight }} pointerEvents="none">
			{/* torso, behind the shoulders of the avatar */}
			<View
				style={[
					styles.torso,
					{
						top: bustBottom - avatarSize * 0.02,
						left: (avatarSize - torsoWidth) / 2,
						width: torsoWidth,
						height: Math.max(hipFromTop - bustBottom + avatarSize * 0.02, 0),
						backgroundColor: bodyColor,
						borderBottomLeftRadius: avatarSize * 0.06,
						borderBottomRightRadius: avatarSize * 0.06,
					},
				]}
			/>
			{/* arms with sleeves in the outfit color, a seam separates them from the torso */}
			{[-1, 1].map((side) => (
				<React.Fragment key={`arm${side}`}>
					<View
						style={[
							styles.arm,
							{
								top: armTop,
								left: side < 0 ? torsoLeft : torsoLeft + torsoWidth - armWidth,
								width: armWidth,
								height: armBottom - armTop,
								backgroundColor: bodyColor,
								borderColor: SEAM,
								borderLeftWidth: side < 0 ? 0 : 1.5,
								borderRightWidth: side < 0 ? 1.5 : 0,
								borderBottomLeftRadius: armWidth / 2,
								borderBottomRightRadius: armWidth / 2,
							},
						]}
					/>
					<View
						style={[
							styles.arm,
							{
								top: armBottom - armWidth * 0.3,
								left: (side < 0 ? torsoLeft : torsoLeft + torsoWidth - armWidth) + armWidth * 0.1,
								width: armWidth * 0.8,
								height: handHeight,
								backgroundColor: handColor,
								borderRadius: armWidth * 0.4,
							},
						]}
					/>
				</React.Fragment>
			))}
			{masked ? null : (
				<OutfitDetails
					outfit={suspect.traits.outfit}
					top={bustBottom}
					left={torsoLeft + armWidth}
					width={torsoWidth - 2 * armWidth}
					height={Math.max(hipFromTop - bustBottom, 0)}
				/>
			)}
			{/* legs */}
			{[-1, 1].map((side) => (
				<View
					key={side}
					style={[
						styles.leg,
						{
							top: hipFromTop - 1,
							left: avatarSize / 2 + (side < 0 ? -legWidth - legGap / 2 : legGap / 2),
							width: legWidth,
							height: figureHeight - hipFromTop - shoeHeight + 1,
							backgroundColor: pantsColor,
						},
					]}
				/>
			))}
			{/* shoes */}
			{[-1, 1].map((side) => (
				<View
					key={`shoe${side}`}
					style={[
						styles.shoe,
						{
							top: figureHeight - shoeHeight,
							left: avatarSize / 2 + (side < 0 ? -legWidth - legGap / 2 - legWidth * 0.15 : legGap / 2),
							width: legWidth * 1.15,
							height: shoeHeight,
							borderRadius: shoeHeight / 2,
						},
					]}
				/>
			))}
			<View style={[styles.avatar, { top: 0 }]}>
				<MyAvatar style={AvatarStyle.AVATAAARS} size={avatarSize} rounded={false} backgroundColor="transparent" options={getSuspectAvatarOptions(suspect, masked)} />
			</View>
		</View>
	);
};

const SHADE = 'rgba(0, 0, 0, 0.2)';
const SEAM = 'rgba(0, 0, 0, 0.22)';

/**
 * Makes the clothing type readable on the torso as well, not only on the small shoulders of
 * the avatar: blazer with open front and shirt, hoodie with pocket, sweater with ribbed hem.
 */
const OutfitDetails: React.FC<{ outfit: Outfit; top: number; left: number; width: number; height: number }> = ({ outfit, top, left, width, height }) => {
	switch (outfit) {
		case Outfit.BLAZER:
			return (
				<>
					<View style={[styles.detail, { top: top - 2, left: left + width * 0.4, width: width * 0.2, height: height * 0.75, backgroundColor: '#f4f4f4' }]} />
					<View style={[styles.detail, { top: top - 2, left: left + width * 0.49, width: width * 0.02, height: height * 0.75, backgroundColor: SHADE }]} />
				</>
			);
		case Outfit.HOODIE:
			return <View style={[styles.detail, { top: top + height * 0.55, left: left + width * 0.2, width: width * 0.6, height: height * 0.25, backgroundColor: SHADE, borderTopLeftRadius: width * 0.1, borderTopRightRadius: width * 0.1 }]} />;
		case Outfit.SWEATER:
			return <View style={[styles.detail, { top: top + height * 0.86, left, width, height: height * 0.14, backgroundColor: SHADE }]} />;
		case Outfit.SHIRT:
			return null;
	}
};

const styles = StyleSheet.create({
	detail: {
		position: 'absolute',
	},
	avatar: {
		position: 'absolute',
		left: 0,
	},
	torso: {
		position: 'absolute',
	},
	arm: {
		position: 'absolute',
	},
	leg: {
		position: 'absolute',
	},
	shoe: {
		position: 'absolute',
		backgroundColor: '#1d2328',
	},
});

export default SuspectFigure;
