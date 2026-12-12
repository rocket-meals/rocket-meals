import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';
import { LIBERTY_STYLE_URL, MAP_STYLE_DEFINITIONS } from './MyMapHelper';
import type { MyMapHandle, MyMapProps } from './MyMapHelper';
import { MyMapLastViewPlaceholder, useMyMapLastView } from './MyMapLastView';

const DEFAULT_ZOOM = 16;

const MyMap = forwardRef<MyMapHandle, MyMapProps>(
	({ initialCenter, initialZoom, initialPitch, loadingText, loadingOverlay, onMessage, centerAtUserLocationIfNoInitialPosition = true, injectScript, colorMap, mapStyleKey, hideLegalInfo, persistLastViewKey }, ref) => {
		const iframeRef = useRef<HTMLIFrameElement>(null);
		const htmlBase = require('../../../assets/maplibre/index.html') as string;

		// Refs used to coordinate auto-centering on user location (only when no initialCenter is given).
		const locationForInitRef = useRef<{ lat: number; lng: number } | null>(null);
		const mapReadyRef = useRef(false);
		const initCenterSentRef = useRef(false);
		// Keep the latest colorMap and mapStyleKey values accessible inside the message handler.
		const colorMapRef = useRef(colorMap);
		const mapStyleKeyRef = useRef(mapStyleKey);

		// Overlay state: visible until MapComponentMounted fires.
		const [overlayVisible, setOverlayVisible] = useState(true);

		const sendToMap = useCallback((data: object) => {
			if (iframeRef.current?.contentWindow) {
				iframeRef.current.contentWindow.postMessage(data, window.location.origin);
			}
		}, []);

		// Last camera + picture from the previous start (only with persistLastViewKey).
		const {
			ready: lastViewReady,
			initialView,
			placeholder,
			handleMapMessage: handleLastViewMessage,
		} = useMyMapLastView({
			persistKey: persistLastViewKey,
			explicitInitialView: { center: initialCenter, zoom: initialZoom, pitch: initialPitch },
			sendToMap,
		});
		const [mapMounted, setMapMounted] = useState(false);

		const iframeSrc = useMemo(
			// Computed only once (when the stored last view was read): the iframe src is set with the
			// initial map position. Subsequent position/marker updates are sent via sendToMap()
			// messages so the iframe doesn't reload.
			() => {
				if (!lastViewReady) return null;
				const initialStyleKey = mapStyleKeyRef.current;
				const initialStyleUrl = initialStyleKey ? MAP_STYLE_DEFINITIONS[initialStyleKey]?.styleUrl : undefined;

				// Build query params systematically to avoid fragile string concatenation.
				const queryParts: string[] = [];
				if (initialView.center) {
					// Without a stored view the zoom stays at DEFAULT_ZOOM like before.
					const zoom = persistLastViewKey ? (initialView.zoom ?? DEFAULT_ZOOM) : DEFAULT_ZOOM;
					queryParts.push(`lat=${initialView.center.lat}`, `lng=${initialView.center.lng}`, `zoom=${zoom}`);
					if (persistLastViewKey && initialView.pitch !== undefined) {
						queryParts.push(`pitch=${initialView.pitch}`);
					}
				}
				if (initialStyleUrl && initialStyleUrl !== LIBERTY_STYLE_URL) {
					queryParts.push(`style=${encodeURIComponent(initialStyleUrl)}`);
				}
				if (loadingText) {
					queryParts.push(`loadingText=${encodeURIComponent(loadingText)}`);
				}
				if (hideLegalInfo) {
					queryParts.push('hideLegal=1');
				}
				const query = queryParts.length > 0 ? `?${queryParts.join('&')}` : '';
				return `${htmlBase}${query}`;
			},
			// eslint-disable-next-line react-hooks/exhaustive-deps
			[lastViewReady],
		);

		useImperativeHandle(ref, () => ({ sendToMap }), [sendToMap]);

		// When the colorMap prop changes, keep the ref up to date and apply the new colors.
		useEffect(() => {
			colorMapRef.current = colorMap;
			if (mapReadyRef.current) {
				sendToMap({ colorMap: colorMap ?? null });
			}
		}, [colorMap, sendToMap]);

		// When the mapStyleKey prop changes, switch the map style and apply the associated colorMap.
		useEffect(() => {
			mapStyleKeyRef.current = mapStyleKey;
			if (mapReadyRef.current) {
				if (mapStyleKey) {
					const def = MAP_STYLE_DEFINITIONS[mapStyleKey];
					if (def) {
						sendToMap({ mapStyle: def.styleUrl, colorMap: def.colorMap ?? null });
					}
				} else {
					sendToMap({ mapStyle: LIBERTY_STYLE_URL, colorMap: null });
				}
			}
		}, [mapStyleKey, sendToMap]);

		// When no initialCenter is provided and auto-center is enabled, request location on mount.
		useEffect(() => {
			if (initialCenter || centerAtUserLocationIfNoInitialPosition === false) return;
			void (async () => {
				try {
					const { status } = await Location.requestForegroundPermissionsAsync();
					if (status !== 'granted') return;
					const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
					locationForInitRef.current = { lat: loc.coords.latitude, lng: loc.coords.longitude };
					if (mapReadyRef.current && !initCenterSentRef.current) {
						initCenterSentRef.current = true;
						sendToMap({ mapCenterPosition: locationForInitRef.current, animate: false });
					}
				} catch {
					// ignore – map stays at its default center
				}
			})();
		}, []); // eslint-disable-line react-hooks/exhaustive-deps

		// Second half of the sender check: even within our own origin, only our own map
		// iframe may talk to us. The origin check itself stays inline in the listener below.
		const isMessageFromMapIframe = useCallback((event: MessageEvent) => {
			return !iframeRef.current || event.source === iframeRef.current.contentWindow;
		}, []);

		// Apply the initial color map once the style is fully loaded.
		// mapStyleKey takes priority: use its definition's colorMap; otherwise fall back to the colorMap prop.
		const applyInitialColorMap = useCallback(() => {
			const currentStyleKey = mapStyleKeyRef.current;
			if (!currentStyleKey) {
				if (colorMapRef.current) {
					sendToMap({ colorMap: colorMapRef.current });
				}
				return;
			}
			const def = MAP_STYLE_DEFINITIONS[currentStyleKey];
			if (def?.colorMap) {
				sendToMap({ colorMap: def.colorMap });
			}
		}, [sendToMap]);

		// The map signalled that it is ready: hide the loading overlay, send the queued
		// auto-center location (only when no initialCenter was given) and apply the colors.
		const handleMapMounted = useCallback(() => {
			mapReadyRef.current = true;
			const shouldAutoCenter = !initialCenter && centerAtUserLocationIfNoInitialPosition !== false;
			if (shouldAutoCenter && locationForInitRef.current && !initCenterSentRef.current) {
				initCenterSentRef.current = true;
				sendToMap({ mapCenterPosition: locationForInitRef.current, animate: false });
			}
			setOverlayVisible(false);
			setMapMounted(true);
			applyInitialColorMap();
		}, [applyInitialColorMap, sendToMap, initialCenter, centerAtUserLocationIfNoInitialPosition]);

		useEffect(() => {
			const handler = (event: MessageEvent) => {
				// The map html is a bundled, same-origin asset and sendToMap() already posts
				// to it with window.location.origin as target origin, so anything from another
				// origin or another frame is not ours. The origin check is deliberately kept
				// inline here (and not folded into the helper): it belongs right at the
				// listener, both for readers and for static analysis - matching the sibling
				// implementation in apps/frontend/app/components/MyMap/index.web.tsx.
				if (event.origin !== window.location.origin) return;
				if (!isMessageFromMapIframe(event)) return;
				try {
					const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
					handleLastViewMessage(data);
					if (data.tag === 'MapComponentMounted') {
						handleMapMounted();
					}
					onMessage(data);
				} catch {
					// ignore malformed messages
				}
			};
			window.addEventListener('message', handler);
			return () => window.removeEventListener('message', handler);
		}, [onMessage, handleMapMounted, isMessageFromMapIframe, handleLastViewMessage]);

		const handleIframeLoad = useCallback(() => {
			if (!injectScript) return;
			try {
				const doc = iframeRef.current?.contentDocument;
				if (doc) {
					const script = doc.createElement('script');
					script.textContent = injectScript;
					doc.body.appendChild(script);
				}
			} catch {
				// Cross-origin or CSP restriction – silently ignore.
			}
		}, [injectScript]);

		return (
			<View style={styles.container}>
				{iframeSrc && (
					<iframe
						ref={iframeRef}
						src={iframeSrc}
						style={{ width: '100%', height: '100%', border: 'none' }}
						title="OSM Vector Map"
						onLoad={handleIframeLoad}
					/>
				)}
				{loadingOverlay && overlayVisible && !placeholder && (
					<View style={StyleSheet.absoluteFill} pointerEvents="box-none">
						{loadingOverlay}
					</View>
				)}
				{placeholder && <MyMapLastViewPlaceholder snapshot={placeholder} hidden={mapMounted} />}
			</View>
		);
	},
);

export default MyMap;
export type { MyMapHandle, MyMapProps };

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
});
