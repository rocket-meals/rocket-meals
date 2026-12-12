import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { StyleSheet, View } from 'react-native';
import { MyMap, MyMapHandle, MapStyleKey, getStorageItem, setStorageItem } from 'repo-depkit-common-ui';
import { useSelector } from 'react-redux';

import { HEX_TILE_SCRIPT } from '../../assets/hexTileScript';
import { buildRouteDisplayData, computeHexBounds } from '../../helpers/RouteDisplayHelper';
import type { RootState } from '../../store/store';

/**
 * RouteMapSnapshotRenderer – renders the real map (same style, borders and
 * walk path as the detail screen) for activity and route cards and turns it
 * into a cached picture.
 *
 * Cards ask for a picture with `useRouteMapSnapshot`. A list screen mounts one
 * hidden renderer behind its content: it works through the queue one card at a
 * time with a single map, so a long list never creates many map views. The
 * pictures are cached on the device, so a card only renders once per route
 * shape, map style and line style.
 */

export type RouteMapSnapshotData = {
	/** Stable id of the route or activity. */
	id: string;
	hexTiles: ReadonlyArray<string>;
	walkedEdges?: string[];
	walkedEdgesRedLine?: string[];
};

type SnapshotRequest = RouteMapSnapshotData & { key: string; width: number; height: number };

const STORAGE_PREFIX = 'geonexia_card_map_v2_';
/** Upper bound for one render, then the card keeps its drawn preview. */
const SNAPSHOT_TIMEOUT_MS = 15000;
const PIXEL_RATIO = 2;
const FIT_PADDING = 16;
const SNAPSHOT_TAG = 'GeonexiaSnapshot';

/** Injected after the hex tile script: answers `geonexiaSnapshot` with a JPEG of the map once all tiles are drawn. */
const MAP_SNAPSHOT_SCRIPT = `
(function () {
	var ext = window._mapExtensions = window._mapExtensions || {};
	var previous = ext.onMessage;
	ext.onMessage = function (data) {
		if (data && data.geonexiaSnapshot) { takeSnapshot(data.geonexiaSnapshot); return; }
		if (previous) previous(data);
	};
	function takeSnapshot(req) {
		var state = { done: false };
		function capture() {
			if (state.done || !map) return;
			map.once('render', function () {
				if (state.done) return;
				state.done = true;
				try {
					var source = map.getCanvas();
					var out = document.createElement('canvas');
					out.width = req.width;
					out.height = req.height;
					out.getContext('2d').drawImage(source, 0, 0, out.width, out.height);
					sendToRN({ tag: '${SNAPSHOT_TAG}', id: req.id, dataUrl: out.toDataURL('image/jpeg', 0.82) });
				} catch (e) {
					sendToRN({ tag: '${SNAPSHOT_TAG}', id: req.id, error: String(e) });
				}
			});
			map.triggerRepaint();
		}
		if (!map) { sendToRN({ tag: '${SNAPSHOT_TAG}', id: req.id, error: 'map not ready' }); return; }
		map.once('idle', capture);
		map.triggerRepaint();
		setTimeout(capture, 9000);
	}
})();
`;

const SNAPSHOT_MAP_SCRIPT = HEX_TILE_SCRIPT + MAP_SNAPSHOT_SCRIPT;

/** Shared state of all cards and the renderer (no module level `let`). */
class SnapshotStore {
	/** Finished pictures by key, null when rendering failed. */
	static readonly images = new Map<string, string | null>();
	static readonly queue: SnapshotRequest[] = [];
	static readonly queued = new Set<string>();
	static readonly listeners = new Set<() => void>();
	static readonly version = { value: 0 };

	static notify(): void {
		SnapshotStore.version.value += 1;
		SnapshotStore.listeners.forEach(listener => listener());
	}

	static subscribe(listener: () => void): () => void {
		SnapshotStore.listeners.add(listener);
		return () => {
			SnapshotStore.listeners.delete(listener);
		};
	}

	static complete(key: string, dataUrl: string | null, persist = true): void {
		SnapshotStore.images.set(key, dataUrl);
		SnapshotStore.queued.delete(key);
		if (dataUrl && persist) void setStorageItem(STORAGE_PREFIX + key, dataUrl).catch(() => undefined);
		SnapshotStore.notify();
	}
}

function hashString(value: string): string {
	const hash = Array.from(value).reduce((h, char) => (Math.imul(h, 31) + char.charCodeAt(0)) | 0, 7);
	return (hash >>> 0).toString(36);
}

function buildKey(data: RouteMapSnapshotData, width: number, height: number, mapTheme: string, smooth: boolean): string {
	const shape = hashString(`${data.hexTiles.join(',')}|${(data.walkedEdgesRedLine ?? data.walkedEdges ?? []).length}`);
	return `${data.id}_${shape}_${mapTheme}_${smooth ? 's' : 'c'}_${width}x${height}`;
}

function enqueue(request: SnapshotRequest): void {
	if (SnapshotStore.images.has(request.key) || SnapshotStore.queued.has(request.key)) return;
	SnapshotStore.queued.add(request.key);
	void getStorageItem(STORAGE_PREFIX + request.key)
		.catch(() => null)
		.then(cached => {
			if (cached) {
				SnapshotStore.complete(request.key, cached, false);
				return;
			}
			SnapshotStore.queue.push(request);
			SnapshotStore.notify();
		});
}

/**
 * Returns the cached map picture of a route or activity (a data URL), null when
 * it could not be rendered, or undefined while it is still waiting.
 */
export function useRouteMapSnapshot(data: RouteMapSnapshotData | null, width: number, height: number): string | null | undefined {
	const mapTheme = useSelector((state: RootState) => state.displaySettings.mapTheme);
	const smooth = useSelector((state: RootState) => state.displaySettings.smoothMapLines);
	useSyncExternalStore(
		SnapshotStore.subscribe,
		() => SnapshotStore.version.value,
		() => SnapshotStore.version.value
	);
	const valid = !!data && data.hexTiles.length > 0 && width > 0 && height > 0;
	const key = valid && data ? buildKey(data, width, height, String(mapTheme), smooth !== false) : null;

	useEffect(() => {
		if (!key || !data) return;
		enqueue({ ...data, key, width, height });
	}, [key, data, width, height]);

	if (!key) return null;
	return SnapshotStore.images.has(key) ? (SnapshotStore.images.get(key) ?? null) : undefined;
}

/**
 * Hidden map that renders the queued card pictures. Mount it once per list
 * screen, as the first child of a container whose content is opaque: the map
 * sits behind that content, so it is never visible, yet the system still draws it.
 */
export default function RouteMapSnapshotRenderer() {
	const mapTheme = useSelector((state: RootState) => state.displaySettings.mapTheme);
	const smooth = useSelector((state: RootState) => state.displaySettings.smoothMapLines);
	const hexTileRecords = useSelector((state: RootState) => state.hexTiles.records);
	useSyncExternalStore(
		SnapshotStore.subscribe,
		() => SnapshotStore.version.value,
		() => SnapshotStore.version.value
	);
	const mapRef = useRef<MyMapHandle>(null);
	const [ready, setReady] = useState(false);
	const [current, setCurrent] = useState<SnapshotRequest | null>(null);
	const [size, setSize] = useState<{ width: number; height: number; center: { lat: number; lng: number } | undefined } | null>(null);

	// Pick the next request when idle.
	useEffect(() => {
		if (current) return;
		const next = SnapshotStore.queue.shift();
		if (!next) return;
		const bounds = computeHexBounds([...next.hexTiles]);
		const center = bounds ? { lat: (bounds.minLat + bounds.maxLat) / 2, lng: (bounds.minLng + bounds.maxLng) / 2 } : undefined;
		setSize(prev => prev ?? { width: next.width, height: next.height, center });
		setCurrent(next);
	});

	// Draw the current request on the map and ask for a picture.
	useEffect(() => {
		if (!ready || !current || !mapRef.current) return;
		const handle = mapRef.current;
		const { hexTileGeoJson, hexWalkPathGeoJson } = buildRouteDisplayData({ hexTiles: [...current.hexTiles], walkedEdges: current.walkedEdges, walkedEdgesRedLine: current.walkedEdgesRedLine }, hexTileRecords);
		handle.sendToMap({ hexSmoothLines: smooth !== false });
		handle.sendToMap({ hexRouteOutlineMode: true });
		handle.sendToMap({ hexTileGeoJson });
		handle.sendToMap({ hexWalkPathGeoJson });
		const bounds = computeHexBounds([...current.hexTiles]);
		if (bounds) {
			const latPad = Math.max((bounds.maxLat - bounds.minLat) * 0.05, 0.0004);
			const lngPad = Math.max((bounds.maxLng - bounds.minLng) * 0.05, 0.0004);
			handle.sendToMap({
				fitBounds: [
					[bounds.minLng - lngPad, bounds.minLat - latPad],
					[bounds.maxLng + lngPad, bounds.maxLat + latPad],
				],
				fitBoundsPadding: FIT_PADDING,
				pitch: 0,
				bearing: 0,
				animate: false,
			});
		}
		handle.sendToMap({ geonexiaSnapshot: { id: current.key, width: current.width * PIXEL_RATIO, height: current.height * PIXEL_RATIO } });
		const timer = setTimeout(() => {
			SnapshotStore.complete(current.key, null);
			setCurrent(null);
		}, SNAPSHOT_TIMEOUT_MS);
		return () => clearTimeout(timer);
	}, [ready, current, hexTileRecords, smooth]);

	const handleMessage = useCallback(
		(data: object) => {
			const message = data as { tag?: string; id?: string; dataUrl?: string };
			if (message.tag === 'MapComponentMounted') {
				setReady(true);
				return;
			}
			if (message.tag === SNAPSHOT_TAG && current && message.id === current.key) {
				SnapshotStore.complete(current.key, message.dataUrl ?? null);
				setCurrent(null);
			}
		},
		[current]
	);

	if (!size) return null;
	return (
		<View pointerEvents="none" style={[styles.host, { width: size.width, height: size.height }]}>
			<MyMap ref={mapRef} onMessage={handleMessage} injectScript={SNAPSHOT_MAP_SCRIPT} centerAtUserLocationIfNoInitialPosition={false} initialCenter={size.center} initialZoom={14} initialPitch={0} mapStyleKey={mapTheme as MapStyleKey} hideLegalInfo />
		</View>
	);
}

const styles = StyleSheet.create({
	host: {
		position: 'absolute',
		top: 0,
		left: 0,
		zIndex: -1,
		overflow: 'hidden',
	},
});
