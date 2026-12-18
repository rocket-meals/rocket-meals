import React, { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { Asset } from 'expo-asset';
import * as FileSystem from 'expo-file-system/legacy';
import { parseSceneMessage, sceneFragment, sierraHello, type LakeQuality, type SceneMessage } from '../LakeSettings';

export type LakeViewHandle = {
	/** Sends a message to the scene (Sierra's `patch-block` or the bridge's `games-host` channel). */
	send: (message: SceneMessage) => void;
};

export type LakeViewProps = {
	onMessage: (message: SceneMessage) => void;
	/** Read by the scene when it loads, a change reloads the scene. */
	quality: LakeQuality;
};

/**
 * Sierra only talks to a parent page, so the WebView loads a tiny host page with Sierra in an
 * iframe. The host forwards messages in both directions. Both files sit next to each other in the
 * cache folder and are loaded via file://, so the 10 MB scene is not passed through the bridge.
 * The host passes its own url fragment (the graphics quality) on to the scene.
 */
const HOST_HTML = `<!DOCTYPE html>
<html><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, viewport-fit=cover" />
<style>html,body{margin:0;height:100%;overflow:hidden;background:#132824}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="scene" allow="autoplay; fullscreen"></iframe>
<script>
(function () {
	const frame = document.getElementById('scene');
	frame.src = 'sierra.html' + location.hash;
	window.hostSend = function (message) { if (frame.contentWindow) frame.contentWindow.postMessage(message, '*'); };
	frame.addEventListener('load', function () { window.hostSend(${JSON.stringify(sierraHello())}); });
	window.addEventListener('message', function (event) {
		if (event.source !== frame.contentWindow) return;
		window.ReactNativeWebView.postMessage(JSON.stringify(event.data));
	});
})();
</script></body></html>`;

/** Copies the scene into the cache once per asset version and returns the host page uri. */
async function prepareScene(): Promise<string> {
	const asset = Asset.fromModule(require('../../../assets/sierra/sierra.html'));
	await asset.downloadAsync();
	const folder = `${FileSystem.cacheDirectory ?? ''}sierra_${asset.hash ?? 'local'}/`;
	const scene = `${folder}sierra.html`;
	const host = `${folder}index.html`;
	const existing = await FileSystem.getInfoAsync(scene);
	if (!existing.exists) {
		await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
		await FileSystem.copyAsync({ from: asset.localUri ?? asset.uri, to: scene });
	}
	await FileSystem.writeAsStringAsync(host, HOST_HTML);
	return host;
}

/** Native: Sierra Water in a WebView. Dragging, steering and the helm are handled by Sierra itself. */
const LakeView = forwardRef<LakeViewHandle, LakeViewProps>(({ onMessage, quality }, ref) => {
	const webViewRef = useRef<WebView<{}>>(null);
	const [hostUri, setHostUri] = useState<string | null>(null);
	const [folderUri, setFolderUri] = useState<string | null>(null);

	useEffect(() => {
		const state = { mounted: true };
		void prepareScene()
			.then((uri) => {
				if (!state.mounted) return;
				setFolderUri(uri.slice(0, uri.lastIndexOf('/') + 1));
				setHostUri(uri);
			})
			.catch((error) => console.warn('[LakeView] Failed to prepare the scene', error));
		return () => {
			state.mounted = false;
		};
	}, []);

	useImperativeHandle(ref, () => ({
		send: (message: SceneMessage) => {
			webViewRef.current?.injectJavaScript(`window.hostSend && window.hostSend(${JSON.stringify(message)}); true;`);
		},
	}));

	const handleMessage = (event: WebViewMessageEvent) => {
		const message = parseSceneMessage(event.nativeEvent.data);
		if (message) onMessage(message);
	};

	if (!hostUri || !folderUri) return <View style={styles.webView} />;

	return (
		<WebView<{}>
			key={quality}
			ref={webViewRef}
			source={{ uri: `${hostUri}${sceneFragment(quality)}` }}
			originWhitelist={['*']}
			allowingReadAccessToURL={folderUri}
			allowFileAccess
			allowFileAccessFromFileURLs
			allowUniversalAccessFromFileURLs
			mediaPlaybackRequiresUserAction={false}
			allowsInlineMediaPlayback
			style={styles.webView}
			containerStyle={styles.webView}
			scrollEnabled={false}
			bounces={false}
			overScrollMode="never"
			javaScriptEnabled
			onMessage={handleMessage}
			testID="lake-scene"
		/>
	);
});

LakeView.displayName = 'LakeView';

export default LakeView;

const styles = StyleSheet.create({
	webView: {
		flex: 1,
		backgroundColor: '#132824',
	},
});
