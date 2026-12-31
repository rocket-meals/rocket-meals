import { createElement } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import { SCAN_PAGE_HTML } from '../components/scanPageHtml';
import { useScreenFocused } from '../components/useScreenFocused';

/**
 * Head scan without the depth camera. The scan is a web page (public/scan, packed into scanPageHtml.ts):
 * an empty generic 3D head that fills live with the camera picture while the user turns the head.
 * Native only provides the WebView with camera access, everything else can change by OTA update.
 */
export default function PhotoScreen() {
  const focused = useScreenFocused();
  if (!focused) return <View style={styles.root} />;
  if (Platform.OS === 'web') {
    return (
      <View style={styles.root}>
        {createElement('iframe', { srcDoc: SCAN_PAGE_HTML, allow: 'camera', style: { border: 0, width: '100%', height: '100%' } })}
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <WebView
        style={styles.web}
        originWhitelist={['*']}
        // An https base makes the page a secure context, which the camera needs.
        source={{ html: SCAN_PAGE_HTML, baseUrl: 'https://bart-scan.local/' }}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        mediaCapturePermissionGrantType="grant"
        bounces={false}
        scrollEnabled={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e1116' },
  web: { flex: 1, backgroundColor: '#0e1116' },
});
