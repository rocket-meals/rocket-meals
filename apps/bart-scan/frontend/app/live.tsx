import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFocused } from '../components/useScreenFocused';
import { SCAN_CONFIG } from '../components/scanConfig';
import { buildBeardGeometry, mirrorMap, type BeardGeometry, type Mesh } from '../components/beardGeometry';
import { loadParams } from '../components/headStore';
import {
  FaceDepthScanView,
  type FaceDepthScanViewRef,
  type FaceLayer,
  type ProbeEvent,
} from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/**
 * Live filter: the target beard line sits on the face like a camera filter and the shaving zones show
 * where hair is still left (red) or already clean (green). Lines and zones come from the live face mesh
 * and the beard parameters set in "My head". Points that are hidden (facing away or covered, checked with
 * the depth image) are not drawn. Everything here is JavaScript and changes with OTA updates.
 */
const FILTER = {
  probeIntervalS: 0.12,
  hairRatio: 0.78, // a zone point counts as hair when it is clearly darker than the forehead
  smoothing: 0.35,
  lineColor: [1, 0.85, 0.1, 1],
  hairColor: [1, 0.2, 0.2, 0.9],
  cleanColor: [0.25, 1, 0.45, 0.35],
  hidden: [0, 0, 0, 0],
  lineSizeM: 0.0016,
  zoneSizeM: 0.0028,
};

type Layout = { geo: BeardGeometry; n: { cl: number; nl: number; cz: number; nz: number; ref: number } };

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const focused = useScreenFocused();
  const ref = useRef<FaceDepthScanViewRef>(null);
  const [tracked, setTracked] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [stats, setStats] = useState<{ hair: number } | null>(null);
  const [mesh, setMesh] = useState<Mesh | null>(null);
  const [params, setParams] = useState(() => loadParams());
  // Smoothed hair score per zone point (0 clean .. 1 hair), -1 = not seen yet
  const score = useRef<number[]>([]);

  useEffect(() => {
    if (focused) setParams(loadParams());
  }, [focused]);

  // Face mesh topology for the generator, taken once from the live tracking
  useEffect(() => {
    if (!tracked || mesh) return;
    const timer = setTimeout(() => {
      ref.current
        ?.getFaceMesh()
        .then(m => setMesh({ vertices: m.vertices, triangles: m.triangles }))
        .catch(() => undefined);
    }, 800);
    return () => clearTimeout(timer);
  }, [tracked, mesh]);

  const layout = useMemo<Layout | null>(() => {
    if (!mesh) return null;
    const geo = buildBeardGeometry(mesh, params, mirrorMap(mesh));
    const c = (a: number[]) => a.length / 7;
    return { geo, n: { cl: c(geo.cheekLine), nl: c(geo.neckLine), cz: c(geo.cheekZone), nz: c(geo.neckZone), ref: c(geo.skinRef) } };
  }, [mesh, params]);

  useEffect(() => {
    score.current = layout ? Array(layout.n.cz + layout.n.nz).fill(-1) : [];
  }, [layout]);

  // Everything starts hidden and becomes visible once the probe confirms it is on the visible skin
  const layers = useMemo<FaceLayer[]>(() => {
    if (!layout) return [];
    const { geo } = layout;
    const zones: FaceLayer[] = showZones
      ? [
          { id: 'cheekZone', pts: geo.cheekZone, colors: FILTER.hidden, sizeM: FILTER.zoneSizeM, maxPx: 7, onTop: true },
          { id: 'neckZone', pts: geo.neckZone, colors: FILTER.hidden, sizeM: FILTER.zoneSizeM, maxPx: 7, onTop: true },
        ]
      : [];
    return [
      ...zones,
      { id: 'cheekLine', pts: geo.cheekLine, colors: FILTER.hidden, sizeM: FILTER.lineSizeM, maxPx: 4, onTop: true },
      { id: 'neckLine', pts: geo.neckLine, colors: FILTER.hidden, sizeM: FILTER.lineSizeM, maxPx: 4, onTop: true },
    ];
  }, [layout, showZones]);

  // Probe order: cheek line, neck line, cheek zone, neck zone, skin reference
  const probe = useMemo(() => {
    if (!layout) return { pts: [], intervalS: 0 };
    const { geo } = layout;
    return {
      pts: [...geo.cheekLine, ...geo.neckLine, ...geo.cheekZone, ...geo.neckZone, ...geo.skinRef],
      intervalS: FILTER.probeIntervalS,
    };
  }, [layout]);

  const onProbe = useCallback(
    (e: { nativeEvent: ProbeEvent }) => {
      if (!layout) return;
      const { y, vis } = e.nativeEvent;
      const { cl, nl, cz, nz, ref: nRef } = layout.n;
      if (y.length !== cl + nl + cz + nz + nRef) return;
      const lineColors = (from: number, count: number) =>
        Array.from({ length: count }, (_, k) => (vis[from + k] === 1 ? FILTER.lineColor : FILTER.hidden)).flat();
      ref.current?.setLayerColors('cheekLine', lineColors(0, cl));
      ref.current?.setLayerColors('neckLine', lineColors(cl, nl));
      if (!showZones) return;
      const refVals = Array.from({ length: nRef }, (_, k) => cl + nl + cz + nz + k)
        .filter(i => vis[i] === 1)
        .map(i => y[i]!)
        .sort((a, b) => a - b);
      const refY = refVals[Math.floor(refVals.length / 2)] ?? 0;
      if (refY < 30) {
        setStats(null);
        return;
      }
      const s = score.current;
      const counts = { hair: 0 };
      const zoneColors = Array.from({ length: cz + nz }, (_, i) => {
        const j = cl + nl + i;
        if (vis[j] !== 1) return FILTER.hidden;
        const hair = y[j]! < refY * FILTER.hairRatio ? 1 : 0;
        s[i] = (s[i] ?? -1) < 0 ? hair : s[i]! + (hair - s[i]!) * FILTER.smoothing;
        if (s[i]! > 0.5) counts.hair += 1;
        return s[i]! > 0.5 ? FILTER.hairColor : FILTER.cleanColor;
      });
      ref.current?.setLayerColors('cheekZone', zoneColors.slice(0, cz).flat());
      ref.current?.setLayerColors('neckZone', zoneColors.slice(cz).flat());
      setStats(counts);
    },
    [layout, showZones],
  );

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
        <Text style={styles.small}>{translate(TranslationKeys.live_adjust_hint)}</Text>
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
  small: { color: '#8b95a3', fontSize: 13, marginTop: 4 },
  btn: { backgroundColor: '#262d37', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 12 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
