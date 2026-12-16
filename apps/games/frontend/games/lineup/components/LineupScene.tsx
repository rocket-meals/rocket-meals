import React, { useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { Suspect } from '../LineupCase';
import HeightChart, { getTopForHeight, VIEW_HEIGHT_CM } from './HeightChart';
import SuspectFigure, { getFigureTopGap, getFigureWidth } from './SuspectFigure';

const LABEL_WIDTH = 30;
/** Narrowest column a suspect may get, more suspects wrap into a second row. */
const MIN_COLUMN_WIDTH = 92;
const MAX_ROW_HEIGHT = 260;
/**
 * Width of a figure relative to its column. The avatar picture has empty space left and right
 * of the shoulders, so it may be wider than the column: the column clips only that empty part.
 */
const FIGURE_FILL = 1.25;
const CULPRIT_COLOR = '#2e9d57';
const EXCLUDED_COLOR = '#d64545';
/** The cross over a ruled out suspect sits on the face, about this far below the top of the head. */
const HEAD_CENTER_BELOW_TOP_CM = 12;

export type LineupSceneTexts = {
	/** Accessibility label of a suspect, e.g. "Suspect A, Alex". */
	suspectLabel: (suspect: Suspect) => string;
	exclude: (suspect: Suspect) => string;
	include: (suspect: Suspect) => string;
	excluded: string;
};

export type LineupSceneProps = {
	suspects: Suspect[];
	selectedId: string | null;
	excludedIds: readonly string[];
	/** After the accusation: highlights the culprit, the accused suspect and fades the rest. */
	revealedCulpritId?: string | null;
	onSelect?: (suspectId: string) => void;
	onToggleExcluded?: (suspectId: string) => void;
	selectionColor: string;
	textColor: string;
	mutedColor: string;
	texts: LineupSceneTexts;
};

type Layout = {
	perRow: number;
	columnWidth: number;
	pxPerCm: number;
	rowHeight: number;
};

/** Splits the lineup into rows so that every figure stays large enough on small phones. */
function getLayout(width: number, count: number): Layout {
	const available = Math.max(width - LABEL_WIDTH, 1);
	const maxPerRow = Math.max(1, Math.floor(available / MIN_COLUMN_WIDTH));
	const rows = Math.max(1, Math.ceil(count / maxPerRow));
	const perRow = Math.max(1, Math.ceil(count / rows));
	const columnWidth = available / perRow;
	const pxPerCm = Math.min(MAX_ROW_HEIGHT / VIEW_HEIGHT_CM, (columnWidth * FIGURE_FILL) / getFigureWidth(1));
	return { perRow, columnWidth, pxPerCm, rowHeight: VIEW_HEIGHT_CM * pxPerCm };
}

function chunk<T>(items: readonly T[], size: number): T[][] {
	return Array.from({ length: Math.ceil(items.length / size) }, (_, index) => items.slice(index * size, index * size + size));
}

/**
 * The lineup in front of the height chart, cropped to 140 to 220 cm like a real lineup photo.
 * Tapping a figure selects the suspect, the button below a figure marks it as ruled out.
 */
const LineupScene: React.FC<LineupSceneProps> = ({
	suspects,
	selectedId,
	excludedIds,
	revealedCulpritId,
	onSelect,
	onToggleExcluded,
	selectionColor,
	textColor,
	mutedColor,
	texts,
}) => {
	const [width, setWidth] = useState(0);
	const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
	const layout = getLayout(width, suspects.length);
	const figureWidth = getFigureWidth(layout.pxPerCm);
	const rows = chunk(suspects, layout.perRow);
	const revealed = Boolean(revealedCulpritId);
	const markSize = Math.min(layout.columnWidth * 0.75, 96);

	return (
		<View style={styles.container} onLayout={onLayout}>
			{width > 0
				? rows.map((row, rowIndex) => {
						// A shorter last row is centered under the full rows.
						const offset = LABEL_WIDTH + ((layout.perRow - row.length) * layout.columnWidth) / 2;
						return (
							<View key={rowIndex} style={styles.row}>
								<View style={[styles.frame, { height: layout.rowHeight }]}>
									<View style={[styles.spotlight, { left: width * 0.15, width: width * 0.7, height: layout.rowHeight * 0.6 }]} />
									<HeightChart
										pxPerCm={layout.pxPerCm}
										lineColor="#4a4a4a"
										labelColor="#3a3a3a"
										linesFrom={LABEL_WIDTH + 2}
										linesTo={width}
										labelLeft={0}
										labelWidth={LABEL_WIDTH - 4}
									/>
									{row.map((suspect, index) => {
										const selected = suspect.id === selectedId;
										const isCulprit = revealedCulpritId === suspect.id;
										const excluded = !revealed && excludedIds.includes(suspect.id);
										const faded = revealed ? !isCulprit && !selected : excluded;
										const highlightColor = isCulprit ? CULPRIT_COLOR : selectionColor;
										return (
											<Pressable
												key={suspect.id}
												onPress={onSelect ? () => onSelect(suspect.id) : undefined}
												disabled={!onSelect}
												accessibilityRole="button"
												accessibilityState={{ selected, disabled: !onSelect }}
												accessibilityLabel={excluded ? `${texts.suspectLabel(suspect)}, ${texts.excluded}` : texts.suspectLabel(suspect)}
												style={[styles.column, { left: offset + index * layout.columnWidth, width: layout.columnWidth, height: layout.rowHeight }]}
											>
												<View
													style={[
														styles.figure,
														{
															top: getTopForHeight(suspect.traits.heightCm, layout.pxPerCm) - getFigureTopGap(layout.pxPerCm),
															left: (layout.columnWidth - figureWidth) / 2,
															opacity: faded ? 0.3 : 1,
														},
													]}
												>
													<SuspectFigure suspect={suspect} pxPerCm={layout.pxPerCm} />
												</View>
												<View style={[styles.badge, { backgroundColor: selected || isCulprit ? highlightColor : '#ffffff', opacity: faded ? 0.5 : 1 }]} pointerEvents="none">
													<Text style={[styles.badgeText, { color: selected || isCulprit ? '#ffffff' : '#1d2328' }]}>{suspect.letter}</Text>
												</View>
												{excluded ? (
													<View
														style={[
															styles.excludedMark,
															{
																top: getTopForHeight(suspect.traits.heightCm - HEAD_CENTER_BELOW_TOP_CM, layout.pxPerCm) - markSize / 2,
																left: (layout.columnWidth - markSize) / 2,
																width: markSize,
																height: markSize,
															},
														]}
														pointerEvents="none"
													>
														<Ionicons name="close" size={markSize} color={EXCLUDED_COLOR} />
													</View>
												) : null}
												{selected || isCulprit ? <View style={[styles.selection, { borderColor: highlightColor }]} pointerEvents="none" /> : null}
											</Pressable>
										);
									})}
								</View>
								<View style={[styles.footer, { paddingLeft: offset }]}>
									{row.map((suspect) => {
										const excluded = excludedIds.includes(suspect.id);
										const selected = suspect.id === selectedId;
										return (
											<View key={suspect.id} style={[styles.footerColumn, { width: layout.columnWidth }]}>
												<Text
													style={[
														styles.name,
														{ color: selected ? textColor : mutedColor, fontWeight: selected ? '700' : '500' },
														excluded && !revealed ? styles.nameExcluded : null,
													]}
													numberOfLines={1}
												>
													{`${suspect.letter} ${suspect.name}`}
												</Text>
												{onToggleExcluded && !revealed ? (
													<Pressable
														onPress={() => onToggleExcluded(suspect.id)}
														accessibilityRole="button"
														accessibilityState={{ checked: excluded }}
														accessibilityLabel={excluded ? texts.include(suspect) : texts.exclude(suspect)}
														hitSlop={6}
														style={({ pressed }) => [
															styles.excludeButton,
															{
																borderColor: excluded ? EXCLUDED_COLOR : mutedColor,
																backgroundColor: excluded ? EXCLUDED_COLOR : 'transparent',
																opacity: pressed ? 0.6 : 1,
															},
														]}
													>
														<Ionicons name={excluded ? 'arrow-undo' : 'close'} size={16} color={excluded ? '#ffffff' : mutedColor} />
													</Pressable>
												) : null}
											</View>
										);
									})}
								</View>
							</View>
						);
					})
				: null}
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		gap: 10,
	},
	row: {
		gap: 6,
	},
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
	column: {
		position: 'absolute',
		top: 0,
		overflow: 'hidden',
	},
	selection: {
		position: 'absolute',
		top: 3,
		bottom: 3,
		left: 2,
		right: 2,
		borderWidth: 3,
		borderRadius: 10,
	},
	excludedMark: {
		position: 'absolute',
		alignItems: 'center',
		justifyContent: 'center',
	},
	figure: {
		position: 'absolute',
	},
	badge: {
		position: 'absolute',
		top: 8,
		left: 8,
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1,
		borderColor: '#1d2328',
		alignItems: 'center',
		justifyContent: 'center',
	},
	badgeText: {
		fontSize: 13,
		fontWeight: '700',
	},
	footer: {
		flexDirection: 'row',
	},
	footerColumn: {
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 2,
	},
	name: {
		fontSize: 13,
		textAlign: 'center',
	},
	nameExcluded: {
		textDecorationLine: 'line-through',
	},
	excludeButton: {
		width: 30,
		height: 30,
		borderRadius: 15,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
});

export default LineupScene;
