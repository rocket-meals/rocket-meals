import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, Platform, StyleSheet, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import {
	getMyMapLastViewStorageName,
	getPlaceholderSnapshot,
	MY_MAP_CAMERA_CHANGED_TAG,
	MY_MAP_SNAPSHOT_REQUEST,
	MY_MAP_SNAPSHOT_TAG,
	parseMyMapCamera,
	parseMyMapLastView,
	parseMyMapSnapshot,
	resolveMyMapInitialView,
	shouldStoreSnapshot,
	type MyMapCamera,
	type MyMapInitialView,
	type MyMapLastView,
	type MyMapSnapshot,
} from './MyMapLastViewHelper';

/** Wait this long after a camera change before writing it (the map reports every move end). */
const CAMERA_SAVE_DELAY_MS = 1000;
/** Ask the map for a new picture at most this often while it moves. */
const SNAPSHOT_REQUEST_DELAY_MS = 3000;
/** Fade of the placeholder picture once the real map is there. */
const PLACEHOLDER_FADE_MS = 400;

/**
 * Reads and writes the last map view. Native: one small JSON file in the cache directory
 * (not part of any backup). Web: localStorage. An in-memory copy makes the second map
 * of the same session open without any I/O.
 */
export class MyMapLastViewStore {
	private static readonly memory = new Map<string, MyMapLastView>();

	private static getDirectory(): string {
		return (FileSystem.cacheDirectory ?? '') + 'mymap_last_view/';
	}

	private static getFilePath(persistKey: string): string {
		return MyMapLastViewStore.getDirectory() + getMyMapLastViewStorageName(persistKey) + '.json';
	}

	private static async readRaw(persistKey: string): Promise<string | null> {
		if (Platform.OS === 'web') {
			return globalThis.localStorage?.getItem(getMyMapLastViewStorageName(persistKey)) ?? null;
		}
		const path = MyMapLastViewStore.getFilePath(persistKey);
		const info = await FileSystem.getInfoAsync(path);
		return info.exists ? FileSystem.readAsStringAsync(path) : null;
	}

	private static async writeRaw(persistKey: string, raw: string): Promise<void> {
		if (Platform.OS === 'web') {
			globalThis.localStorage?.setItem(getMyMapLastViewStorageName(persistKey), raw);
			return;
		}
		await FileSystem.makeDirectoryAsync(MyMapLastViewStore.getDirectory(), { intermediates: true });
		await FileSystem.writeAsStringAsync(MyMapLastViewStore.getFilePath(persistKey), raw);
	}

	static async load(persistKey: string): Promise<MyMapLastView | null> {
		const cached = MyMapLastViewStore.memory.get(persistKey);
		if (cached) return cached;
		try {
			const view = parseMyMapLastView(await MyMapLastViewStore.readRaw(persistKey));
			if (view) MyMapLastViewStore.memory.set(persistKey, view);
			return view;
		} catch (error) {
			console.warn('[MyMap] reading last view failed', error);
			return null;
		}
	}

	static async save(persistKey: string, view: MyMapLastView): Promise<void> {
		MyMapLastViewStore.memory.set(persistKey, view);
		try {
			await MyMapLastViewStore.writeRaw(persistKey, JSON.stringify(view));
		} catch (error) {
			// e.g. localStorage full: the map simply opens like before next time.
			console.warn('[MyMap] saving last view failed', error);
		}
	}
}

export interface MyMapLastViewState {
	/** False until the stored view was read. Build the map only after that. */
	ready: boolean;
	/** Where the map opens (explicit props, otherwise the stored camera). Fixed once ready. */
	initialView: MyMapInitialView;
	/** Picture to show while the map loads, if one fits the opening position. */
	placeholder: MyMapSnapshot | null;
	/** Pass every message from the map through here. */
	handleMapMessage: (data: unknown) => void;
}

/**
 * Remembers the camera and a small picture of the map under `persistKey`, and returns where
 * the map should open next time. Without a `persistKey` it does nothing and is ready at once.
 */
export function useMyMapLastView(params: {
	persistKey?: string;
	explicitInitialView: MyMapInitialView;
	sendToMap: (data: object) => void;
}): MyMapLastViewState {
	const { persistKey, explicitInitialView, sendToMap } = params;
	// The opening position is decided once, with the props of the first render.
	const explicitRef = useRef(explicitInitialView);
	const [state, setState] = useState<{ ready: boolean; initialView: MyMapInitialView; placeholder: MyMapSnapshot | null }>(() => ({
		ready: !persistKey,
		initialView: explicitInitialView,
		placeholder: null,
	}));

	const latestCameraRef = useRef<MyMapCamera | null>(null);
	const snapshotRef = useRef<MyMapSnapshot | null>(null);
	const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const sendToMapRef = useRef(sendToMap);
	sendToMapRef.current = sendToMap;
	// The latest explicit position decides which pictures are worth keeping (a screen whose
	// fixed start position arrives a moment later, e.g. once buildings are loaded, still works).
	const latestExplicitRef = useRef(explicitInitialView);
	latestExplicitRef.current = explicitInitialView;

	useEffect(() => {
		if (!persistKey) return;
		const status = { active: true };
		void MyMapLastViewStore.load(persistKey).then((lastView) => {
			if (!status.active) return;
			snapshotRef.current = lastView?.snapshot ?? null;
			latestCameraRef.current = lastView?.camera ?? null;
			const initialView = resolveMyMapInitialView(explicitRef.current, lastView);
			setState({ ready: true, initialView, placeholder: getPlaceholderSnapshot(lastView, initialView) });
		});
		return () => {
			status.active = false;
		};
	}, [persistKey]);

	const saveNow = useCallback(() => {
		saveTimerRef.current = null;
		const camera = latestCameraRef.current;
		if (!persistKey || !camera) return;
		const snapshot = snapshotRef.current;
		void MyMapLastViewStore.save(persistKey, { camera, ...(snapshot ? { snapshot } : {}), savedAt: Date.now() });
	}, [persistKey]);

	const scheduleSave = useCallback(() => {
		if (saveTimerRef.current) return;
		saveTimerRef.current = setTimeout(saveNow, CAMERA_SAVE_DELAY_MS);
	}, [saveNow]);

	const scheduleSnapshot = useCallback(() => {
		if (snapshotTimerRef.current) return;
		snapshotTimerRef.current = setTimeout(() => {
			snapshotTimerRef.current = null;
			sendToMapRef.current({ requestSnapshot: MY_MAP_SNAPSHOT_REQUEST });
		}, SNAPSHOT_REQUEST_DELAY_MS);
	}, []);

	// Flush a pending camera write when the map goes away, drop the snapshot request.
	useEffect(() => {
		return () => {
			if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current);
			if (saveTimerRef.current) {
				clearTimeout(saveTimerRef.current);
				saveNow();
			}
		};
	}, [saveNow]);

	const handleMapMessage = useCallback(
		(data: unknown) => {
			if (!persistKey || typeof data !== 'object' || data === null) return;
			const tag = (data as { tag?: unknown }).tag;
			if (tag === MY_MAP_CAMERA_CHANGED_TAG) {
				const camera = parseMyMapCamera(data);
				if (!camera) return;
				latestCameraRef.current = camera;
				scheduleSave();
				scheduleSnapshot();
				return;
			}
			if (tag === MY_MAP_SNAPSHOT_TAG) {
				const snapshot = parseMyMapSnapshot(data);
				const fixedView = latestExplicitRef.current.center ? latestExplicitRef.current : null;
				if (!snapshot || !shouldStoreSnapshot(snapshot, fixedView)) return;
				snapshotRef.current = snapshot;
				if (!latestCameraRef.current) latestCameraRef.current = snapshot.camera;
				scheduleSave();
			}
		},
		[persistKey, scheduleSave, scheduleSnapshot],
	);

	return { ...state, handleMapMessage };
}

/**
 * The stored picture of the map, shown over the (still loading) map. Fades out once `hidden`
 * turns true. A small spinner shows that the live map is still on its way.
 */
export function MyMapLastViewPlaceholder({ snapshot, hidden }: Readonly<{ snapshot: MyMapSnapshot; hidden: boolean }>) {
	const opacity = useRef(new Animated.Value(1)).current;
	const [gone, setGone] = useState(false);

	useEffect(() => {
		if (!hidden) return;
		Animated.timing(opacity, { toValue: 0, duration: PLACEHOLDER_FADE_MS, useNativeDriver: Platform.OS !== 'web' }).start(() => setGone(true));
	}, [hidden, opacity]);

	if (gone) return null;

	return (
		<Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none" testID="mymap-last-view-placeholder">
			<Image source={{ uri: snapshot.dataUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
			<View style={styles.spinnerRow}>
				<View style={styles.spinnerPill}>
					<ActivityIndicator size="small" color="#ffffff" />
				</View>
			</View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	spinnerRow: {
		position: 'absolute',
		top: 12,
		left: 0,
		right: 0,
		alignItems: 'center',
	},
	spinnerPill: {
		backgroundColor: 'rgba(0, 0, 0, 0.45)',
		borderRadius: 16,
		paddingHorizontal: 10,
		paddingVertical: 6,
	},
});
