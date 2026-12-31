import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFocused } from '../components/useScreenFocused';
import { SCAN_CONFIG } from '../components/scanConfig';
import { CHEEK_LINE, SKIN_REF, ZONE_CHEEK, neckFromMesh } from '../components/beardTarget';
import {
  FaceDepthScanView,
  type FaceDepthScanViewRef,
  type FaceLayer,
  type ProbeEvent,
} from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/**
 * Live filter: the target beard line sits on the face like a camera filter and the shaving zones show
 * where hair is still left (red) or already clean (green). Everything here is JavaScript, so lines,
 * colors and thresholds can change with an OTA update. Native code only draws points and measures colors.
 */
const FILTER = {
  probeIntervalS: 0.2,
  // A zone point counts as hair when it is clearly darker than the skin reference (forehead).
  hairRatio: 0.78,
  // Smoothing over time, 0..1 (higher reacts faster)
  smoothing: 0.35,
  lineColor: [1, 0.85, 0.1, 1],
  hairColor: [1, 0.2, 0.2, 0.9],
  cleanColor: [0.25, 1, 0.45, 0.35],
  hiddenColor: [0, 0, 0, 0],
  lineSizeM: 0.0016,
  zoneSizeM: 0.0028,
};

const N_CHEEK = ZONE_CHEEK.length / 7;
const N_REF = SKIN_REF.length / 7;

function median(v: number[]): number {
  if (v.length === 0) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const focused = useScreenFocused();
  const ref = useRef<FaceDepthScanViewRef>(null);
  const [tracked, setTracked] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [stats, setStats] = useState<{ hair: number; seen: number } | null>(null);
  // Neck line and zone, computed once from the live face mesh (no personal data stored in the app)
  const [neck, setNeck] = useState<{ line: number[]; zone: number[] } | null>(null);
  const nNeck = neck ? neck.zone.length / 7 : 0;
  // Smoothed "hair" score per zone point (0 clean .. 1 hair), -1 = not seen yet
  const score = useRef<number[]>([]);

  useEffect(() => {
    if (!tracked || neck) return;
    const timer = setTimeout(() => {
      ref.current
        ?.getFaceMesh()
        .then(m => setNeck(neckFromMesh(m.vertices)))
        .catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [tracked, neck]);

  useEffect(() => {
    score.current = Array(N_CHEEK + nNeck).fill(-1);
  }, [nNeck]);

  const layers = useMemo<FaceLayer[]>(() => {
    const base: FaceLayer[] = [
      { id: 'cheekLine', pts: CHEEK_LINE, colors: FILTER.lineColor, sizeM: FILTER.lineSizeM, maxPx: 4 },
      ...(neck ? [{ id: 'neckLine', pts: neck.line, colors: FILTER.lineColor, sizeM: FILTER.lineSizeM, maxPx: 4, onTop: true }] : []),
    ];
    if (!showZones) return base;
    return [
      { id: 'zoneCheek', pts: ZONE_CHEEK, colors: FILTER.hiddenColor, sizeM: FILTER.zoneSizeM, maxPx: 7 },
      ...(neck ? [{ id: 'zoneNeck', pts: neck.zone, colors: FILTER.hiddenColor, sizeM: FILTER.zoneSizeM, maxPx: 7, onTop: true }] : []),
      ...base,
    ];
  }, [showZones, neck]);

  const probe = useMemo(
    () => ({ pts: [...ZONE_CHEEK, ...(neck?.zone ?? []), ...SKIN_REF], intervalS: showZones ? FILTER.probeIntervalS : 0 }),
    [showZones, neck],
  );

  const onProbe = useCallback((e: { nativeEvent: ProbeEvent }) => {
    const { y, vis } = e.nativeEvent;
    const refY = median(
      Array.from({ length: N_REF }, (_, k) => N_CHEEK + nNeck + k)
        .filter(i => vis[i] === 1)
        .map(i => y[i]!),
    );
    if (refY < 30) {
      setStats(null);
      return;
    }
    const s = score.current;
    if (s.length !== N_CHEEK + nNeck || y.length !== N_CHEEK + nNeck + N_REF) return;
    const colors = { cheek: [] as number[], neck: [] as number[] };
    const counts = { hair: 0, seen: 0 };
    Array.from({ length: N_CHEEK + nNeck }, (_, i) => i).forEach(i => {
      const visible = vis[i] === 1;
      if (visible) {
        const hair = y[i]! < refY * FILTER.hairRatio ? 1 : 0;
        s[i] = s[i]! < 0 ? hair : s[i]! + (hair - s[i]!) * FILTER.smoothing;
      }
      const known = s[i]! >= 0;
      if (known) {
        counts.seen += 1;
        if (s[i]! > 0.5) counts.hair += 1;
      }
      const c = !known ? FILTER.hiddenColor : s[i]! > 0.5 ? FILTER.hairColor : FILTER.cleanColor;
      (i < N_CHEEK ? colors.cheek : colors.neck).push(...c);
    });
    ref.current?.setLayerColors('zoneCheek', colors.cheek);
    if (nNeck > 0) ref.current?.setLayerColors('zoneNeck', colors.neck);
    setStats(counts);
  }, [nNeck]);

  const statusText = (() => {
    if (!tracked) return translate(TranslationKeys.no_face);
    if (!showZones) return translate(TranslationKeys.live_filter_hint);
    if (!stats) return translate(TranslationKeys.live_need_light);
    if (stats.hair === 0) return translate(TranslationKeys.live_clean);
    return translate(TranslationKeys.live_todo, { n: stats.hair });
  })();

  return (
    <View style={styles.root}>
      {focused && (
        <FaceDepthScanView
          ref={ref}
          mode="overlay"
          faceLayers={layers}
          probe={probe}
          onProbe={onProbe}
          scanConfig={SCAN_CONFIG}
          depthPreview="off"
          style={StyleSheet.absoluteFill}
          fallbackText={translate(TranslationKeys.only_iphone)}
          onPose={e => setTracked(e.nativeEvent.tracked)}
        />
      )}
      <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        <Text style={styles.text}>{statusText}</Text>
        <View style={styles.legend}>
          <View style={[styles.dot, { backgroundColor: '#ffd91a' }]} />
          <Text style={styles.small}>{translate(TranslationKeys.live_legend_line)}</Text>
          {showZones && (
            <>
              <View style={[styles.dot, { backgroundColor: 'rgba(255,50,50,0.9)', marginLeft: 14 }]} />
              <Text style={styles.small}>{translate(TranslationKeys.live_legend_hair)}</Text>
              <View style={[styles.dot, { backgroundColor: 'rgba(64,255,115,0.7)', marginLeft: 14 }]} />
              <Text style={styles.small}>{translate(TranslationKeys.live_legend_clean)}</Text>
            </>
          )}
        </View>
        <Pressable style={styles.btn} onPress={() => setShowZones(!showZones)}>
          <Text style={styles.btnText}>
            {translate(showZones ? TranslationKeys.live_zones_off : TranslationKeys.live_zones_on)}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: 'rgba(14,17,22,0.85)' },
  text: { color: '#e8ecf1', fontSize: 17, lineHeight: 23, fontWeight: '600' },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: 10, flexWrap: 'wrap' },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 6 },
  small: { color: '#8b95a3', fontSize: 13 },
  btn: { backgroundColor: '#262d37', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 12 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
