import { createElement, useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';

import { parseScanMessage, useFrameCamera } from './useFrameCamera';

/** The head scan in the browser: the same page in an iframe, it loads its engine files itself. */
export default function HeadScanView(props: { forceFrames?: boolean }) {
  const frameRef = useRef<HTMLIFrameElement | null>(null);
  const send = (message: object) => frameRef.current?.contentWindow?.postMessage(message, window.location.origin);
  const { camera, onMessage } = useFrameCamera({
    sendFrame: picture => send({ type: 'frame', picture }),
    sendFailed: () => send({ type: 'frames-failed' }),
  });

  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (event.source !== frameRef.current?.contentWindow) return;
      const message = parseScanMessage(event.data);
      if (message) void onMessage(message.type);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, [onMessage]);

  const base = process.env.EXPO_BASE_URL ?? '';
  return (
    <View style={styles.root}>
      {camera}
      {createElement('iframe', {
        ref: frameRef,
        src: `${base}/scan/index.html${props.forceFrames ? '?camera=frames' : ''}`,
        allow: 'camera',
        style: { border: 0, width: '100%', height: '100%', position: 'relative' },
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e1116' },
});
