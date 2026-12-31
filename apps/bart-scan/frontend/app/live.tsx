import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import BeardHandles, { type HandleKey, type HandleSpot } from '../components/BeardHandles';
import LookChips from '../components/LookChips';
import { installedBuild } from '../components/NewBuildBanner';
import { useScreenFocused } from '../components/useScreenFocused';
import { SCAN_CONFIG } from '../components/scanConfig';
import { buildBeardGeometry, mirrorMap, resolveAll, type BeardGeometry, type BeardParams, type Mesh, type Vec3 } from '../components/beardGeometry';
import { loadParams, saveParams } from '../components/headStore';
import { FaceDepthScanView, type FaceDepthScanViewRef, type FaceLayer, type ProbeEvent, type Snapshot } from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/**
 * Shave (live filter): the target beard line sits on the face like a camera filter, the area where the
 * beard stays is tinted, and the shaving zones show where hair is left (red) or clean (green). Looks can
 * be switched live. "Photo" freezes the moment so the lines can be dragged on the still image.
 * Hidden points (facing away or covered, checked with the depth image) are not drawn.
 * Everything here is JavaScript and changes with OTA updates.
 */
const FILTER = {
  probeIntervalS: 0.12,
  hairRatio: 0.78, // a zone point counts as hair when it is clearly darker than the forehead
  smoothing: 0.35,
  lineColor: [1, 0.85, 0.1, 1],
  hairColor: [1, 0.2, 0.2, 0.9],
  cleanColor: [0.25, 1, 0.45, 0.35],
  areaColor: [0.3, 0.64, 1, 0.22],
  hidden: [0, 0, 0, 0],
  lineSizeM: 0.0032,
  lineMaxPx: 9,
  zoneSizeM: 0.003,
};

type Layout = { geo: BeardGeometry; n: { cl: number; nl: number; cz: number; nz: number; ref: number } };

export default function LiveScreen() {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const focused = useScreenFocused();
  const ref = useRef<FaceDepthScanViewRef>(null);
  const [tracked, setTracked] = useState(false);
  const [showZones, setShowZones] = useState(true);
  const [stats, setStats] = useState<{ hair: number } | null>(null);
  const [mesh, setMesh] = useState<Mesh | null>(null);
  const [params, setParams] = useState<BeardParams>(() => loadParams());
  const [frozen, setFrozen] = useState<Snapshot | null>(null);
  // Smoothed hair score per zone point (0 clean .. 1 hair), -1 = not seen yet
  const score = useRef<number[]>([]);
  const nativeBuild = installedBuild() ?? 0;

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

  // Lines and zones start hidden and appear once the probe confirms they are on visible skin
  const layers = useMemo<FaceLayer[]>(() => {
    if (!layout) return [];
    const { geo } = layout;
    const area: FaceLayer[] =
      nativeBuild >= 11 ? [{ id: 'area', pts: geo.beardArea, colors: FILTER.areaColor, primitive: 'triangles', onTop: true }] : [];
    const zones: FaceLayer[] = showZones
      ? [
          { id: 'cheekZone', pts: geo.cheekZone, colors: FILTER.hidden, sizeM: FILTER.zoneSizeM, maxPx: 7, onTop: true },
          { id: 'neckZone', pts: geo.neckZone, colors: FILTER.hidden, sizeM: FILTER.zoneSizeM, maxPx: 7, onTop: true },
        ]
      : [];
    return [
      ...area,
      ...zones,
      { id: 'cheekLine', pts: geo.cheekLine, colors: FILTER.hidden, sizeM: FILTER.lineSizeM, maxPx: FILTER.lineMaxPx, onTop: true },
      { id: 'neckLine', pts: geo.neckLine, colors: FILTER.hidden, sizeM: FILTER.lineSizeM, maxPx: FILTER.lineMaxPx, onTop: true },
    ];
  }, [layout, showZones, nativeBuild]);

  // Probe order: cheek line, neck line, cheek zone, neck zone, skin reference
  const probe = useMemo(() => {
    if (!layout) return { pts: [], intervalS: 0 };
    const { geo } = layout;
    return { pts: [...geo.cheekLine, ...geo.neckLine, ...geo.cheekZone, ...geo.neckZone, ...geo.skinRef], intervalS: FILTER.probeIntervalS };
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

  const pickLook = useCallback((p: BeardParams) => {
    setParams(p);
    saveParams(p);
  }, []);

  const freeze = useCallback(() => {
    ref.current
      ?.snapshot()
      .then(s => setFrozen(s))
      .catch(() => undefined);
  }, []);

  // Frozen photo: lines drawn in JavaScript with the projection that came with the still image
  const still = useMemo(() => {
    if (!frozen) return null;
    const m: Mesh = { vertices: frozen.vertices, triangles: frozen.triangles };
    const geo = buildBeardGeometry(m, params, mirrorMap(m));
    const h = width / frozen.aspect;
    const M = frozen.mvp;
    const project = (p: Vec3) => {
      const x = M[0]! * p[0] + M[4]! * p[1] + M[8]! * p[2] + M[12]!;
      const y = M[1]! * p[0] + M[5]! * p[1] + M[9]! * p[2] + M[13]!;
      const w = M[3]! * p[0] + M[7]! * p[1] + M[11]! * p[2] + M[15]! || 1;
      return { u: ((x / w + 1) / 2) * width, v: ((1 - y / w) / 2) * h };
    };
    const dots = [...resolveAll(m, geo.cheekLine), ...resolveAll(m, geo.neckLine)].filter((_, k) => k % 2 === 0).map(project);
    const spots: HandleSpot[] = (Object.keys(geo.handles) as HandleKey[]).map(key => {
      const q = project(geo.handles[key]);
      return { key, u: q.u, v: q.v, side: q.u >= width / 2 ? 1 : -1 };
    });
    const a = project(geo.handles.cheekEnd);
    const b = project([geo.handles.cheekEnd[0], geo.handles.cheekEnd[1] + 0.01, geo.handles.cheekEnd[2]]);
    return { h, dots, spots, pxPerM: Math.max(200, Math.hypot(a.u - b.u, a.v - b.v) * 100) };
  }, [frozen, params, width]);

  const changeParams = useCallback((p: BeardParams, done: boolean) => {
    setParams(p);
    if (done) saveParams(p);
  }, []);

  if (frozen && still) {
    return (
      <View style={styles.root}>
        <View style={{ width, height: still.h }}>
          <View pointerEvents="none">
            <Image source={{ uri: frozen.uri }} style={{ width, height: still.h }} />
            {still.dots.map((d, i) => (
              <View key={i} style={[styles.stillDot, { left: d.u - 2.5, top: d.v - 2.5 }]} />
            ))}
          </View>
          <BeardHandles spots={still.spots} pxPerM={still.pxPerM} params={params} onChange={changeParams} />
        </View>
        <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
          <Text style={styles.text}>{translate(TranslationKeys.live_frozen_hint)}</Text>
          <LookChips params={params} onPick={pickLook} />
          <Pressable style={[styles.btn, styles.primary]} onPress={() => setFrozen(null)}>
            <Text style={styles.btnText}>{translate(TranslationKeys.live_resume)}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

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
        <LookChips params={params} onPick={pickLook} />
        <View style={styles.row}>
          {nativeBuild >= 11 && (
            <Pressable style={[styles.btn, styles.primary, styles.half]} onPress={freeze} disabled={!tracked}>
              <Text style={styles.btnText}>{translate(TranslationKeys.live_freeze)}</Text>
            </Pressable>
          )}
          <Pressable style={[styles.btn, styles.half]} onPress={() => setShowZones(!showZones)}>
            <Text style={styles.btnText}>{translate(showZones ? TranslationKeys.live_zones_off : TranslationKeys.live_zones_on)}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: 'rgba(14,17,22,0.85)' },
  text: { color: '#e8ecf1', fontSize: 17, lineHeight: 23, fontWeight: '600' },
  legend: { flexDirection: 'row', alignItems: 'center', marginTop: 8, flexWrap: 'wrap' },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: 6 },
  stillDot: { position: 'absolute', width: 5, height: 5, borderRadius: 2.5, backgroundColor: '#ffd700' },
  small: { color: '#8b95a3', fontSize: 13 },
  row: { flexDirection: 'row', gap: 8 },
  half: { flex: 1 },
  btn: { backgroundColor: '#262d37', borderRadius: 10, paddingVertical: 12, alignItems: 'center', marginTop: 12 },
  primary: { backgroundColor: '#4da3ff' },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
