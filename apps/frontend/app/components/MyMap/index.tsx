import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { CommonSystemActionHelper } from '@/helper/SystemActionHelper';
import type { MyMapHandle, MyMapProps } from './MyMapHelper';
import { StringHelper } from 'repo-depkit-common';
import { MyMapLastViewPlaceholder, useMyMapLastView } from 'repo-depkit-common-ui';

function escapeHtml(text: string): string {
	let result = StringHelper.replaceAllLiteralWithOptions({ str: text, find: '&', replace: '&amp;' });
	result = StringHelper.replaceAllLiteralWithOptions({ str: result, find: '<', replace: '&lt;' });
	result = StringHelper.replaceAllLiteralWithOptions({ str: result, find: '>', replace: '&gt;' });
	result = StringHelper.replaceAllLiteralWithOptions({ str: result, find: '"', replace: '&quot;' });
	result = StringHelper.replaceAllLiteralWithOptions({ str: result, find: "'", replace: '&#39;' });
	return result;
}

const MyMap = forwardRef<MyMapHandle, MyMapProps>(({ initialCenter, initialPitch, loadingText, onMessage, persistLastViewKey }, ref) => {
	const webViewRef = useRef<WebView<{}>>(null);
	const [html, setHtml] = useState<string | null>(null);
	// True once the live map is there (hides the stored picture of the last start).
	const [mapMounted, setMapMounted] = useState(false);

	const sendToMap = useCallback((data: object) => {
		const json = JSON.stringify(data);
		webViewRef.current?.injectJavaScript(
			`window.dispatchEvent(new MessageEvent('message',{data:${json}}));true;`,
		);
	}, []);

	useImperativeHandle(ref, () => ({ sendToMap }), [sendToMap]);

	// Picture of the map from the last start, shown until the live map is there (only with persistLastViewKey).
	const {
		ready: lastViewReady,
		placeholder,
		handleMapMessage: handleLastViewMessage,
	} = useMyMapLastView({
		persistKey: persistLastViewKey,
		explicitInitialView: { center: initialCenter, pitch: initialPitch },
		sendToMap,
	});

	useEffect(() => {
		if (!lastViewReady) return;
		let isMounted = true;
		const loadHtml = async () => {
			const htmlAsset = Asset.fromModule(require('@/assets/maplibre/index.html'));
			await htmlAsset.downloadAsync();
			let htmlContent = await FileSystem.readAsStringAsync(htmlAsset.localUri!);
			// Patch the initMap call to start at the provided center position and optional pitch.
			// This avoids an initial flash at the default Germany position while tiles load.
			// NOTE: depends on the HTML containing exactly 'initMap(null, null);' – update
			// this pattern if the HTML asset signature changes.
			const pitch = initialPitch !== undefined ? `, ${initialPitch}` : '';
			htmlContent = htmlContent.replace(
				'initMap(null, null);',
				`initMap([${initialCenter.lng}, ${initialCenter.lat}], null${pitch});`,
			);
			if (loadingText) {
				htmlContent = htmlContent.replace(
					'<span id="loading-text">Loading vector map…</span>',
					`<span id="loading-text">${escapeHtml(loadingText)}</span>`,
				);
			}
			if (isMounted) {
				setHtml(htmlContent);
			}
		};
		void loadHtml();
		return () => {
			isMounted = false;
		};
		// initialCenter and initialPitch are intentionally excluded: the HTML is loaded only
		// once (when the stored last view was read). Subsequent position/style updates are sent via sendToMap() messages.
	}, [lastViewReady]); // eslint-disable-line react-hooks/exhaustive-deps

	const handleMessage = useCallback(
		(event: WebViewMessageEvent) => {
			try {
				const data = JSON.parse(event.nativeEvent.data);
				handleLastViewMessage(data);
				if (data.tag === 'MapComponentMounted') {
					setMapMounted(true);
				}
				onMessage(data);
			} catch {
				// ignore malformed messages
			}
		},
		[onMessage, handleLastViewMessage],
	);

	const handleShouldStartLoadWithRequest = useCallback((request: ShouldStartLoadRequest): boolean => {
		const url = request.url;
		if (!url || url === 'about:blank' || url === 'about:srcdoc') {
			return true;
		}
		CommonSystemActionHelper.openExternalURL(url).catch(() => {});
		return false;
	}, []);

	const placeholderElement = placeholder ? <MyMapLastViewPlaceholder snapshot={placeholder} hidden={mapMounted} /> : null;

	if (!html) {
		return <View style={styles.container}>{placeholderElement}</View>;
	}

	return (
		<View style={styles.container}>
			<WebView<{}>
				ref={webViewRef}
				style={styles.webView}
				source={{ html }}
				javaScriptEnabled={true}
				domStorageEnabled={true}
				originWhitelist={['*']}
				onMessage={handleMessage}
				onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
			/>
			{placeholderElement}
		</View>
	);
});

export default MyMap;
export type { MyMapHandle, MyMapProps };

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	webView: {
		flex: 1,
	},
});
