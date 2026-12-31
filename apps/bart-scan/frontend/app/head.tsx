import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Image, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

import BeardHandles, { type HandleKey, type HandleSpot } from '../components/BeardHandles';
import LookChips from '../components/LookChips';
import {
  DEFAULT_BEARD_PARAMS,
  buildBeardGeometry,
  featureEdges,
  mirrorMap,
  parseObj,
  resolveAll,
  vertex,
  withNeck,
  type BeardParams,
  type Mesh,
  type Vec3,
} from '../components/beardGeometry';
import { cachedCloud, cloudFromPly, loadSavedCloud, setCachedCloud, type Cloud } from '../components/cloud';
import { averageMeshes, loadHead, loadParams, loadPhotos, saveHead, saveParams, savePhotos, type PhotoPose } from '../components/headStore';
import { meshCenter, projector, renderHead, type View3D } from '../components/softRender';
import { useScreenFocused } from '../components/useScreenFocused';
import { FaceDepthScanView, type FaceDepthScanViewRef } from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/**
 * My beard: the scanned head (colored point cloud when a head scan exists, else the face mesh), looks to
 * try out, the beard lines with drag handles, and reference photos with the head laid over them.
 * Plain JavaScript: ships with OTA updates and also runs in the web export.
 */
type Mode = 'view' | 'photo';
type PoseTool = 'rotate' | 'move' | 'scale';

const RENDER_SIZE = 320;
const LINE_COLOR: [number, number, number] = [255, 215, 0];
const ZONE_COLOR: [number, number, number] = [235, 80, 80];

/** Keep only head and upper neck (no shoulders, no stray points) and every step-th point. */
function headOnly(c: Cloud, step: number): Cloud {
  const total = Math.floor(c.pos.length / 3);
  const pos = new Float32Array(total * 3);
  const col = new Uint8Array(total * 3);
  const s = { k: 0, n: 0 };
  while (s.k < total) {
    const o = s.k * 3;
    const x = c.pos[o]!, y = c.pos[o + 1]!, z = c.pos[o + 2]!;
    if (Math.abs(x) < 0.105 && y > -0.15 && y < 0.16 && z > -0.13 && z < 0.12) {
      pos.set(c.pos.subarray(o, o + 3), s.n * 3);
      col.set(c.col.subarray(o, o + 3), s.n * 3);
      s.n += 1;
    }
    s.k += step;
  }
  return { pos: pos.slice(0, s.n * 3), col: col.slice(0, s.n * 3) };
}

export default function HeadScreen() {
  const { width } = useWindowDimensions();
  const size = Math.min(width - 24, 520);
  const focused = useScreenFocused();
  const [head, setHead] = useState<Mesh | null>(() => loadHead());
  const [cloud, setCloud] = useState<Cloud | null>(() => cachedCloud());
  const [params, setParams] = useState<BeardParams>(() => loadParams());
  const [mode, setMode] = useState<Mode>('view');
  const [tool, setTool] = useState<PoseTool>('rotate');
  const [view, setView] = useState<View3D>({ yaw: 15, pitch: -5, roll: 0, scale: RENDER_SIZE / 0.3, dx: 0, dy: 0 });
  const [moving, setMoving] = useState(false);
  const [showScan, setShowScan] = useState(true);
  const [photos, setPhotos] = useState<PhotoPose[]>(() => loadPhotos());
  const [photoIdx, setPhotoIdx] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const scanRef = useRef<FaceDepthScanViewRef>(null);

  useEffect(() => {
    if (!focused) return;
    setParams(loadParams());
    loadSavedCloud(120000).then(c => setCloud(c));
  }, [focused]);

  const geometry = useMemo(() => (head ? buildBeardGeometry(head, params, mirrorMap(head)) : null), [head, params]);
  const displayMesh = useMemo(() => (head ? withNeck(head, params) : null), [head, params]);
  const center = useMemo(() => (head ? meshCenter(head) : ([0, 0, 0] as Vec3)), [head]);
  const fullCloud = useMemo(() => (cloud ? headOnly(cloud, 1) : null), [cloud]);
  const lightCloud = useMemo(() => (cloud ? headOnly(cloud, 6) : null), [cloud]);

  const photo = mode === 'photo' ? photos[photoIdx] : undefined;
  const k = size / RENDER_SIZE;
  const activeView: View3D = photo
    ? { yaw: photo.yaw, pitch: photo.pitch, roll: photo.roll, scale: photo.scale, dx: photo.dx, dy: photo.dy }
    : { ...view, scale: view.scale * k, dx: view.dx * k, dy: view.dy * k };
  const project = useMemo(
    () => projector(activeView, center, size),
    [activeView.yaw, activeView.pitch, activeView.roll, activeView.scale, activeView.dx, activeView.dy, center, size],
  );

  const imageUri = useMemo(() => {
    if (!displayMesh || !geometry || mode !== 'view' || !head) return null;
    const useCloud = showScan ? (moving ? lightCloud : fullCloud) : null;
    return renderHead(
      displayMesh,
      view,
      RENDER_SIZE,
      [
        ...(useCloud
          ? []
          : [
              { pts: resolveAll(head, geometry.cheekZone), color: ZONE_COLOR, radius: 1 },
              { pts: resolveAll(head, geometry.neckZone), color: ZONE_COLOR, radius: 1 },
            ]),
        { pts: resolveAll(head, geometry.cheekLine), color: LINE_COLOR, radius: 1 },
        { pts: resolveAll(head, geometry.neckLine), color: LINE_COLOR, radius: 1 },
      ],
      { center, cloud: useCloud },
    );
  }, [displayMesh, geometry, view, mode, head, center, fullCloud, lightCloud, moving, showScan]);

  const photoDots = useMemo(() => {
    if (mode !== 'photo' || !head || !geometry) return [];
    const dots: { u: number; v: number; c: string; r: number }[] = [];
    featureEdges(head).forEach(([a, b]) => {
      const pa = project(vertex(head, a));
      const pb = project(vertex(head, b));
      const n = Math.max(1, Math.round(Math.hypot(pb.u - pa.u, pb.v - pa.v) / 6));
      Array.from({ length: n }, (_, j) => j / n).forEach(t => {
        dots.push({ u: pa.u + (pb.u - pa.u) * t, v: pa.v + (pb.v - pa.v) * t, c: 'rgba(120,200,255,0.8)', r: 1.5 });
      });
    });
    [...resolveAll(head, geometry.cheekLine), ...resolveAll(head, geometry.neckLine)]
      .filter((_, j) => j % 2 === 0)
      .forEach(p => {
        const q = project(p);
        dots.push({ u: q.u, v: q.v, c: '#ffd700', r: 2.5 });
      });
    return dots;
  }, [mode, head, geometry, project]);

  // The gesture handler is created once and reads the latest state through a ref. Creating it again on
  // every render made the head jump back on the iPhone.
  const live = useRef({ view, photo, tool, photoIdx });
  live.current = { view, photo, tool, photoIdx };
  const pan = useRef(
    (() => {
      const start: { view: View3D; photo: PhotoPose | undefined } = { view: live.current.view, photo: undefined };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.view = live.current.view;
          start.photo = live.current.photo;
          setMoving(true);
        },
        onPanResponderMove: (_, g) => {
          const p0 = start.photo;
          if (p0) {
            const t = live.current.tool;
            const next =
              t === 'move'
                ? { ...p0, dx: p0.dx + g.dx, dy: p0.dy + g.dy }
                : t === 'scale'
                  ? { ...p0, scale: Math.max(100, p0.scale * (1 - g.dy / 300)), roll: p0.roll + g.dx / 4 }
                  : { ...p0, yaw: p0.yaw + g.dx / 3, pitch: Math.max(-80, Math.min(80, p0.pitch - g.dy / 3)) };
            setPhotos(list => list.map((p, i) => (i === live.current.photoIdx ? next : p)));
          } else {
            setView({ ...start.view, yaw: start.view.yaw + g.dx / 3, pitch: Math.max(-80, Math.min(80, start.view.pitch - g.dy / 3)) });
          }
        },
        onPanResponderRelease: () => {
          setMoving(false);
          setPhotos(list => {
            savePhotos(list);
            return list;
          });
        },
        onPanResponderTerminate: () => setMoving(false),
      });
    })(),
  ).current;

  const spots = useMemo<HandleSpot[]>(() => {
    if (!geometry) return [];
    return (Object.keys(geometry.handles) as HandleKey[]).map(key => {
      const q = project(geometry.handles[key]);
      return { key, u: q.u, v: q.v, side: q.u >= size / 2 ? 1 : -1 };
    });
  }, [geometry, project, size]);

  const changeParams = useCallback((p: BeardParams, done: boolean) => {
    setParams(p);
    if (done) saveParams(p);
  }, []);

  const captureHead = useCallback(async () => {
    setCapturing(true);
    setMessage(translate(TranslationKeys.head_capturing));
    const meshes: Mesh[] = [];
    await Array.from({ length: 12 }).reduce<Promise<void>>(
      prev =>
        prev.then(
          () =>
            new Promise<void>(resolve => {
              setTimeout(() => {
                scanRef.current
                  ?.getFaceMesh()
                  .then(m => meshes.push({ vertices: m.vertices, triangles: m.triangles }))
                  .catch(() => undefined)
                  .finally(resolve);
              }, 120);
            }),
        ),
      Promise.resolve(),
    );
    const avg = averageMeshes(meshes);
    setCapturing(false);
    if (!avg) {
      setMessage(translate(TranslationKeys.no_face));
      return;
    }
    saveHead(avg);
    setHead(avg);
    setMessage(translate(TranslationKeys.head_saved));
  }, []);

  // Web only: load the files of a head scan (gesicht_mesh.obj and kopf_punkte.ply)
  const importFiles = useCallback(() => {
    if (Platform.OS !== 'web') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.obj,.ply';
    input.multiple = true;
    input.onchange = () => {
      Array.from(input.files ?? []).forEach(file => {
        if (file.name.toLowerCase().endsWith('.ply')) {
          file.arrayBuffer().then(buf => {
            const c = cloudFromPly(buf, 120000);
            setCachedCloud(c);
            setCloud(c);
          });
          return;
        }
        file.text().then(text => {
          const m = parseObj(text);
          if (!m) {
            setMessage(translate(TranslationKeys.head_import_failed));
            return;
          }
          saveHead(m);
          setHead(m);
          setMessage(translate(TranslationKeys.head_saved));
        });
      });
    };
    input.click();
  }, []);

  const addPhoto = useCallback(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    const asset = r.canceled ? undefined : r.assets[0];
    if (!asset) return;
    setPhotos(list => {
      const next = [...list, { uri: asset.uri, yaw: 0, pitch: 0, roll: 0, scale: size / 0.24, dx: 0, dy: 0 }];
      savePhotos(next);
      setPhotoIdx(next.length - 1);
      return next;
    });
    setMode('photo');
  }, [size]);

  const removePhoto = useCallback(() => {
    setPhotos(list => {
      const next = list.filter((_, i) => i !== photoIdx);
      savePhotos(next);
      setPhotoIdx(Math.max(0, photoIdx - 1));
      if (next.length === 0) setMode('view');
      return next;
    });
  }, [photoIdx]);

  if (!head || capturing) {
    return (
      <View style={styles.root}>
        {Platform.OS === 'ios' && focused && <FaceDepthScanView ref={scanRef} mode="overlay" depthPreview="off" style={styles.capture} />}
        <View style={styles.panel}>
          <Text style={styles.text}>{translate(TranslationKeys.head_none)}</Text>
          {message && <Text style={styles.small}>{message}</Text>}
          {Platform.OS === 'ios' && <Btn label={translate(TranslationKeys.head_capture)} onPress={captureHead} disabled={capturing} />}
          {Platform.OS === 'web' && <Btn label={translate(TranslationKeys.head_import_files)} onPress={importFiles} />}
        </View>
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 12, paddingBottom: 40 }} scrollEnabled={!moving}>
      <View style={styles.tabs}>
        <Tab label={translate(TranslationKeys.head_tab_view)} active={mode === 'view'} onPress={() => setMode('view')} />
        <Tab label={translate(TranslationKeys.head_tab_photos)} active={mode === 'photo'} onPress={() => (photos.length ? setMode('photo') : addPhoto())} />
      </View>
      <LookChips
        params={params}
        onPick={p => {
          setParams(p);
          saveParams(p);
        }}
      />

      <View style={[styles.stage, { width: size, height: size }]} {...pan.panHandlers}>
        {mode === 'view' && imageUri && (
          <View pointerEvents="none">
            <Image source={{ uri: imageUri }} style={{ width: size, height: size }} />
          </View>
        )}
        {mode === 'photo' && photo && (
          <View pointerEvents="none">
            <Image source={{ uri: photo.uri }} style={{ width: size, height: size }} resizeMode="cover" />
            {photoDots.map((d, i) => (
              <View key={i} style={[styles.dot, { left: d.u - d.r, top: d.v - d.r, width: d.r * 2, height: d.r * 2, backgroundColor: d.c }]} />
            ))}
          </View>
        )}
        <BeardHandles spots={spots} pxPerM={activeView.scale} params={params} onChange={changeParams} />
      </View>

      <Text style={styles.small}>
        {translate(mode === 'photo' ? TranslationKeys.head_photo_hint : cloud ? TranslationKeys.head_view_hint : TranslationKeys.head_no_scan_hint)}
      </Text>

      {mode === 'view' && cloud && (
        <Btn label={translate(showScan ? TranslationKeys.head_show_mesh : TranslationKeys.head_show_scan)} onPress={() => setShowScan(!showScan)} secondary />
      )}

      {mode === 'photo' && (
        <>
          <View style={styles.tabs}>
            <Tab label={translate(TranslationKeys.head_tool_rotate)} active={tool === 'rotate'} onPress={() => setTool('rotate')} />
            <Tab label={translate(TranslationKeys.head_tool_move)} active={tool === 'move'} onPress={() => setTool('move')} />
            <Tab label={translate(TranslationKeys.head_tool_scale)} active={tool === 'scale'} onPress={() => setTool('scale')} />
          </View>
          <View style={styles.row}>
            <Btn label="‹" onPress={() => setPhotoIdx(Math.max(0, photoIdx - 1))} secondary small />
            <Text style={styles.text}>{photos.length ? `${photoIdx + 1}/${photos.length}` : ''}</Text>
            <Btn label="›" onPress={() => setPhotoIdx(Math.min(photos.length - 1, photoIdx + 1))} secondary small />
          </View>
          <Btn label={translate(TranslationKeys.head_photo_add)} onPress={addPhoto} />
          {photo && <Btn label={translate(TranslationKeys.head_photo_remove)} onPress={removePhoto} secondary />}
        </>
      )}

      <Btn label={translate(TranslationKeys.head_reset_lines)} onPress={() => changeParams(DEFAULT_BEARD_PARAMS, true)} secondary />
      {Platform.OS === 'ios' && (
        <Btn
          label={translate(TranslationKeys.head_recapture)}
          onPress={() => {
            setHead(null);
            setMessage(null);
          }}
          secondary
        />
      )}
      {Platform.OS === 'web' && <Btn label={translate(TranslationKeys.head_import_files)} onPress={importFiles} secondary />}
      {message && <Text style={styles.small}>{message}</Text>}
    </ScrollView>
  );
}

function Tab(props: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={props.onPress} style={[styles.tab, props.active && styles.tabActive]}>
      <Text style={styles.tabText}>{props.label}</Text>
    </Pressable>
  );
}

function Btn(props: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean; small?: boolean }) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        styles.btn,
        props.secondary && { backgroundColor: '#262d37' },
        props.small && { paddingHorizontal: 18, marginTop: 0 },
        (pressed || props.disabled) && { opacity: 0.5 },
      ]}
    >
      <Text style={styles.btnText}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e1116' },
  capture: { flex: 1 },
  panel: { padding: 16, backgroundColor: 'rgba(14,17,22,0.95)' },
  stage: { alignSelf: 'center', overflow: 'hidden', borderRadius: 12, backgroundColor: '#12161c', marginTop: 10, userSelect: 'none' },
  dot: { position: 'absolute', borderRadius: 3 },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#1c222b', alignItems: 'center' },
  tabActive: { backgroundColor: '#4da3ff' },
  tabText: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  text: { color: '#e8ecf1', fontSize: 15, lineHeight: 21 },
  small: { color: '#8b95a3', fontSize: 13, marginTop: 6 },
  btn: { backgroundColor: '#4da3ff', borderRadius: 10, paddingVertical: 13, alignItems: 'center', marginTop: 10 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
