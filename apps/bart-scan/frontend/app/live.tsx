import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFocused } from '../components/useScreenFocused';
import { SCAN_CONFIG } from '../components/scanConfig';
import { FaceDepthScanView } from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/** Live Kamera mit der Bartlinie aus dem Gesichtsprofil: rot rasieren, gelb Grenzlinie. */
export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const focused = useScreenFocused();
  const [overlayPoints, setOverlayPoints] = useState<number | null>(null);
  const [tracked, setTracked] = useState(false);

  const onStatus = useCallback((e: { nativeEvent: { overlayPoints?: number } }) => {
    if (e.nativeEvent.overlayPoints !== undefined) {
      setOverlayPoints(e.nativeEvent.overlayPoints);
    }
  }, []);

  return (
    <View style={styles.root}>
      {focused && (
        <FaceDepthScanView
          mode="beard"
          scanConfig={SCAN_CONFIG}
          style={StyleSheet.absoluteFill}
          fallbackText={translate(TranslationKeys.only_iphone)}
          onStatus={onStatus}
          onPose={e => setTracked(e.nativeEvent.tracked)}
        />
      )}
      <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        <Text style={styles.text}>
          {overlayPoints === 0 ? translate(TranslationKeys.live_no_profile) : translate(tracked ? TranslationKeys.live_hint : TranslationKeys.no_face)}
        </Text>
        <View style={styles.legend}>
          <View style={[styles.dot, { backgroundColor: 'rgba(255,40,40,0.8)' }]} />
          <Text style={styles.small}>{translate(TranslationKeys.live_legend_shave)}</Text>
          <View style={[styles.dot, { backgroundColor: '#ffd91a', marginLeft: 16 }]} />
          <Text style={styles.small}>{translate(TranslationKeys.live_legend_line)}</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: 'rgba(14,17,22,0.85)' },
  text: { color: '#e8ecf1', fontSize: 15, lineHeight: 21 },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 6 },
  small: { color: '#8b95a3', fontSize: 13 },
});
