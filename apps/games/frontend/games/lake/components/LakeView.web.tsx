import React, { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { LAKE_SCENE_HTML } from '../LakeSceneHtml';
import type { LakeViewHandle, LakeViewProps } from './LakeView';

type LakeWindow = Window & { lakeReceive?: (message: object) => void };

/** Web: the scene runs in an iframe of the same origin (srcdoc), so it can be called directly. */
const LakeView = forwardRef<LakeViewHandle, LakeViewProps>(({ onReady }, ref) => {
	const iframeRef = useRef<HTMLIFrameElement>(null);

	useImperativeHandle(ref, () => ({
		send: (message: object) => {
			const target = iframeRef.current?.contentWindow as LakeWindow | null | undefined;
			target?.lakeReceive?.(message);
		},
	}));

	useEffect(() => {
		const listener = (event: MessageEvent) => {
			if (event.source !== iframeRef.current?.contentWindow || typeof event.data !== 'string') return;
			try {
				const data = JSON.parse(event.data) as { type?: string; reason?: string };
				if (data.type === 'ready') onReady();
				if (data.type === 'error') console.warn('[LakeView] scene error', data.reason);
			} catch {
				// not a message of the scene
			}
		};
		window.addEventListener('message', listener);
		return () => window.removeEventListener('message', listener);
	}, [onReady]);

	return (
		<View style={styles.container} pointerEvents="none">
			<iframe ref={iframeRef} srcDoc={LAKE_SCENE_HTML} style={iframeStyle} title="lake" data-testid="lake-scene" />
		</View>
	);
});

LakeView.displayName = 'LakeView';

export default LakeView;

const iframeStyle: React.CSSProperties = { border: 0, width: '100%', height: '100%', display: 'block', pointerEvents: 'none' };

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#0b1424',
	},
});
