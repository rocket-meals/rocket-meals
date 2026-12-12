import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { parseMyMapCamera, parseMyMapCameraJson, resolveMyMapInitialView, type MyMapCamera, type MyMapInitialView } from './MyMapLastViewHelper';

const SAVE_DELAY_MS = 1000;

/** Last map camera per key. Native: small JSON file in the cache directory. Web: localStorage. */
export class MyMapLastViewStore {
	private static readonly memory = new Map<string, MyMapCamera>();

	private static path(key: string): string {
		return `${FileSystem.cacheDirectory ?? ''}mymap_last_view_${encodeURIComponent(key)}.json`;
	}

	static async load(key: string): Promise<MyMapCamera | null> {
		const cached = MyMapLastViewStore.memory.get(key);
		if (cached) return cached;
		try {
			const path = MyMapLastViewStore.path(key);
			const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(`mymap_last_view_${key}`) : (await FileSystem.getInfoAsync(path)).exists ? await FileSystem.readAsStringAsync(path) : null;
			const camera = parseMyMapCameraJson(raw);
			if (camera) MyMapLastViewStore.memory.set(key, camera);
			return camera;
		} catch {
			return null;
		}
	}

	static async save(key: string, camera: MyMapCamera): Promise<void> {
		MyMapLastViewStore.memory.set(key, camera);
		try {
			if (Platform.OS === 'web') globalThis.localStorage?.setItem(`mymap_last_view_${key}`, JSON.stringify(camera));
			else await FileSystem.writeAsStringAsync(MyMapLastViewStore.path(key), JSON.stringify(camera));
		} catch {
			// e.g. storage full: the map just opens like before next time
		}
	}
}

/**
 * Remembers the map camera under `persistKey` and returns where the map opens.
 * Without a key it does nothing and is ready at once.
 */
export function useMyMapLastView(persistKey: string | undefined, explicit: MyMapInitialView) {
	const explicitRef = useRef(explicit);
	const [state, setState] = useState({ ready: !persistKey, initialView: explicit });
	const pending = useRef<{ camera?: MyMapCamera; timer?: ReturnType<typeof setTimeout> }>({});

	useEffect(() => {
		if (!persistKey) return;
		const status = { active: true };
		void MyMapLastViewStore.load(persistKey).then((camera) => {
			if (status.active) setState({ ready: true, initialView: resolveMyMapInitialView(explicitRef.current, camera) });
		});
		return () => {
			status.active = false;
		};
	}, [persistKey]);

	const flush = useCallback(() => {
		const p = pending.current;
		clearTimeout(p.timer);
		p.timer = undefined;
		if (persistKey && p.camera) void MyMapLastViewStore.save(persistKey, p.camera);
	}, [persistKey]);

	useEffect(() => flush, [flush]);

	const handleMapMessage = useCallback(
		(data: { tag?: unknown }) => {
			if (!persistKey || data.tag !== 'MapCameraChanged') return;
			const camera = parseMyMapCamera(data);
			if (!camera) return;
			pending.current.camera = camera;
			pending.current.timer ??= setTimeout(flush, SAVE_DELAY_MS);
		},
		[persistKey, flush],
	);

	return { ...state, handleMapMessage };
}
