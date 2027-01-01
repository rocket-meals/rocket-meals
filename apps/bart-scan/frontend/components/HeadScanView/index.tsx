import { Asset } from 'expo-asset';
import { File, Paths } from 'expo-file-system';
import { useCallback, useRef } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { SCAN_PAGE_HTML } from '../scanPageHtml';
import { parseScanMessage, useFrameCamera, type SharePiece } from './useFrameCamera';

/** Length of one base64 piece. A multiple of 4, so every piece can be decoded on its own. */
const PIECE_LENGTH = 1024 * 1024;

/** Engine files as Metro assets, resolved when first needed. Keys as in public/scan/scan.js. */
const loadEngineModules = (): Record<string, number> => ({
  library: require('../../public/scan/engine/vision_bundle.webviewjs'),
  loader: require('../../public/scan/engine/vision_wasm_internal.webviewjs'),
  wasm: require('../../public/scan/engine/vision_wasm_internal.wasm'),
  face: require('../../public/scan/engine/face_landmarker.task'),
  person: require('../../public/scan/engine/selfie_multiclass.tflite'),
});

/**
 * The head scan on a device: the scan page in a WebView. See public/scan/README.md.
 * The browser has its own index.web.tsx.
 */
export default function HeadScanView(props: { forceFrames?: boolean }) {
  const webRef = useRef<WebView<{}>>(null);
  const call = useCallback((name: string, ...args: (string | number)[]) => {
    webRef.current?.injectJavaScript(`window.__bartScan.${name}(${args.map(a => JSON.stringify(a)).join(',')}); true;`);
  }, []);
  const frames = useFrameCamera({ sendFrame: picture => call('frame', picture), sendFailed: () => call('framesFailed') });

  const sendEngine = useCallback(async (wanted: string[] | null) => {
    try {
      for (const [key, module] of Object.entries(loadEngineModules())) {
        // The page keeps the files after the first time and asks only for what is missing
        if (wanted && !wanted.includes(key)) continue;
        const asset = Asset.fromModule(module);
        await asset.downloadAsync();
        if (!asset.localUri) throw new Error(`${asset.name} is missing`);
        const base64 = await new File(asset.localUri).base64();
        const total = Math.ceil(base64.length / PIECE_LENGTH);
        for (const index of Array(total).keys()) {
          call('file', key, index, total, base64.slice(index * PIECE_LENGTH, (index + 1) * PIECE_LENGTH));
        }
      }
    } catch (error) {
      call('engineFailed', error instanceof Error ? error.message : String(error));
    }
  }, [call]);

  // The page sends a file in pieces. Every piece is a whole number of bytes, so each one is decoded alone.
  const sharePieces = useRef<Uint8Array[]>([]);
  const receiveShare = async (piece: SharePiece) => {
    if (piece.index === 0) sharePieces.current = [];
    sharePieces.current.push(Uint8Array.from(atob(piece.data), c => c.charCodeAt(0)));
    if (piece.index < piece.total - 1) return;
    const parts = sharePieces.current;
    sharePieces.current = [];
    const bytes = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
    parts.reduce((offset, p) => {
      bytes.set(p, offset);
      return offset + p.length;
    }, 0);
    const file = new File(Paths.cache, piece.name);
    if (file.exists) file.delete();
    file.create();
    file.write(bytes);
    await Share.share({ url: file.uri });
  };

  const onMessage = (event: WebViewMessageEvent) => {
    const message = parseScanMessage(event.nativeEvent.data);
    if (message?.type === 'need-engine') void sendEngine(message.keys ?? null);
    else if (message?.type === 'share' && message.share) void receiveShare(message.share).catch(() => undefined);
    else if (message) void frames.onMessage(message.type);
  };

  return (
    <View style={styles.root}>
      {frames.camera}
      <WebView<{}>
        ref={webRef}
        style={styles.web}
        originWhitelist={['*']}
        // An https base makes the page a secure context, which the camera needs.
        source={{ html: SCAN_PAGE_HTML, baseUrl: `https://bart-scan.local/${props.forceFrames ? '?camera=frames' : ''}` }}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        bounces={false}
        scrollEnabled={false}
        onMessage={onMessage}
        onContentProcessDidTerminate={() => webRef.current?.reload()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e1116' },
  web: { flex: 1, backgroundColor: '#0e1116' },
});
