import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Image, Platform, StyleSheet, View } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { isSnapshotNearView, parseMyMapCamera, parseMyMapLastView, parseMyMapSnapshot, resolveMyMapInitialView, type MyMapCamera, type MyMapInitialView, type MyMapLastView, type MyMapSnapshot } from './MyMapLastViewHelper';

const CAMERA_SAVE_DELAY_MS = 1000;
/** A picture is only taken once the map stood still this long, so never while following the user. */
const SNAPSHOT_STILL_MS = 4000;
const SNAPSHOT_MIN_INTERVAL_MS = 30_000;

/** Native: JSON file in the cache directory (not backed up). Web: localStorage. */
export class MyMapLastViewStore {
	private static readonly memory = new Map<string, MyMapLastView>();

	private static path(key: string): string {
		return `${FileSystem.cacheDirectory ?? ''}mymap_last_view_${encodeURIComponent(key)}.json`;
	}

	static async load(key: string): Promise<MyMapLastView | null> {
		const cached = MyMapLastViewStore.memory.get(key);
		if (cached) return cached;
		try {
			const path = MyMapLastViewStore.path(key);
			const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(`mymap_last_view_${key}`) : (await FileSystem.getInfoAsync(path)).exists ? await FileSystem.readAsStringAsync(path) : null;
			const view = parseMyMapLastView(raw);
			if (view) MyMapLastViewStore.memory.set(key, view);
			return view;
		} catch {
			return null;
		}
	}

	static async save(key: string, view: MyMapLastView): Promise<void> {
		MyMapLastViewStore.memory.set(key, view);
		try {
			if (Platform.OS === 'web') globalThis.localStorage?.setItem(`mymap_last_view_${key}`, JSON.stringify(view));
			else await FileSystem.writeAsStringAsync(MyMapLastViewStore.path(key), JSON.stringify(view));
		} catch {
			// e.g. storage full: the map just opens like before next time
		}
	}
}

/**
 * Remembers camera and a small picture of the map under `persistKey`. Returns where the map opens
 * and the picture to show until it has loaded. Without a key it does nothing and is ready at once.
 */
export function useMyMapLastView(persistKey: string | undefined, explicit: MyMapInitialView, sendToMap: (data: object) => void) {
	const explicitRef = useRef(explicit);
	const latestExplicitRef = useRef(explicit);
	latestExplicitRef.current = explicit;
	const [state, setState] = useState({ ready: !persistKey, initialView: explicit, placeholder: null as MyMapSnapshot | null });
	const viewRef = useRef<{ camera?: MyMapCamera; snapshot?: MyMapSnapshot }>({});
	const timers = useRef<{ save?: ReturnType<typeof setTimeout>; snapshot?: ReturnType<typeof setTimeout>; lastSnapshotAt: number }>({ lastSnapshotAt: 0 });

	useEffect(() => {
		if (!persistKey) return;
		const status = { active: true };
		void MyMapLastViewStore.load(persistKey).then((lastView) => {
			if (!status.active) return;
			viewRef.current = { ...lastView };
			const initialView = resolveMyMapInitialView(explicitRef.current, lastView);
			const snapshot = lastView?.snapshot;
			setState({ ready: true, initialView, placeholder: snapshot && isSnapshotNearView(snapshot, initialView) ? snapshot : null });
		});
		return () => {
			status.active = false;
		};
	}, [persistKey]);

	const save = useCallback(() => {
		const { camera, snapshot } = viewRef.current;
		if (persistKey && camera) void MyMapLastViewStore.save(persistKey, snapshot ? { camera, snapshot } : { camera });
	}, [persistKey]);

	useEffect(() => {
		const t = timers.current;
		return () => {
			clearTimeout(t.snapshot);
			if (t.save) save();
			clearTimeout(t.save);
		};
	}, [save]);

	const handleMapMessage = useCallback(
		(data: { tag?: unknown }) => {
			if (!persistKey) return;
			const t = timers.current;
			if (data.tag === 'MapCameraChanged') {
				const camera = parseMyMapCamera(data);
				if (!camera) return;
				viewRef.current.camera = camera;
				t.save ??= setTimeout(() => {
					t.save = undefined;
					save();
				}, CAMERA_SAVE_DELAY_MS);
				clearTimeout(t.snapshot);
				t.snapshot = setTimeout(() => {
					if (Date.now() - t.lastSnapshotAt < SNAPSHOT_MIN_INTERVAL_MS) return;
					t.lastSnapshotAt = Date.now();
					sendToMap({ requestSnapshot: true });
				}, SNAPSHOT_STILL_MS);
			} else if (data.tag === 'MapSnapshot') {
				const snapshot = parseMyMapSnapshot(data);
				// A screen with a fixed start (initialCenter) only keeps pictures of that start.
				const fixed = latestExplicitRef.current;
				if (!snapshot || (fixed.center && !isSnapshotNearView(snapshot, { center: fixed.center }))) return;
				viewRef.current.snapshot = snapshot;
				save();
			}
		},
		[persistKey, save, sendToMap],
	);

	return { ...state, handleMapMessage };
}

/** The stored picture over the loading map, fades out once `hidden` turns true. */
export function MyMapLastViewPlaceholder({ snapshot, hidden }: Readonly<{ snapshot: MyMapSnapshot; hidden: boolean }>) {
	const opacity = useRef(new Animated.Value(1)).current;
	const [gone, setGone] = useState(false);
	useEffect(() => {
		if (hidden) Animated.timing(opacity, { toValue: 0, duration: 400, useNativeDriver: Platform.OS !== 'web' }).start(() => setGone(true));
	}, [hidden, opacity]);
	if (gone) return null;
	return (
		<Animated.View style={[StyleSheet.absoluteFill, { opacity }]} pointerEvents="none" testID="mymap-last-view-placeholder">
			<Image source={{ uri: snapshot.dataUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
			<View style={styles.spinner}>
				<ActivityIndicator size="small" color="#ffffff" />
			</View>
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	spinner: { position: 'absolute', top: 12, alignSelf: 'center', backgroundColor: 'rgba(0, 0, 0, 0.45)', borderRadius: 16, paddingHorizontal: 10, paddingVertical: 6 },
});
