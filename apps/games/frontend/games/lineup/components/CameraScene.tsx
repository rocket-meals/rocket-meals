import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import type { Suspect } from '../LineupCase';
import HeightChart, { getTopForHeight, VIEW_HEIGHT_CM } from './HeightChart';
import SuspectFigure, { getFigureTopGap, getFigureWidth } from './SuspectFigure';

const MAX_SCENE_HEIGHT = 380;
/** The scene never gets wider than this ratio of its height, so the figure stays large on tablets. */
const MAX_WIDTH_PER_HEIGHT = 1.6;
const LABEL_WIDTH = 30;
const DOOR_HEIGHT_CM = 210;

export type CameraSceneProps = {
	culprit: Suspect;
	time: string;
};

/**
 * The surveillance camera picture: the masked culprit in front of the height chart next to
 * the door, cropped like the lineup to 140 to 220 cm. Shows height, hair and glasses only.
 */
const CameraScene: React.FC<CameraSceneProps> = ({ culprit, time }) => {
	const [width, setWidth] = useState(0);
	const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
	const sceneHeight = Math.min(MAX_SCENE_HEIGHT, Math.max(width / MAX_WIDTH_PER_HEIGHT, 300));
	const pxPerCm = sceneHeight / VIEW_HEIGHT_CM;
	const figureWidth = getFigureWidth(pxPerCm);
	const doorWidth = Math.min(width * 0.22, 110);
	const doorLeft = width - doorWidth - 16;
	const linesFrom = LABEL_WIDTH + 8;
	const figureLeft = linesFrom + (doorLeft - linesFrom) * 0.55 - figureWidth / 2;
	const doorTop = getTopForHeight(DOOR_HEIGHT_CM, pxPerCm);

	return (
		<View testID="lineup-camera" style={[styles.frame, { height: sceneHeight }]} onLayout={onLayout}>
			{width > 0 ? (
				<>
					{/* door with frame and handle, its top edge is at 210 cm */}
					<View style={[styles.door, { left: doorLeft, top: doorTop, width: doorWidth, height: sceneHeight - doorTop + 4 }]}>
						<View style={[styles.doorWindow, { height: Math.min(40 * pxPerCm, sceneHeight * 0.35) }]} />
					</View>
					<HeightChart
						pxPerCm={pxPerCm}
						lineColor="#56657d"
						labelColor="#2c3647"
						linesFrom={linesFrom}
						linesTo={doorLeft - 6}
						labelLeft={4}
						labelWidth={LABEL_WIDTH}
					/>
					<View style={[styles.figure, { left: figureLeft, top: getTopForHeight(culprit.traits.heightCm, pxPerCm) - getFigureTopGap(pxPerCm) }]}>
						<SuspectFigure suspect={culprit} pxPerCm={pxPerCm} masked />
					</View>
					{/* scan lines of the camera picture */}
					<View style={styles.scanLines} pointerEvents="none">
						{Array.from({ length: Math.floor(sceneHeight / 6) }, (_, index) => (
							<View key={index} style={styles.scanLine} />
						))}
					</View>
					<View style={styles.rec}>
						<View style={styles.recDot} />
						{/* "REC" and the time stamp imitate a camera overlay, they are not language. */}
						<Text style={styles.recText}>{`REC  ${time}`}</Text>
					</View>
					{/* corner marks of the camera viewfinder */}
					<View style={[styles.corner, styles.cornerTopLeft]} />
					<View style={[styles.corner, styles.cornerTopRight]} />
					<View style={[styles.corner, styles.cornerBottomLeft]} />
					<View style={[styles.corner, styles.cornerBottomRight]} />
				</>
			) : null}
		</View>
	);
};

const CORNER = 18;

const styles = StyleSheet.create({
	frame: {
		width: '100%',
		// light wall: dark hair and the black mask must stand out against it
		backgroundColor: '#c3cbd6',
		borderRadius: 12,
		overflow: 'hidden',
	},
	door: {
		position: 'absolute',
		backgroundColor: '#99a6b8',
		borderWidth: 3,
		borderColor: '#5d6b80',
		alignItems: 'center',
		paddingTop: 10,
	},
	doorWindow: {
		width: '60%',
		backgroundColor: 'rgba(235, 242, 252, 0.6)',
		borderWidth: 2,
		borderColor: '#5d6b80',
	},
	figure: {
		position: 'absolute',
	},
	scanLines: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		justifyContent: 'space-between',
	},
	scanLine: {
		height: 1,
		backgroundColor: 'rgba(0, 0, 0, 0.035)',
	},
	rec: {
		position: 'absolute',
		top: 12,
		right: 14,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		backgroundColor: 'rgba(0, 0, 0, 0.35)',
		borderRadius: 6,
		paddingHorizontal: 6,
		paddingVertical: 2,
	},
	recDot: {
		width: 9,
		height: 9,
		borderRadius: 5,
		backgroundColor: '#ff3b30',
	},
	recText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	corner: {
		position: 'absolute',
		width: CORNER,
		height: CORNER,
		borderColor: '#2c3647',
	},
	cornerTopLeft: { top: 6, left: 6, borderTopWidth: 2, borderLeftWidth: 2 },
	cornerTopRight: { top: 6, right: 6, borderTopWidth: 2, borderRightWidth: 2 },
	cornerBottomLeft: { bottom: 6, left: 6, borderBottomWidth: 2, borderLeftWidth: 2 },
	cornerBottomRight: { bottom: 6, right: 6, borderBottomWidth: 2, borderRightWidth: 2 },
});

export default CameraScene;
