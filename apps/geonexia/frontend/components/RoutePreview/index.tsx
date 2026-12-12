import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import { useSelector } from 'react-redux';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Circle, Defs, LinearGradient, Path, Pattern, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from 'repo-depkit-common-ui';

import { GEONEXIA_BLUE, GEONEXIA_GREEN } from '../StartupLoader';
import { cellToBoundary, cellToLatLng, isAvailable as isH3Available } from '../../helpers/H3Helper';
import { getLoadedPlacePhoto, layoutSatelliteTiles, loadPlacePhoto, type CardBackdropMode, type PlacePhoto, type TileRect } from '../../helpers/PlaceImageHelper';
import { getAppLanguage, useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';
import type { RootState } from '../../store/store';

/**
 * RoutePreview – a stylized "map" of a route or activity drawn with SVG.
 *
 * It needs no map tiles and no network: the visited hex tiles are drawn as soft
 * hexagons, enclosed (conquered) tiles get a green fill and the GPS track lies
 * on top as a smooth line with start and end marker.
 *
 * Backdrop (user setting "card backdrop"): a real, freely licensed photo of the
 * place (Wikipedia/Commons), otherwise a Sentinel-2 satellite image aligned
 * with the route, otherwise a light gradient with a faint hex grid. Photos and
 * satellite imagery always show their attribution in the corner.
 */

type LatLng = { lat: number; lng: number };

type RoutePreviewProps = {
	/** GPS points of the track. When fewer than two are given, the hex tile centres are used. */
	points?: ReadonlyArray<LatLng>;
	/** Visited H3 cells in walking order. */
	hexTiles?: ReadonlyArray<string>;
	/** Enclosed (conquered) H3 cells. */
	enclosedTiles?: ReadonlyArray<string>;
	height: number;
	/** Tint of the backdrop, e.g. the sport colour. Defaults to the brand blue. */
	accentColor?: string;
	/** Name of the route or place, used to find a matching photo. */
	placeName?: string;
	style?: StyleProp<ViewStyle>;
};

/** Upper bound for track points, keeps the SVG path small on long activities. */
const MAX_TRACK_POINTS = 300;
/** Upper bound for drawn hexagons per layer, keeps huge routes cheap. */
const MAX_HEXAGONS = 900;
const FIT_PADDING = 16;
const GRID_HEX_RADIUS = 11;
const TRACK_COLOR = GEONEXIA_BLUE;
const START_COLOR = GEONEXIA_GREEN;
const END_COLOR = '#ef4444';

type Projected = { x: number; y: number };

type WorldGeometry = {
	track: Projected[];
	visited: Projected[][];
	enclosed: Projected[][];
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
	lngScale: number;
};

function downsample<T>(items: ReadonlyArray<T>, max: number): T[] {
	if (items.length <= max) return [...items];
	const step = (items.length - 1) / (max - 1);
	return Array.from({ length: max }, (_, i) => items[Math.round(i * step)]);
}

/**
 * Hex centre tracks zigzag from cell to cell, a light moving average turns
 * them into a calm line. The first and last point stay where they are.
 */
function smoothTrack(points: LatLng[], radius: number): LatLng[] {
	if (points.length < 3) return points;
	return points.map((p, i) => {
		if (i === 0 || i === points.length - 1) return p;
		const window = points.slice(Math.max(0, i - radius), Math.min(points.length, i + radius + 1));
		return {
			lat: window.reduce((sum, q) => sum + q.lat, 0) / window.length,
			lng: window.reduce((sum, q) => sum + q.lng, 0) / window.length,
		};
	});
}

function safeCellCenter(cell: string): LatLng | null {
	try {
		const [lat, lng] = cellToLatLng(cell);
		return lat === 0 && lng === 0 ? null : { lat, lng };
	} catch {
		return null;
	}
}

function safeCellBoundary(cell: string): LatLng[] {
	try {
		// cellToBoundary returns [lat, lng] pairs (not GeoJSON order).
		return cellToBoundary(cell).map(([lat, lng]) => ({ lat, lng }));
	} catch {
		return [];
	}
}

/**
 * Projects lat/lng into a flat plane (equirectangular, scaled by cos(latitude)
 * so the shape keeps its real proportions). y grows downwards like the screen.
 */
function buildWorldGeometry(
	points: ReadonlyArray<LatLng> | undefined,
	hexTiles: ReadonlyArray<string> | undefined,
	enclosedTiles: ReadonlyArray<string> | undefined,
): WorldGeometry | null {
	const h3Ready = isH3Available();
	const validPoints = (points ?? []).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && !(p.lat === 0 && p.lng === 0));
	const visitedCells = h3Ready ? downsample([...new Set(hexTiles ?? [])], MAX_HEXAGONS) : [];
	const enclosedCells = h3Ready ? downsample([...new Set(enclosedTiles ?? [])], MAX_HEXAGONS) : [];
	const fallbackTrack = h3Ready && validPoints.length < 2 ? smoothTrack((hexTiles ?? []).map(safeCellCenter).filter((p): p is LatLng => p !== null), 2) : [];
	const trackLatLng = downsample(validPoints.length >= 2 ? validPoints : fallbackTrack, MAX_TRACK_POINTS);
	const visitedLatLng = visitedCells.map(safeCellBoundary).filter((poly) => poly.length >= 3);
	const enclosedLatLng = enclosedCells.map(safeCellBoundary).filter((poly) => poly.length >= 3);

	const all = [...trackLatLng, ...visitedLatLng.flat(), ...enclosedLatLng.flat()];
	if (all.length < 2) return null;

	const meanLat = all.reduce((sum, p) => sum + p.lat, 0) / all.length;
	const lngScale = Math.cos((meanLat * Math.PI) / 180);
	const project = (p: LatLng): Projected => ({ x: p.lng * lngScale, y: -p.lat });

	const track = trackLatLng.map(project);
	const visited = visitedLatLng.map((poly) => poly.map(project));
	const enclosed = enclosedLatLng.map((poly) => poly.map(project));
	const flat = [...track, ...visited.flat(), ...enclosed.flat()];
	const xs = flat.map((p) => p.x);
	const ys = flat.map((p) => p.y);
	const geometry = {
		track,
		visited,
		enclosed,
		minX: Math.min(...xs),
		maxX: Math.max(...xs),
		minY: Math.min(...ys),
		maxY: Math.max(...ys),
		lngScale,
	};
	const isDegenerate = geometry.maxX - geometry.minX < 1e-9 && geometry.maxY - geometry.minY < 1e-9;
	return isDegenerate ? null : geometry;
}

function toFixed(n: number): string {
	return n.toFixed(1);
}

function polygonsToPath(polygons: Projected[][]): string {
	return polygons
		.map((poly) => `M${poly.map((p) => `${toFixed(p.x)},${toFixed(p.y)}`).join('L')}Z`)
		.join('');
}

/** Smooth line through the points: quadratic curves through the segment midpoints. */
function trackToPath(track: Projected[]): string {
	if (track.length < 2) return '';
	const first = track[0];
	const last = track[track.length - 1];
	const curves = track.slice(1, -1).map((p, i) => {
		const next = track[i + 2];
		return `Q${toFixed(p.x)},${toFixed(p.y)} ${toFixed((p.x + next.x) / 2)},${toFixed((p.y + next.y) / 2)}`;
	});
	return `M${toFixed(first.x)},${toFixed(first.y)}${curves.join('')}L${toFixed(last.x)},${toFixed(last.y)}`;
}

function hexGridPatternPath(r: number): { path: string; width: number; height: number } {
	// Flat topped hexagons tiled in a pattern cell of 3r x sqrt(3)r.
	const h = Math.sqrt(3) * r;
	const pts = (cx: number, cy: number) =>
		Array.from({ length: 6 }, (_, i) => {
			const a = (Math.PI / 3) * i;
			return `${toFixed(cx + r * Math.cos(a))},${toFixed(cy + r * Math.sin(a))}`;
		});
	const hex = (cx: number, cy: number) => `M${pts(cx, cy).join('L')}Z`;
	return { path: hex(r, h / 2) + hex(2.5 * r, 0) + hex(2.5 * r, h), width: 3 * r, height: h };
}

const GRID = hexGridPatternPath(GRID_HEX_RADIUS);


function hexToRgba(hex: string, alpha: number): string {
	const clean = hex.startsWith('#') ? hex.slice(1) : hex;
	const value = Number.parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
	if (Number.isNaN(value)) return `rgba(37,99,235,${alpha})`;
	return `rgba(${(value >> 16) & 255},${(value >> 8) & 255},${value & 255},${alpha})`;
}

type ScreenGeometry = {
	visitedPath: string;
	enclosedPath: string;
	trackPath: string;
	start: Projected | null;
	end: Projected | null;
	strokeScale: number;
	scale: number;
	offsetX: number;
	offsetY: number;
};

function fitToBox(world: WorldGeometry, width: number, height: number): ScreenGeometry {
	const spanX = Math.max(world.maxX - world.minX, 1e-9);
	const spanY = Math.max(world.maxY - world.minY, 1e-9);
	const scale = Math.min((width - 2 * FIT_PADDING) / spanX, (height - 2 * FIT_PADDING) / spanY);
	const offsetX = (width - spanX * scale) / 2;
	const offsetY = (height - spanY * scale) / 2;
	const toScreen = (p: Projected): Projected => ({ x: offsetX + (p.x - world.minX) * scale, y: offsetY + (p.y - world.minY) * scale });
	const track = world.track.map(toScreen);
	const visited = world.visited.map((poly) => poly.map(toScreen));
	// Tiny hexagons (very long routes) would turn into noise, thin the strokes then.
	const sampleHex = visited[0];
	const hexSize = sampleHex ? Math.hypot(sampleHex[0].x - sampleHex[3].x, sampleHex[0].y - sampleHex[3].y) : 20;
	return {
		visitedPath: polygonsToPath(visited),
		enclosedPath: polygonsToPath(world.enclosed.map((poly) => poly.map(toScreen))),
		trackPath: trackToPath(track),
		start: track[0] ?? null,
		end: track.length > 1 ? track[track.length - 1] : null,
		strokeScale: Math.min(1, Math.max(0.55, hexSize / 14)),
		scale,
		offsetX,
		offsetY,
	};
}

/**
 * Stylized route map: backdrop gradient, faint hex grid, visited and enclosed
 * hex tiles and the GPS track with start and end marker.
 */
/** Satellite tiles laid out in the same projection as the route. */
function computeSatelliteTiles(world: WorldGeometry, screen: ScreenGeometry, width: number, height: number): TileRect[] {
	const { scale, offsetX, offsetY } = screen;
	return layoutSatelliteTiles({
		width,
		height,
		pixelsPerDegreeLng: scale * world.lngScale,
		toScreen: (lat, lng) => ({ x: offsetX + (lng * world.lngScale - world.minX) * scale, y: offsetY + (-lat - world.minY) * scale }),
		fromScreen: (x, y) => ({ lng: ((x - offsetX) / scale + world.minX) / world.lngScale, lat: -((y - offsetY) / scale + world.minY) }),
	});
}

/** Loads the place photo for the route centre when the photo backdrop is selected. */
function usePlacePhoto(world: WorldGeometry | null, placeName: string | undefined, enabled: boolean): PlacePhoto | null | undefined {
	const language = getAppLanguage();
	const center = useMemo(
		() => (world ? { lat: -(world.minY + world.maxY) / 2, lng: (world.minX + world.maxX) / 2 / world.lngScale } : null),
		[world],
	);
	const [photo, setPhoto] = useState<PlacePhoto | null | undefined>(() =>
		enabled && center ? getLoadedPlacePhoto(center.lat, center.lng, placeName, language) : undefined,
	);
	useEffect(() => {
		if (!enabled || !center) {
			setPhoto(undefined);
			return undefined;
		}
		const state = { active: true };
		void loadPlacePhoto(center.lat, center.lng, placeName, language).then((result) => {
			if (state.active) setPhoto(result);
		});
		return () => {
			state.active = false;
		};
	}, [enabled, center, placeName, language]);
	return enabled ? photo : undefined;
}

/** Attribution shown on top of a photo or satellite backdrop. */
function getCreditText(photo: PlacePhoto | null | undefined, showSatellite: boolean, translate: ReturnType<typeof useTranslation>['translate']): string | null {
	if (photo) return translate(GeonexiaTranslationKeys.cards_photo_credit, { author: photo.author, license: photo.license });
	if (showSatellite) return translate(GeonexiaTranslationKeys.cards_satellite_credit);
	return null;
}

/** Image that fades in once loaded. */
function FadeInImage({ uri, style, onError }: Readonly<{ uri: string; style: StyleProp<ViewStyle>; onError?: () => void }>) {
	const opacity = useRef(new Animated.Value(0)).current;
	return (
		<Animated.View style={[style, { opacity }]} pointerEvents="none">
			<Image
				source={{ uri }}
				style={StyleSheet.absoluteFill}
				resizeMode="cover"
				onLoad={() => Animated.timing(opacity, { toValue: 1, duration: 280, useNativeDriver: true }).start()}
				onError={onError}
			/>
		</Animated.View>
	);
}

export default function RoutePreview({ points, hexTiles, enclosedTiles, height, accentColor = GEONEXIA_BLUE, placeName, style }: Readonly<RoutePreviewProps>) {
	const { isDark } = useTheme();
	const { translate } = useTranslation();
	const backdropMode: CardBackdropMode | undefined = useSelector((state: RootState) => state.displaySettings.cardBackdropMode);
	const [imageryFailed, setImageryFailed] = useState(false);
	const handleImageryError = useCallback(() => setImageryFailed(true), []);
	const [width, setWidth] = useState(0);
	const ids = React.useId().split(':').join('');
	const onLayout = useCallback((e: LayoutChangeEvent) => {
		const next = Math.round(e.nativeEvent.layout.width);
		setWidth((prev) => (prev === next ? prev : next));
	}, []);

	const world = useMemo(() => buildWorldGeometry(points, hexTiles, enclosedTiles), [points, hexTiles, enclosedTiles]);
	const screen = useMemo(() => (world && width > 0 ? fitToBox(world, width, height) : null), [world, width, height]);

	const mode: CardBackdropMode = backdropMode ?? 'photo';
	const photo = usePlacePhoto(world, placeName, mode === 'photo' && !imageryFailed);
	const showPhoto = !!photo && !imageryFailed;
	// The satellite image is the fallback for the photo mode once we know there is no photo.
	const wantsSatellite = !imageryFailed && (mode === 'satellite' || (mode === 'photo' && photo === null));
	const satelliteTiles = useMemo(
		() => (wantsSatellite && world && screen ? computeSatelliteTiles(world, screen, width, height) : []),
		[wantsSatellite, world, screen, width, height],
	);
	const showSatellite = satelliteTiles.length > 0;
	const hasImagery = showPhoto || showSatellite;
	const credit = getCreditText(showPhoto ? photo : null, showSatellite, translate);

	const palette = isDark
		? { base: '#141c2b', baseEnd: '#13231c', grid: 'rgba(255,255,255,0.05)', visitedFill: 'rgba(96,165,250,0.20)', visitedStroke: 'rgba(147,197,253,0.45)', casing: 'rgba(10,14,22,0.85)', glow: 0.22 }
		: { base: '#eef3fb', baseEnd: '#eaf5ec', grid: 'rgba(37,99,235,0.07)', visitedFill: 'rgba(37,99,235,0.12)', visitedStroke: 'rgba(37,99,235,0.35)', casing: '#ffffff', glow: 0.16 };
	const imageryPalette = { visitedFill: 'rgba(255,255,255,0.14)', visitedStroke: 'rgba(255,255,255,0.6)', casing: '#ffffff' };
	const layer = hasImagery ? { ...palette, ...imageryPalette } : palette;
	const stroke = screen?.strokeScale ?? 1;

	return (
		<View style={[styles.container, { height, backgroundColor: palette.base }, style]} onLayout={onLayout}>
			{showSatellite
				? satelliteTiles.map((tile) => (
						<FadeInImage
							key={tile.key}
							uri={tile.url}
							onError={handleImageryError}
							style={[styles.tile, { left: tile.left, top: tile.top, width: tile.width, height: tile.height }]}
						/>
					))
				: null}
			{showPhoto && photo ? <FadeInImage uri={photo.url} onError={handleImageryError} style={StyleSheet.absoluteFill} /> : null}
			{width > 0 ? (
				<Svg width={width} height={height} style={StyleSheet.absoluteFill}>
					<Defs>
						<LinearGradient id={`bg${ids}`} x1="0" y1="0" x2="1" y2="1">
							<Stop offset="0" stopColor={palette.base} />
							<Stop offset="1" stopColor={palette.baseEnd} />
						</LinearGradient>
						<RadialGradient id={`glow${ids}`} cx="0.8" cy="0.15" r="0.7">
							<Stop offset="0" stopColor={accentColor} stopOpacity={palette.glow} />
							<Stop offset="1" stopColor={accentColor} stopOpacity={0} />
						</RadialGradient>
						<RadialGradient id={`park${ids}`} cx="0.12" cy="0.95" r="0.55">
							<Stop offset="0" stopColor={GEONEXIA_GREEN} stopOpacity={palette.glow} />
							<Stop offset="1" stopColor={GEONEXIA_GREEN} stopOpacity={0} />
						</RadialGradient>
						<LinearGradient id={`scrim${ids}`} x1="0" y1="0" x2="0" y2="1">
							<Stop offset="0" stopColor="#000000" stopOpacity={showPhoto ? 0.28 : 0.1} />
							<Stop offset="1" stopColor="#000000" stopOpacity={showPhoto ? 0.5 : 0.3} />
						</LinearGradient>
						<Pattern id={`grid${ids}`} patternUnits="userSpaceOnUse" width={GRID.width} height={GRID.height}>
							<Path d={GRID.path} fill="none" stroke={palette.grid} strokeWidth={1} />
						</Pattern>
					</Defs>
					{hasImagery ? (
						<Rect x={0} y={0} width={width} height={height} fill={`url(#scrim${ids})`} />
					) : (
						<>
							<Rect x={0} y={0} width={width} height={height} fill={`url(#bg${ids})`} />
							<Rect x={0} y={0} width={width} height={height} fill={`url(#park${ids})`} />
							<Rect x={0} y={0} width={width} height={height} fill={`url(#glow${ids})`} />
							<Rect x={0} y={0} width={width} height={height} fill={`url(#grid${ids})`} />
						</>
					)}
					{screen ? (
						<>
							{screen.visitedPath ? (
								<Path d={screen.visitedPath} fill={layer.visitedFill} stroke={layer.visitedStroke} strokeWidth={0.8 * stroke} strokeLinejoin="round" />
							) : null}
							{screen.enclosedPath ? (
								<Path d={screen.enclosedPath} fill={hexToRgba(GEONEXIA_GREEN, isDark ? 0.32 : 0.26)} stroke={hexToRgba(GEONEXIA_GREEN, 0.55)} strokeWidth={0.8 * stroke} strokeLinejoin="round" />
							) : null}
							{screen.trackPath ? (
								<>
									<Path d={screen.trackPath} fill="none" stroke={layer.casing} strokeWidth={6.5 * stroke} strokeLinecap="round" strokeLinejoin="round" />
									<Path d={screen.trackPath} fill="none" stroke={isDark ? '#3b82f6' : TRACK_COLOR} strokeWidth={3.2 * stroke} strokeLinecap="round" strokeLinejoin="round" />
								</>
							) : null}
							{screen.end ? <Circle cx={screen.end.x} cy={screen.end.y} r={5.5} fill={END_COLOR} stroke={layer.casing} strokeWidth={2.5} /> : null}
							{screen.start ? <Circle cx={screen.start.x} cy={screen.start.y} r={5.5} fill={START_COLOR} stroke={layer.casing} strokeWidth={2.5} /> : null}
						</>
					) : null}
				</Svg>
			) : null}
			{credit ? (
				<View style={styles.credit} pointerEvents="none">
					<Text style={styles.creditText} numberOfLines={1}>
						{credit}
					</Text>
				</View>
			) : null}
			{world ? null : (
				<View style={styles.placeholder} pointerEvents="none">
					<MaterialCommunityIcons name="hexagon-multiple-outline" size={40} color={hexToRgba(accentColor, isDark ? 0.5 : 0.35)} />
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		width: '100%',
		overflow: 'hidden',
	},
	tile: {
		position: 'absolute',
	},
	credit: {
		position: 'absolute',
		right: 6,
		bottom: 6,
		maxWidth: '78%',
		paddingHorizontal: 6,
		paddingVertical: 2,
		borderRadius: 6,
		backgroundColor: 'rgba(15,23,42,0.55)',
	},
	creditText: {
		color: 'rgba(255,255,255,0.92)',
		fontSize: 9,
		fontWeight: '500',
	},
	placeholder: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
