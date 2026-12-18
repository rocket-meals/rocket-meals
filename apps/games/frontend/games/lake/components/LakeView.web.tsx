import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { parseSceneMessage, sceneFragment, sierraHello, type SceneMessage } from '../LakeSettings';
import type { LakeViewHandle, LakeViewProps } from './LakeView';

/** On web Metro serves the asset as a file and `require` returns its url. */
const SCENE_URL = require('../../../assets/sierra/sierra.html') as string;

/** Web: Sierra Water in an iframe, the app is its host page. */
const LakeView = forwardRef<LakeViewHandle, LakeViewProps>(({ onMessage, quality }, ref) => {
	const iframeRef = useRef<HTMLIFrameElement>(null);

	useImperativeHandle(ref, () => ({
		send: (message: SceneMessage) => {
			iframeRef.current?.contentWindow?.postMessage(message, '*');
		},
	}));

	useEffect(() => {
		const listener = (event: MessageEvent) => {
			if (event.source !== iframeRef.current?.contentWindow) return;
			const message = parseSceneMessage(event.data);
			if (message) onMessage(message);
		};
		window.addEventListener('message', listener);
		return () => window.removeEventListener('message', listener);
	}, [onMessage]);

	return (
		<View style={styles.container}>
			<iframe
				key={quality}
				ref={iframeRef}
				src={`${SCENE_URL}${sceneFragment(quality)}`}
				style={iframeStyle}
				allow="autoplay; fullscreen"
				data-testid="lake-scene"
				onLoad={() => iframeRef.current?.contentWindow?.postMessage(sierraHello(), '*')}
			/>
		</View>
	);
});

LakeView.displayName = 'LakeView';

export default LakeView;

const iframeStyle: React.CSSProperties = { border: 0, width: '100%', height: '100%', display: 'block' };

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#132824',
	},
});
