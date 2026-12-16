import React, { useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import type { Suspect } from '../LineupCase';
import HeightChart, { SCENE_HEIGHT_CM } from './HeightChart';
import SuspectFigure, { getFigureWidth } from './SuspectFigure';

const MAX_SCENE_HEIGHT = 300;
const FLOOR_HEIGHT = 18;

export type CameraSceneProps = {
	culprit: Suspect;
	time: string;
};

/**
 * The surveillance camera picture: the masked culprit in front of the height chart next to
 * the door, with the smashed display case on the left. Shows height, hair and glasses only.
 */
const CameraScene: React.FC<CameraSceneProps> = ({ culprit, time }) => {
	const [width, setWidth] = useState(0);
	const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
	const pxPerCm = MAX_SCENE_HEIGHT / SCENE_HEIGHT_CM;
	const sceneHeight = SCENE_HEIGHT_CM * pxPerCm;
	const figureWidth = getFigureWidth(pxPerCm);
	const figureLeft = width * 0.62 - figureWidth / 2;

	return (
		<View style={[styles.frame, { height: sceneHeight + FLOOR_HEIGHT }]} onLayout={onLayout}>
			{width > 0 ? (
				<>
					{/* door */}
					<View style={[styles.door, { left: width - 64, top: sceneHeight - 210 * pxPerCm, height: 210 * pxPerCm }]} />
					<HeightChart width={width} pxPerCm={pxPerCm} lineColor="#9fb3d9" labelColor="#c9d6ef" labelSide="left" linesFrom={width * 0.38} linesTo={width - 72} />
					{/* display case with broken glass */}
					<View style={[styles.counter, { top: sceneHeight - 90 * pxPerCm, height: 90 * pxPerCm, width: width * 0.3 }]} />
					<View style={[styles.glass, { top: sceneHeight - 120 * pxPerCm, height: 30 * pxPerCm, width: width * 0.3 }]}>
						<View style={[styles.crack, { transform: [{ rotate: '35deg' }] }]} />
						<View style={[styles.crack, { transform: [{ rotate: '-50deg' }], left: '55%' }]} />
					</View>
					<View style={[styles.floor, { top: sceneHeight, height: FLOOR_HEIGHT }]} />
					<View style={[styles.figure, { left: figureLeft, top: sceneHeight - culprit.traits.heightCm * pxPerCm - 0.1 * figureWidth }]}>
						<SuspectFigure suspect={culprit} pxPerCm={pxPerCm} masked />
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
		backgroundColor: '#3a4868',
		borderRadius: 12,
		overflow: 'hidden',
	},
	door: {
		position: 'absolute',
		width: 54,
		backgroundColor: '#4d6089',
		borderWidth: 2,
		borderColor: '#2c3954',
	},
	counter: {
		position: 'absolute',
		left: 10,
		backgroundColor: '#58637a',
		borderTopWidth: 3,
		borderTopColor: '#7b879e',
	},
	glass: {
		position: 'absolute',
		left: 10,
		backgroundColor: 'rgba(200, 225, 255, 0.25)',
		borderWidth: 1,
		borderColor: 'rgba(220, 235, 255, 0.7)',
		overflow: 'hidden',
	},
	crack: {
		position: 'absolute',
		top: '50%',
		left: '20%',
		width: '45%',
		height: 1.5,
		backgroundColor: 'rgba(255, 255, 255, 0.85)',
	},
	floor: {
		position: 'absolute',
		left: 0,
		right: 0,
		backgroundColor: '#2c3650',
	},
	figure: {
		position: 'absolute',
	},
	rec: {
		position: 'absolute',
		bottom: 26,
		left: 12,
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
	},
	recDot: {
		width: 10,
		height: 10,
		borderRadius: 5,
		backgroundColor: '#ff3b30',
	},
	recText: {
		color: '#ffffff',
		fontSize: 13,
		fontWeight: '600',
		fontVariant: ['tabular-nums'],
	},
	corner: {
		position: 'absolute',
		width: CORNER,
		height: CORNER,
		borderColor: '#ffffff',
	},
	cornerTopLeft: { top: 6, left: 6, borderTopWidth: 2, borderLeftWidth: 2 },
	cornerTopRight: { top: 6, right: 6, borderTopWidth: 2, borderRightWidth: 2 },
	cornerBottomLeft: { bottom: 6, left: 6, borderBottomWidth: 2, borderLeftWidth: 2 },
	cornerBottomRight: { bottom: 6, right: 6, borderBottomWidth: 2, borderRightWidth: 2 },
});

export default CameraScene;
