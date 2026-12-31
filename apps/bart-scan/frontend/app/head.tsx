import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type GestureResponderEvent,
  type PanResponderGestureState,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';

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
import {
  averageMeshes,
  loadHead,
  loadParams,
  loadPhotos,
  saveHead,
  saveParams,
  savePhotos,
  type PhotoPose,
} from '../components/headStore';
import { meshCenter, projector, renderHead, type View3D } from '../components/softRender';
import { useScreenFocused } from '../components/useScreenFocused';
import { FaceDepthScanView, type FaceDepthScanViewRef } from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

/**
 * My head: the virtual head (face mesh from the live camera), the beard lines on it, reference photos with
 * the head laid over them, and handles to move the lines. Plain JavaScript, so it ships with OTA updates
 * and also runs in the web export.
 */
type Mode = 'view' | 'photo';
type PoseTool = 'rotate' | 'move' | 'scale';
type HandleKey = 'cheekStart' | 'cheekEnd' | 'neckChin' | 'neckJaw';

const RENDER_SIZE = 320;
const LINE_COLOR: [number, number, number] = [255, 215, 0];
const ZONE_COLOR: [number, number, number] = [235, 80, 80];
const HANDLE_PARAM: Record<HandleKey, { dy: keyof BeardParams; dx?: keyof BeardParams }> = {
  cheekStart: { dy: 'cheekStartDownMM' },
  cheekEnd: { dy: 'cheekEndDownMM', dx: 'cheekEndOutMM' },
  neckChin: { dy: 'neckChinDownMM' },
  neckJaw: { dy: 'neckJawDownMM' },
};
const HANDLE_LABEL: Record<HandleKey, TranslationKeys> = {
  cheekStart: TranslationKeys.head_handle_cheek_start,
  cheekEnd: TranslationKeys.head_handle_cheek_end,
  neckChin: TranslationKeys.head_handle_neck_chin,
  neckJaw: TranslationKeys.head_handle_neck_jaw,
};

function defaultPhotoPose(uri: string, size: number): PhotoPose {
  return { uri, yaw: 0, pitch: 0, roll: 0, scale: size / 0.24, dx: 0, dy: 0 };
}

export default function HeadScreen() {
  const { width } = useWindowDimensions();
  const size = Math.min(width - 24, 520);
  const focused = useScreenFocused();
  const [head, setHead] = useState<Mesh | null>(() => loadHead());
  const [params, setParams] = useState<BeardParams>(() => loadParams());
  const [mode, setMode] = useState<Mode>('view');
  const [tool, setTool] = useState<PoseTool>('rotate');
  const [view, setView] = useState<View3D>({ yaw: 15, pitch: -10, roll: 0, scale: RENDER_SIZE / 0.26, dx: 0, dy: 0 });
  const [photos, setPhotos] = useState<PhotoPose[]>(() => loadPhotos());
  const [photoIdx, setPhotoIdx] = useState(0);
  const [capturing, setCapturing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [drag, setDrag] = useState<{ key: HandleKey; dx: number; dy: number } | null>(null);
  const scanRef = useRef<FaceDepthScanViewRef>(null);

  useEffect(() => {
    if (focused) setParams(loadParams());
  }, [focused]);

  const geometry = useMemo(() => (head ? buildBeardGeometry(head, params, mirrorMap(head)) : null), [head, params]);
  const displayMesh = useMemo(() => (head ? withNeck(head, params) : null), [head, params]);
  const center = useMemo(() => (head ? meshCenter(head) : ([0, 0, 0] as Vec3)), [head]);

  const photo = mode === 'photo' ? photos[photoIdx] : undefined;
  // Photo poses are stored in view pixels of the current size
  const activeView: View3D = photo
    ? { yaw: photo.yaw, pitch: photo.pitch, roll: photo.roll, scale: photo.scale, dx: photo.dx, dy: photo.dy }
    : { ...view, scale: (view.scale * size) / RENDER_SIZE, dx: (view.dx * size) / RENDER_SIZE, dy: (view.dy * size) / RENDER_SIZE };
  const project = useMemo(() => projector(activeView, center, size), [activeView.yaw, activeView.pitch, activeView.roll, activeView.scale, activeView.dx, activeView.dy, center, size]);

  const imageUri = useMemo(() => {
    if (!displayMesh || !geometry || mode !== 'view' || !head) return null;
    return renderHead(displayMesh, view, RENDER_SIZE, [
      { pts: resolveAll(head, geometry.cheekZone), color: ZONE_COLOR, radius: 1 },
      { pts: resolveAll(head, geometry.neckZone), color: ZONE_COLOR, radius: 1 },
      { pts: resolveAll(head, geometry.cheekLine), color: LINE_COLOR, radius: 1 },
      { pts: resolveAll(head, geometry.neckLine), color: LINE_COLOR, radius: 1 },
    ], undefined, center);
  }, [displayMesh, geometry, view, mode, head, center]);

  // Overlay on photos: outline, eyes and mouth of the face mesh plus the beard lines, as small dots
  const photoDots = useMemo(() => {
    if (mode !== 'photo' || !head || !geometry) return [];
    const dots: { u: number; v: number; c: string }[] = [];
    featureEdges(head).forEach(([a, b]) => {
      const pa = project(vertex(head, a));
      const pb = project(vertex(head, b));
      const n = Math.max(1, Math.round(Math.hypot(pb.u - pa.u, pb.v - pa.v) / 5));
      Array.from({ length: n }, (_, k) => k / n).forEach(t => {
        dots.push({ u: pa.u + (pb.u - pa.u) * t, v: pa.v + (pb.v - pa.v) * t, c: 'rgba(120,200,255,0.85)' });
      });
    });
    [...resolveAll(head, geometry.cheekLine), ...resolveAll(head, geometry.neckLine)]
      .filter((_, k) => k % 2 === 0)
      .forEach(p => {
        const q = project(p);
        dots.push({ u: q.u, v: q.v, c: '#ffd700' });
      });
    return dots;
  }, [mode, head, geometry, project]);

  const updatePhoto = useCallback(
    (fn: (p: PhotoPose) => PhotoPose) => {
      setPhotos(list => {
        const next = list.map((p, i) => (i === photoIdx ? fn(p) : p));
        savePhotos(next);
        return next;
      });
    },
    [photoIdx],
  );

  // One finger on the picture: rotate the head (or move / scale it on a photo)
  const start = useRef({ view, photo: photo ?? null });
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderGrant: () => {
          start.current = { view, photo: photo ?? null };
        },
        onPanResponderMove: (_: GestureResponderEvent, g: PanResponderGestureState) => {
          const s = start.current;
          if (s.photo) {
            const p0 = s.photo;
            updatePhoto(() => {
              if (tool === 'move') return { ...p0, dx: p0.dx + g.dx, dy: p0.dy + g.dy };
              if (tool === 'scale') return { ...p0, scale: Math.max(100, p0.scale * (1 - g.dy / 300)), roll: p0.roll + g.dx / 4 };
              return { ...p0, yaw: p0.yaw + g.dx / 3, pitch: Math.max(-80, Math.min(80, p0.pitch - g.dy / 3)) };
            });
          } else {
            setView({ ...s.view, yaw: s.view.yaw + g.dx / 3, pitch: Math.max(-80, Math.min(80, s.view.pitch - g.dy / 3)) });
          }
        },
      }),
    [view, photo, tool, updatePhoto],
  );

  // Handles: drag up or down to move the line, the cheek end also sideways
  const handlePan = useCallback(
    (key: HandleKey, side: number) =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderMove: (_, g) => setDrag({ key, dx: g.dx, dy: g.dy }),
        onPanResponderRelease: (_, g) => {
          const mmPerPx = 1000 / activeView.scale;
          const map = HANDLE_PARAM[key];
          const next = { ...params, [map.dy]: Math.round((params[map.dy] + g.dy * mmPerPx) * 2) / 2 };
          const out = map.dx;
          if (out) next[out] = Math.round((params[out] + g.dx * mmPerPx * side) * 2) / 2;
          setParams(next);
          saveParams(next);
          setDrag(null);
        },
        onPanResponderTerminate: () => setDrag(null),
      }),
    [params, activeView.scale],
  );

  const handles = useMemo(() => {
    if (!geometry) return [];
    return (Object.keys(geometry.handles) as HandleKey[]).map(key => {
      const q = project(geometry.handles[key]);
      const side = q.u >= size / 2 ? 1 : -1;
      return { key, u: q.u, v: q.v, side, responder: handlePan(key, side) };
    });
  }, [geometry, project, size, handlePan]);

  const captureHead = useCallback(async () => {
    setCapturing(true);
    setMessage(translate(TranslationKeys.head_capturing));
    const meshes: Mesh[] = [];
    await Array.from({ length: 12 }, (_, k) => k).reduce(
      (prev) =>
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

  const importObj = useCallback(() => {
    if (Platform.OS !== 'web') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.obj';
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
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
    };
    input.click();
  }, []);

  const addPhoto = useCallback(async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    const asset = r.canceled ? undefined : r.assets[0];
    if (!asset) return;
    setPhotos(list => {
      const next = [...list, defaultPhotoPose(asset.uri, size)];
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

  const resetLines = useCallback(() => {
    setParams(DEFAULT_BEARD_PARAMS);
    saveParams(DEFAULT_BEARD_PARAMS);
  }, []);

  // No head yet: capture it with the camera (iPhone) or import an OBJ file (web)
  if (!head || capturing) {
    return (
      <View style={styles.root}>
        {Platform.OS === 'ios' && focused && (
          <FaceDepthScanView ref={scanRef} mode="overlay" depthPreview="off" style={styles.capture} />
        )}
        <View style={styles.panel}>
          <Text style={styles.text}>{translate(TranslationKeys.head_none)}</Text>
          {message && <Text style={styles.small}>{message}</Text>}
          {Platform.OS === 'ios' && <Btn label={translate(TranslationKeys.head_capture)} onPress={captureHead} disabled={capturing} />}
          {Platform.OS === 'web' && <Btn label={translate(TranslationKeys.head_import_obj)} onPress={importObj} />}
        </View>
      </View>
    );
  }

  const dragged = drag ? handles.find(h => h.key === drag.key) : undefined;

  return (
    <ScrollView style={styles.root} contentContainerStyle={{ padding: 12, paddingBottom: 40 }}>
      <View style={styles.tabs}>
        <Tab label={translate(TranslationKeys.head_tab_view)} active={mode === 'view'} onPress={() => setMode('view')} />
        <Tab
          label={translate(TranslationKeys.head_tab_photos)}
          active={mode === 'photo'}
          onPress={() => (photos.length ? setMode('photo') : addPhoto())}
        />
      </View>

      <View style={[styles.stage, { width: size, height: size }]} {...pan.panHandlers}>
        {mode === 'view' && imageUri && (
          <View pointerEvents="none">
            <Image source={{ uri: imageUri }} style={{ width: size, height: size }} />
          </View>
        )}
        {mode === 'photo' && photo && (
          <>
            <View pointerEvents="none">
              <Image source={{ uri: photo.uri }} style={{ width: size, height: size }} resizeMode="cover" />
            </View>
            {photoDots.map((d, i) => (
              <View key={i} pointerEvents="none" style={[styles.dot, { left: d.u - 1.5, top: d.v - 1.5, backgroundColor: d.c }]} />
            ))}
          </>
        )}
        {handles.map(h => (
          <View
            key={h.key}
            {...h.responder.panHandlers}
            style={[
              styles.handle,
              {
                left: h.u - 14 + (drag?.key === h.key ? drag.dx : 0),
                top: h.v - 14 + (drag?.key === h.key ? drag.dy : 0),
              },
            ]}
          />
        ))}
      </View>

      <Text style={styles.small}>
        {dragged ? translate(HANDLE_LABEL[dragged.key]) : translate(mode === 'photo' ? TranslationKeys.head_photo_hint : TranslationKeys.head_view_hint)}
      </Text>

      {mode === 'photo' && (
        <>
          <View style={styles.tabs}>
            <Tab label={translate(TranslationKeys.head_tool_rotate)} active={tool === 'rotate'} onPress={() => setTool('rotate')} />
            <Tab label={translate(TranslationKeys.head_tool_move)} active={tool === 'move'} onPress={() => setTool('move')} />
            <Tab label={translate(TranslationKeys.head_tool_scale)} active={tool === 'scale'} onPress={() => setTool('scale')} />
          </View>
          <View style={styles.row}>
            <Btn label="‹" onPress={() => setPhotoIdx(Math.max(0, photoIdx - 1))} secondary small />
            <Text style={styles.text}>
              {photos.length ? `${photoIdx + 1}/${photos.length}` : ''}
            </Text>
            <Btn label="›" onPress={() => setPhotoIdx(Math.min(photos.length - 1, photoIdx + 1))} secondary small />
          </View>
          <Btn label={translate(TranslationKeys.head_photo_add)} onPress={addPhoto} />
          {photo && <Btn label={translate(TranslationKeys.head_photo_remove)} onPress={removePhoto} secondary />}
        </>
      )}

      <Text style={styles.section}>{translate(TranslationKeys.head_params)}</Text>
      {(Object.keys(HANDLE_PARAM) as HandleKey[]).map(key => (
        <Text key={key} style={styles.small}>
          {translate(HANDLE_LABEL[key])}: {params[HANDLE_PARAM[key].dy]} mm
        </Text>
      ))}
      <Btn label={translate(TranslationKeys.head_reset_lines)} onPress={resetLines} secondary />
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
      {Platform.OS === 'web' && <Btn label={translate(TranslationKeys.head_import_obj)} onPress={importObj} secondary />}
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
  stage: { alignSelf: 'center', overflow: 'hidden', borderRadius: 12, backgroundColor: '#12161c', marginTop: 8, userSelect: 'none' },
  dot: { position: 'absolute', width: 3, height: 3, borderRadius: 1.5 },
  handle: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 3,
    borderColor: '#ffd700',
    backgroundColor: 'rgba(255,215,0,0.25)',
  },
  tabs: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tab: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#1c222b', alignItems: 'center' },
  tabActive: { backgroundColor: '#4da3ff' },
  tabText: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 10 },
  text: { color: '#e8ecf1', fontSize: 15, lineHeight: 21 },
  small: { color: '#8b95a3', fontSize: 13, marginTop: 6 },
  section: { color: '#e8ecf1', fontSize: 16, fontWeight: '700', marginTop: 16 },
  btn: { backgroundColor: '#4da3ff', borderRadius: 10, paddingVertical: 13, alignItems: 'center', marginTop: 10 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 15 },
});
