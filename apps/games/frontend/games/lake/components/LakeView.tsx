import React, { forwardRef, useImperativeHandle, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { LAKE_SCENE_HTML } from '../LakeSceneHtml';

export type LakeViewHandle = {
	/** Sends a message to the scene, see `window.lakeReceive` in LakeSceneHtml. */
	send: (message: object) => void;
};

export type LakeViewProps = {
	/** The scene drew its first frame, the screen sends the current settings now. */
	onReady: () => void;
};

/** Native: the scene runs in a WebView. Touches are handled by the screen on top of it. */
const LakeView = forwardRef<LakeViewHandle, LakeViewProps>(({ onReady }, ref) => {
	const webViewRef = useRef<WebView<{}>>(null);

	useImperativeHandle(ref, () => ({
		send: (message: object) => {
			webViewRef.current?.injectJavaScript(`window.lakeReceive && window.lakeReceive(${JSON.stringify(message)}); true;`);
		},
	}));

	const handleMessage = (event: WebViewMessageEvent) => {
		try {
			const data = JSON.parse(event.nativeEvent.data) as { type?: string; reason?: string };
			if (data.type === 'ready') onReady();
			if (data.type === 'error') console.warn('[LakeView] scene error', data.reason);
		} catch {
			// not a message of the scene
		}
	};

	return (
		<WebView<{}>
			ref={webViewRef}
			source={{ html: LAKE_SCENE_HTML }}
			originWhitelist={['*']}
			style={styles.webView}
			containerStyle={styles.webView}
			scrollEnabled={false}
			bounces={false}
			overScrollMode="never"
			javaScriptEnabled
			pointerEvents="none"
			onMessage={handleMessage}
		/>
	);
});

LakeView.displayName = 'LakeView';

export default LakeView;

const styles = StyleSheet.create({
	webView: {
		flex: 1,
		backgroundColor: '#0b1424',
	},
});
