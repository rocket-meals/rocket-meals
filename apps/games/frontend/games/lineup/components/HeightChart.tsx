import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/**
 * The scenes only show the part of the wall where heights are compared, like the crop of a
 * real lineup photo: the camera from 140 cm up to 220 cm. Everything below is cut off.
 */
export const VIEW_FROM_CM = 140;
export const VIEW_TO_CM = 220;
export const VIEW_HEIGHT_CM = VIEW_TO_CM - VIEW_FROM_CM;
/**
 * The lineup reaches lower than the camera, so the clothing below the shoulders stays visible
 * even for the smallest suspects: the witnesses describe it.
 */
export const LINEUP_VIEW_FROM_CM = 115;
export const LINEUP_VIEW_HEIGHT_CM = VIEW_TO_CM - LINEUP_VIEW_FROM_CM;
const LINE_STEP_CM = 5;
const LABEL_STEP_CM = 10;

/** Distance in pixels from the top edge of a scene to the given height. */
export function getTopForHeight(cm: number, pxPerCm: number): number {
	return (VIEW_TO_CM - cm) * pxPerCm;
}

export type HeightChartProps = {
	pxPerCm: number;
	lineColor: string;
	labelColor: string;
	/** Horizontal range of the lines, in pixels from the left edge. */
	linesFrom: number;
	linesTo: number;
	/** Left edge of the labels, they are right aligned in front of the lines. */
	labelLeft: number;
	labelWidth: number;
	/** Lowest height shown, defaults to the camera crop. */
	fromCm?: number;
};

/**
 * The height chart behind the figures, like the lines on a police lineup wall: a thin line
 * every 5 cm, a strong one with a label every 10 cm.
 */
const HeightChart: React.FC<HeightChartProps> = ({ pxPerCm, lineColor, labelColor, linesFrom, linesTo, labelLeft, labelWidth, fromCm = VIEW_FROM_CM }) => {
	const lines = Array.from({ length: (VIEW_TO_CM - fromCm) / LINE_STEP_CM + 1 }, (_, i) => fromCm + i * LINE_STEP_CM);
	return (
		<View style={StyleSheet.absoluteFill} pointerEvents="none">
			{lines.map((cm) => {
				const strong = cm % LABEL_STEP_CM === 0;
				const top = getTopForHeight(cm, pxPerCm);
				return (
					<React.Fragment key={cm}>
						<View
							style={[
								styles.line,
								{
									top: top - (strong ? 1 : 0.5),
									left: linesFrom,
									width: linesTo - linesFrom,
									height: strong ? 2 : 1,
									backgroundColor: lineColor,
									opacity: strong ? 0.85 : 0.4,
								},
							]}
						/>
						{strong && cm > fromCm && cm < VIEW_TO_CM ? (
							<Text style={[styles.label, { top: top - 7, left: labelLeft, width: labelWidth, color: labelColor }]}>
								{/* Technical number on the wall, not translated (like the marks on a real height chart). */}
								{String(cm)}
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
		fontSize: 11,
		lineHeight: 14,
		fontWeight: '600',
		textAlign: 'right',
		fontVariant: ['tabular-nums'],
	},
});

export default HeightChart;
