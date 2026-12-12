import React, { useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import { GEONEXIA_BLUE, GEONEXIA_GREEN, LoadingDots } from '../StartupLoader';

// Honeycomb geometry (pointy-top hexagons drawn with the hexagon icon).
const HEX_SIZE = 64;
const HEX_COL_STEP = HEX_SIZE * 0.88;
const HEX_ROW_STEP = HEX_SIZE * 0.76;
const GRID_COLS = 9;
const GRID_ROWS = 16;
const WAVE_DURATION_MS = 2600;

type HexCell = { key: string; left: number; top: number; delay: number; green: boolean };

/** Builds a honeycomb around the screen centre, each cell delayed by its ring distance. */
function buildHoneycomb(): HexCell[] {
	const centerCol = Math.floor(GRID_COLS / 2);
	const centerRow = Math.floor(GRID_ROWS / 2);
	return Array.from({ length: GRID_ROWS * GRID_COLS }, (_, index) => {
		const row = Math.floor(index / GRID_COLS);
		const col = index % GRID_COLS;
		const offset = row % 2 === 0 ? 0 : HEX_COL_STEP / 2;
		const distance = Math.hypot(col - centerCol, (row - centerRow) * 0.8);
		return {
			key: `${row}-${col}`,
			left: (col - centerCol) * HEX_COL_STEP + offset - HEX_SIZE / 2,
			top: (row - centerRow) * HEX_ROW_STEP - HEX_SIZE / 2,
			delay: distance * 140,
			green: (row * 7 + col * 3) % 5 === 0,
		};
	});
}

/** A single honeycomb cell that lights up when the wave passes it. */
function HexCellView({ cell, progress, baseColor }: Readonly<{ cell: HexCell; progress: Animated.Value; baseColor: string }>) {
	const start = Math.min(cell.delay / WAVE_DURATION_MS, 0.8);
	const opacity = progress.interpolate({
		inputRange: [0, start, Math.min(start + 0.12, 0.99), Math.min(start + 0.35, 1)],
		outputRange: [0.08, 0.08, 0.55, 0.08],
		extrapolate: 'clamp',
	});
	return (
		<Animated.View style={[styles.cell, { left: cell.left, top: cell.top, opacity }]}>
			<MaterialCommunityIcons name="hexagon-outline" size={HEX_SIZE} color={cell.green ? GEONEXIA_GREEN : baseColor} />
		</Animated.View>
	);
}

/**
 * Shown while the map web view loads. A honeycomb of hex tiles (the game board
 * of Geonexia) lights up in waves from the centre, a location pin bounces
 * above its shadow and a short status line sits below. Follows the app theme.
 */
export function MapLoadingOverlay() {
	const { isDark } = useTheme();
	const { translate } = useTranslation();
	const cells = useMemo(buildHoneycomb, []);

	const wave = useRef(new Animated.Value(0)).current;
	const bounce = useRef(new Animated.Value(0)).current;
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		const waveLoop = Animated.loop(
			Animated.timing(wave, { toValue: 1, duration: WAVE_DURATION_MS, easing: Easing.linear, useNativeDriver: true }),
		);
		const bounceLoop = Animated.loop(
			Animated.sequence([
				Animated.timing(bounce, { toValue: 1, duration: 520, easing: Easing.out(Easing.quad), useNativeDriver: true }),
				Animated.timing(bounce, { toValue: 0, duration: 520, easing: Easing.in(Easing.quad), useNativeDriver: true }),
				Animated.delay(240),
			]),
		);
		waveLoop.start();
		bounceLoop.start();
		Animated.timing(intro, { toValue: 1, duration: 400, useNativeDriver: true }).start();
		return () => {
			waveLoop.stop();
			bounceLoop.stop();
		};
	}, [wave, bounce, intro]);

	const background = isDark ? '#0b1220' : '#eef3fb';
	const textColor = isDark ? '#cbd5e1' : '#334155';
	const pinTranslate = bounce.interpolate({ inputRange: [0, 1], outputRange: [0, -18] });
	const shadowScale = bounce.interpolate({ inputRange: [0, 1], outputRange: [1, 0.6] });
	const shadowOpacity = bounce.interpolate({ inputRange: [0, 1], outputRange: [0.35, 0.15] });

	return (
		<View style={[styles.container, { backgroundColor: background }]}>
			<Animated.View style={[styles.grid, { opacity: intro }]} pointerEvents="none">
				{cells.map((cell) => (
					<HexCellView key={cell.key} cell={cell} progress={wave} baseColor={GEONEXIA_BLUE} />
				))}
			</Animated.View>

			<Animated.View style={[styles.centerContent, { opacity: intro }]} pointerEvents="none">
				<View style={[styles.pinHalo, { backgroundColor: isDark ? 'rgba(37, 99, 235, 0.18)' : 'rgba(37, 99, 235, 0.1)' }]}>
					<Animated.View style={{ transform: [{ translateY: pinTranslate }] }}>
						<Ionicons name="location" size={56} color={GEONEXIA_BLUE} />
					</Animated.View>
					<Animated.View style={[styles.pinShadow, { opacity: shadowOpacity, transform: [{ scaleX: shadowScale }] }]} />
				</View>
				<View style={[styles.labelPill, { backgroundColor: isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)' }]}>
					<Text style={[styles.loadingText, { color: textColor }]}>{translate(GeonexiaTranslationKeys.map_preparing)}</Text>
					<LoadingDots color={GEONEXIA_BLUE} />
				</View>
			</Animated.View>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		overflow: 'hidden',
	},
	grid: {
		position: 'absolute',
		left: '50%',
		top: '50%',
		width: 0,
		height: 0,
	},
	cell: {
		position: 'absolute',
	},
	centerContent: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 22,
	},
	pinHalo: {
		width: 132,
		height: 132,
		borderRadius: 66,
		alignItems: 'center',
		justifyContent: 'center',
	},
	pinShadow: {
		width: 26,
		height: 8,
		borderRadius: 13,
		backgroundColor: '#0f172a',
		marginTop: 2,
	},
	labelPill: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		paddingHorizontal: 18,
		paddingVertical: 10,
		borderRadius: 999,
		shadowColor: '#0f172a',
		shadowOpacity: 0.12,
		shadowRadius: 12,
		shadowOffset: { width: 0, height: 4 },
		elevation: 4,
	},
	loadingText: {
		fontSize: 15,
		fontWeight: '600',
		letterSpacing: 0.3,
	},
});
