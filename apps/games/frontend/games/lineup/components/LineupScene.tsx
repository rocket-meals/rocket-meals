import React, { useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import type { Suspect } from '../LineupCase';
import HeightChart, { SCENE_HEIGHT_CM } from './HeightChart';
import SuspectFigure, { getFigureWidth } from './SuspectFigure';

const LABEL_WIDTH = 42;
const MAX_SCENE_HEIGHT = 320;
const FLOOR_HEIGHT = 14;
/** Space a figure gets inside its column. */
const FIGURE_FILL = 0.94;

export type LineupSceneProps = {
	suspects: Suspect[];
	selectedId: string | null;
	/** After the accusation: highlights the culprit, the accused suspect and fades the rest. */
	revealedCulpritId?: string | null;
	onSelect?: (suspectId: string) => void;
	accessibilityLabelFor: (suspect: Suspect) => string;
	selectionColor: string;
};

/**
 * The lineup in front of the height chart. Every suspect stands in an own column, tapping a
 * column selects that suspect.
 */
const LineupScene: React.FC<LineupSceneProps> = ({ suspects, selectedId, revealedCulpritId, onSelect, accessibilityLabelFor, selectionColor }) => {
	const [width, setWidth] = useState(0);
	const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
	const columnWidth = suspects.length > 0 ? (width - LABEL_WIDTH) / suspects.length : 0;
	const pxPerCm = Math.min(MAX_SCENE_HEIGHT / SCENE_HEIGHT_CM, (columnWidth * FIGURE_FILL) / getFigureWidth(1));
	const sceneHeight = SCENE_HEIGHT_CM * pxPerCm;
	const figureWidth = getFigureWidth(pxPerCm);

	return (
		<View style={[styles.frame, { height: sceneHeight + FLOOR_HEIGHT }]} onLayout={onLayout}>
			{width > 0 ? (
				<>
					<View style={[styles.spotlight, { left: width * 0.2, width: width * 0.6, height: sceneHeight * 0.5 }]} />
					<HeightChart width={width} pxPerCm={pxPerCm} lineColor="#4a4a4a" labelColor="#3a3a3a" labelSide="left" linesFrom={0} linesTo={width} />
					<View style={[styles.floor, { top: sceneHeight, height: FLOOR_HEIGHT }]} />
					{suspects.map((suspect, index) => {
						const selected = suspect.id === selectedId;
						const isCulprit = revealedCulpritId === suspect.id;
						const faded = revealedCulpritId ? !isCulprit && !selected : false;
						const left = LABEL_WIDTH + index * columnWidth;
						const figureHeight = suspect.traits.heightCm * pxPerCm + 0.1 * figureWidth;
						const highlightColor = isCulprit ? '#2e9d57' : selectionColor;
						return (
							<Pressable
								key={suspect.id}
								onPress={onSelect ? () => onSelect(suspect.id) : undefined}
								disabled={!onSelect}
								accessibilityRole="button"
								accessibilityState={{ selected }}
								accessibilityLabel={accessibilityLabelFor(suspect)}
								style={[styles.column, { left, width: columnWidth, height: sceneHeight + FLOOR_HEIGHT }]}
							>
								{selected || isCulprit ? (
									<View style={[styles.selection, { borderColor: highlightColor, backgroundColor: `${highlightColor}22` }]} />
								) : null}
								<View
									style={[
										styles.figure,
										{
											top: sceneHeight - figureHeight,
											left: (columnWidth - figureWidth) / 2,
											opacity: faded ? 0.35 : 1,
										},
									]}
								>
									<SuspectFigure suspect={suspect} pxPerCm={pxPerCm} showLetter badgeColor={selected || isCulprit ? highlightColor : '#ffffff'} />
								</View>
							</Pressable>
						);
					})}
				</>
			) : null}
		</View>
	);
};

const styles = StyleSheet.create({
	frame: {
		width: '100%',
		backgroundColor: '#e6e0d6',
		borderRadius: 12,
		overflow: 'hidden',
	},
	spotlight: {
		position: 'absolute',
		top: 0,
		backgroundColor: 'rgba(255, 255, 255, 0.35)',
		borderBottomLeftRadius: 400,
		borderBottomRightRadius: 400,
	},
	floor: {
		position: 'absolute',
		left: 0,
		right: 0,
		backgroundColor: '#c9c1b3',
	},
	column: {
		position: 'absolute',
		top: 0,
	},
	selection: {
		position: 'absolute',
		top: 4,
		bottom: 4,
		left: 2,
		right: 2,
		borderWidth: 3,
		borderRadius: 10,
	},
	figure: {
		position: 'absolute',
	},
});

export default LineupScene;
