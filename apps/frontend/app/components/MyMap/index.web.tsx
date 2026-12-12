import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MyMapLastViewPlaceholder, useMyMapLastView } from 'repo-depkit-common-ui';
import type { MyMapHandle, MyMapProps } from './MyMapHelper';

const DEFAULT_ZOOM = 16;

const MyMap = forwardRef<MyMapHandle, MyMapProps>(({ initialCenter, loadingText, onMessage, persistLastViewKey }, ref) => {
	const iframeRef = useRef<HTMLIFrameElement>(null);
	const htmlBase = require('@/assets/maplibre/index.html') as string;
	// True once the live map is there (hides the stored picture of the last start).
	const [mapMounted, setMapMounted] = useState(false);

	const sendToMap = useCallback((data: object) => {
		if (iframeRef.current?.contentWindow) {
			iframeRef.current.contentWindow.postMessage(data, window.location.origin);
		}
	}, []);

	useImperativeHandle(ref, () => ({ sendToMap }), [sendToMap]);

	// Picture of the map from the last start, shown until the live map is there (only with persistLastViewKey).
	const {
		ready: lastViewReady,
		placeholder,
		handleMapMessage: handleLastViewMessage,
	} = useMyMapLastView({
		persistKey: persistLastViewKey,
		explicitInitialView: { center: initialCenter },
		sendToMap,
	});

	const iframeSrc = useMemo(
		// Computed only once: the iframe src is set on mount with the initial map position.
		// Subsequent position/marker updates are sent via sendToMap() messages so the iframe
		// doesn't reload. Changes to initialCenter after mount are intentionally ignored here.
		() => {
			let src = `${htmlBase}?lat=${initialCenter.lat}&lng=${initialCenter.lng}&zoom=${DEFAULT_ZOOM}`;
			if (loadingText) {
				src += `&loadingText=${encodeURIComponent(loadingText)}`;
			}
			return src;
		},
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[],
	);

	useEffect(() => {
		const handler = (event: MessageEvent) => {
			// The map html is a bundled, same-origin asset and sendToMap() already
			// posts to it with window.location.origin as target origin, so anything
			// from another origin or another frame is not ours.
			if (event.origin !== window.location.origin) return;
			if (iframeRef.current && event.source !== iframeRef.current.contentWindow) return;
			try {
				const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
				handleLastViewMessage(data);
				if (data.tag === 'MapComponentMounted') {
					setMapMounted(true);
				}
				onMessage(data);
			} catch {
				// ignore malformed messages
			}
		};
		window.addEventListener('message', handler);
		return () => window.removeEventListener('message', handler);
	}, [onMessage, handleLastViewMessage]);

	return (
		<View style={styles.container}>
			{lastViewReady && (
				<iframe
					ref={iframeRef}
					src={iframeSrc}
					style={{ width: '100%', height: '100%', border: 'none' }}
					title="OSM Vector Map"
				/>
			)}
			{placeholder && <MyMapLastViewPlaceholder snapshot={placeholder} hidden={mapMounted} />}
		</View>
	);
});

export default MyMap;
export type { MyMapHandle, MyMapProps };

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
});
