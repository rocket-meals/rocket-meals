import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/** The scene shows everything from the floor up to this height. */
export const SCENE_HEIGHT_CM = 206;
const LINE_FROM_CM = 140;
const LINE_TO_CM = 200;
const LINE_STEP_CM = 5;
const LABEL_STEP_CM = 20;
const LABEL_FIRST_CM = 150;

export type HeightChartProps = {
	width: number;
	pxPerCm: number;
	lineColor: string;
	labelColor: string;
	labelSide: 'left' | 'right';
	/** Horizontal range of the lines, in pixels from the left edge. */
	linesFrom: number;
	linesTo: number;
};

/**
 * The height chart behind the figures, like the lines on a police lineup wall: a thin line
 * every 5 cm, a strong one every 10 cm, labels at 150, 170 and 190 cm.
 */
const HeightChart: React.FC<HeightChartProps> = ({ width, pxPerCm, lineColor, labelColor, labelSide, linesFrom, linesTo }) => {
	const sceneHeight = SCENE_HEIGHT_CM * pxPerCm;
	const lines = Array.from({ length: (LINE_TO_CM - LINE_FROM_CM) / LINE_STEP_CM + 1 }, (_, i) => LINE_FROM_CM + i * LINE_STEP_CM);
	return (
		<View style={[StyleSheet.absoluteFill, { width }]} pointerEvents="none">
			{lines.map((cm) => {
				const strong = cm % 10 === 0;
				const showLabel = cm >= LABEL_FIRST_CM && (cm - LABEL_FIRST_CM) % LABEL_STEP_CM === 0;
				const top = sceneHeight - cm * pxPerCm;
				return (
					<React.Fragment key={cm}>
						<View
							style={[
								styles.line,
								{
									top,
									left: linesFrom,
									width: linesTo - linesFrom,
									height: strong ? 2 : 1,
									backgroundColor: lineColor,
									opacity: strong ? 0.9 : 0.45,
								},
							]}
						/>
						{showLabel ? (
							<Text
								style={[
									styles.label,
									{ top: top - 8, color: labelColor },
									labelSide === 'left' ? { left: Math.max(linesFrom - 50, 2), textAlign: linesFrom > 50 ? 'right' : 'left' } : { left: linesTo + 4 },
								]}
							>
								{/* Technical unit label, not translated (like the marks on a real height chart). */}
								{`${cm} cm`}
							</Text>
						) : null}
					</React.Fragment>
				);
			})}
		</View>
	);
};

const styles = StyleSheet.create({
	line: {
		position: 'absolute',
	},
	label: {
		position: 'absolute',
		width: 46,
		fontSize: 10,
		fontVariant: ['tabular-nums'],
	},
});

export default HeightChart;
