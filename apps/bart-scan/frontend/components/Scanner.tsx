import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, Share } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';

import { addRecording, loadRecordings, saveHead, type Recording } from './headStore';

import FaceDepthScanModule, {
  FaceDepthScanView,
  type FaceDepthScanViewRef,
  type FinishResult,
  type RecordingResult,
  type PoseEvent,
} from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';
import { HEAD_SECONDS, RECORDING_SECONDS, SCAN_CONFIG, headPathAt } from './scanConfig';

type Pose = { id: string; text: TranslationKeys; yaw: number; pitch: number };

// Gleiche Posen wie auf der Web-Scan-Seite. Auf dem Gerät geprüft (Rückmeldung vom 31.12.2026):
// yaw > 0 heißt Kopf nach rechts gedreht (aus Sicht der Person), pitch > 0 heißt Kinn hoch.
// One round instead of jumping between left and right: front, right, up over the top, left, back.
const POSES: Pose[] = [
  { id: 'frontal', text: TranslationKeys.pose_frontal, yaw: 0, pitch: 0 },
  { id: 'seite_a_30', text: TranslationKeys.pose_side_a_small, yaw: 25, pitch: 0 },
  { id: 'seite_a_50', text: TranslationKeys.pose_side_a_large, yaw: 48, pitch: 0 },
  { id: 'kinn_hoch_a', text: TranslationKeys.pose_chin_up_a, yaw: 32, pitch: 18 },
  { id: 'kinn_hoch', text: TranslationKeys.pose_chin_up, yaw: 0, pitch: 22 },
  { id: 'kinn_hoch_b', text: TranslationKeys.pose_chin_up_b, yaw: -32, pitch: 18 },
  { id: 'seite_b_50', text: TranslationKeys.pose_side_b_large, yaw: -48, pitch: 0 },
  { id: 'seite_b_30', text: TranslationKeys.pose_side_b_small, yaw: -25, pitch: 0 },
];
const FRAMES_PER_POSE = 2;
const TOL = 7;
const HOLD_MS = 600;

type Phase = 'intro' | 'scan' | 'saving' | 'done' | 'record' | 'head' | 'recorded';
const REC_SECONDS = RECORDING_SECONDS;

export default function Scanner(props: { debug?: boolean }) {
  const debugMode = props.debug === true;
  const [recordings, setRecordings] = useState<Recording[]>(() => loadRecordings());
  const keep = (kind: Recording['kind'], files: string[], frames: number, bytes: number) => setRecordings(addRecording({ kind, files, frames, bytes, at: Date.now() }));
  const insets = { top: 0, bottom: useSafeAreaInsets().bottom };
  const ref = useRef<FaceDepthScanViewRef>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [pose, setPose] = useState<PoseEvent>({ tracked: false });
  const [poseIdx, setPoseIdx] = useState(0);
  const [shots, setShots] = useState(0);
  const [result, setResult] = useState<FinishResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debug, setDebug] = useState<string | null>(null);
  const [depthPreview, setDepthPreview] = useState<'small' | 'large' | 'off'>(props.debug ? 'small' : 'off');
  // Expert tools (depth preview, near and far, raw recordings, debug line) stay out of the normal flow
  const [expert, setExpert] = useState(props.debug === true);
  const [range, setRange] = useState<[number, number]>([20, 80]);
  const [rec, setRec] = useState<{ elapsed: number; frames: number } | null>(null);
  const [recResult, setRecResult] = useState<RecordingResult | null>(null);
  const [headT, setHeadT] = useState(-1);
  const holdSince = useRef(0);
  const busy = useRef(false);

  const supported = FaceDepthScanModule?.isSupported() ?? false;
  const target = POSES[Math.min(poseIdx, POSES.length - 1)];

  const okYaw = pose.tracked && Math.abs(pose.yaw - target.yaw) < TOL;
  // Bei "Kinn hoch" ist etwas mehr Spielraum erlaubt, das Halten ist dort schwerer.
  const okPitch = pose.tracked && Math.abs(pose.pitch - target.pitch) < (target.pitch === 0 ? TOL : TOL + 6);
  const ok = okYaw && okPitch;

  const finish = useCallback(async () => {
    setPhase('saving');
    try {
      const r = await ref.current!.finish();
      setResult(r);
      keep('scan', r.files, POSES.length * FRAMES_PER_POSE, 0);
      setPhase('done');
    } catch (e) {
      setError(String(e));
      setPhase('done');
    }
  }, []);

  // Automatische Aufnahme, sobald die Pose stimmt und kurz gehalten wird
  useEffect(() => {
    if (phase !== 'scan' || !ok || busy.current) {
      if (!ok) holdSince.current = 0;
      return;
    }
    const now = Date.now();
    if (!holdSince.current) {
      holdSince.current = now;
      return;
    }
    if (now - holdSince.current < HOLD_MS) return;
    busy.current = true;
    ref.current
      ?.capture(target.id)
      .then(() => {
        if (poseIdx === 0 && shots === 0) {
          // The frontal face mesh becomes the virtual head for "My beard"
          ref.current
            ?.getFaceMesh()
            .then(m => saveHead({ vertices: m.vertices, triangles: m.triangles }))
            .catch(() => undefined);
        }
        const n = shots + 1;
        if (n >= FRAMES_PER_POSE) {
          setShots(0);
          holdSince.current = 0;
          if (poseIdx + 1 >= POSES.length) {
            setPoseIdx(POSES.length);
            finish();
          } else setPoseIdx(poseIdx + 1);
        } else {
          setShots(n);
          holdSince.current = Date.now() + 250;
        }
      })
      .catch(() => {
        // Kein frisches Tiefenbild: beim nächsten Pose-Update erneut versuchen
      })
      .finally(() => {
        busy.current = false;
      });
  }, [pose, phase, ok, target.id, shots, poseIdx, finish]);

  // Tiefen Aufnahme starten, sobald die Kameraansicht da ist
  useEffect(() => {
    if (phase !== 'record') {
      return;
    }
    const timer = setTimeout(() => {
      ref.current
        ?.startRecording(REC_SECONDS)
        .then(r => {
          setRecResult(r);
          keep('recording', r.files, r.frames, r.bytes);
          setPhase('recorded');
        })
        .catch(e => {
          setError(String(e));
          setPhase('intro');
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [phase]);

  // Geführte Kopfaufnahme: der Ring fährt den Pfad ab, die Aufnahme läuft dabei mit
  useEffect(() => {
    if (phase !== 'head') {
      return;
    }
    const begin = { at: 0 };
    const timer = setTimeout(() => {
      begin.at = Date.now();
      ref.current
        ?.startRecording(HEAD_SECONDS)
        .then(r => {
          setRecResult(r);
          keep('recording', r.files, r.frames, r.bytes);
          setPhase('recorded');
        })
        .catch(e => {
          setError(String(e));
          setPhase('intro');
        });
    }, 1500);
    const tick = setInterval(() => {
      setHeadT(begin.at ? (Date.now() - begin.at) / 1000 : -1);
    }, 50);
    return () => {
      clearTimeout(timer);
      clearInterval(tick);
    };
  }, [phase]);

  const startHead = () => {
    setError(null);
    setRec(null);
    setRecResult(null);
    setHeadT(-1);
    setDepthPreview('off');
    setPhase('head');
  };

  const headTarget: Pose = { id: 'head', text: TranslationKeys.head_follow, ...headPathAt(Math.max(0, headT)) };
  const headOkYaw = pose.tracked && Math.abs(pose.yaw - headTarget.yaw) < 12;
  const headOkPitch = pose.tracked && Math.abs(pose.pitch - headTarget.pitch) < 12;

  const startRecording = () => {
    setError(null);
    setRec(null);
    setRecResult(null);
    setDepthPreview('large');
    setPhase('record');
  };

  const stepRange = (index: 0 | 1, delta: number) => {
    const next: [number, number] = [...range];
    next[index] = Math.max(5, Math.min(200, next[index] + delta));
    if (next[1] - next[0] >= 5) {
      setRange(next);
    }
  };

  const start = async () => {
    setError(null);
    setResult(null);
    setPoseIdx(0);
    setShots(0);
    holdSince.current = 0;
    await ref.current?.reset();
    setPhase('scan');
  };

  return (
    <View style={styles.root}>
      {/* Die Kamera startet erst mit dem Scan, nicht schon beim Öffnen der App */}
      {(phase !== 'intro' || debugMode) && (
      <FaceDepthScanView
        ref={ref}
        depthPreview={depthPreview}
        depthRangeCm={range}
        scanConfig={SCAN_CONFIG}
        fallbackText={translate(TranslationKeys.only_iphone)}
        style={StyleSheet.absoluteFill}
        onPose={(e) => setPose(e.nativeEvent)}
        onStatus={(e) => {
          const ev = e.nativeEvent;
          if (ev.status === 'debug') {
            // Technische Diagnosezeile (keine Übersetzung, nur Messwerte)
            setDebug(`AR ${ev.fps} fps · depth ${ev.depthFps} fps ${ev.depthSize} · valid ${ev.depthValid}% · center ${ev.centerCm} cm · img ${ev.depthImage ? 'ok' : 'none'} · ${ev.tracking} · face ${ev.face ? 'yes' : 'no'} · light ${ev.light} · ${ev.view}/${ev.scene}`);
          } else if (ev.status === 'recording') {
            setRec({ elapsed: ev.elapsed ?? 0, frames: ev.frames ?? 0 });
          } else if (ev.status === 'running') {
            setError(null);
          } else {
            setError(ev.message ?? ev.status);
          }
        }}
      />
      )}

      <View style={[styles.top, { paddingTop: insets.top + 8 }]}>
        {phase !== 'intro' && expert && (
          <Pressable
            style={styles.depthBtn}
            onPress={() => setDepthPreview(depthPreview === 'small' ? 'large' : depthPreview === 'large' ? 'off' : 'small')}
          >
            <Text style={styles.depthBtnText}>
              {translate(depthPreview === 'small' ? TranslationKeys.depth_small : depthPreview === 'large' ? TranslationKeys.depth_large : TranslationKeys.depth_off)}
            </Text>
          </Pressable>
        )}
        <View style={styles.steps}>
          {POSES.map((p, i) => (
            <View
              key={p.id}
              style={[styles.step, i < poseIdx && styles.stepDone, i === poseIdx && phase === 'scan' && styles.stepNow]}
            />
          ))}
        </View>
      </View>

      {phase === 'head' && pose.tracked && (
        <PoseTarget
          yaw={pose.yaw}
          pitch={pose.pitch}
          distance={pose.distance}
          target={headTarget}
          okYaw={headOkYaw}
          okPitch={headOkPitch}
          hold={0}
          shots={0}
        />
      )}

      {phase === 'scan' && pose.tracked && (
        <PoseTarget
          yaw={pose.yaw}
          pitch={pose.pitch}
          distance={pose.distance}
          target={target}
          okYaw={okYaw}
          okPitch={okPitch}
          hold={holdSince.current ? Math.min(1, (Date.now() - holdSince.current) / HOLD_MS) : 0}
          shots={shots}
        />
      )}

      <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        {!supported && <Text style={styles.warn}>{translate(TranslationKeys.no_truedepth)}</Text>}
        {error && <Text style={styles.warn}>{error}</Text>}

        {phase === 'intro' && (
          <>
            <Text style={styles.text}>{translate(TranslationKeys.intro)}</Text>
            {!debugMode && <Btn label={translate(TranslationKeys.start_scan)} onPress={start} disabled={!supported} />}
            {debugMode && (
              <>
                <Text style={styles.small}>{translate(TranslationKeys.debug_intro)}</Text>
                <Btn label={translate(TranslationKeys.head_start)} onPress={startHead} disabled={!supported} />
                <Btn label={translate(TranslationKeys.rec_start)} onPress={startRecording} disabled={!supported} secondary />
              </>
            )}
            {recordings.length > 0 && <Text style={styles.listTitle}>{translate(TranslationKeys.rec_list_title)}</Text>}
            {recordings.slice(0, debugMode ? 6 : 2).map(r => (
              <View key={r.at} style={styles.listRow}>
                <Text style={styles.listText}>
                  {translate(r.kind === 'scan' ? TranslationKeys.rec_kind_scan : TranslationKeys.rec_kind_recording)}{' '}
                  {new Date(r.at).toLocaleString()} {r.bytes > 0 ? `· ${(r.bytes / 1e6).toFixed(0)} MB` : ''}
                </Text>
                <Pressable
                  style={styles.shareBtn}
                  onPress={() => (ref.current ? ref.current.share(r.files) : Share.share({ url: r.files[0] ?? '' }))}
                >
                  <Text style={styles.btnText}>{translate(TranslationKeys.share_short)}</Text>
                </Pressable>
              </View>
            ))}
          </>
        )}

        {phase === 'record' && (
          <>
            <Text style={styles.instr}>{translate(TranslationKeys.rec_hint)}</Text>
            <Text style={styles.small}>
              {translate(TranslationKeys.rec_progress, { seconds: Math.round(rec?.elapsed ?? 0), frames: rec?.frames ?? 0 })}
            </Text>
          </>
        )}

        {phase === 'head' && (
          <>
            <Text style={styles.instr}>
              {headT < 0 ? translate(TranslationKeys.head_get_ready) : translate(TranslationKeys.head_follow)}
            </Text>
            {!pose.tracked && headT >= 0 && <Text style={styles.small}>{translate(TranslationKeys.head_keep_going)}</Text>}
            <View style={styles.track}>
              <View style={[styles.trackFill, { width: `${Math.min(100, (Math.max(0, headT) / HEAD_SECONDS) * 100)}%` }]} />
            </View>
            <Text style={styles.small}>
              {translate(TranslationKeys.rec_progress, { seconds: Math.round(rec?.elapsed ?? 0), frames: rec?.frames ?? 0 })}
            </Text>
          </>
        )}

        {phase === 'recorded' && recResult && (
          <>
            <Text style={styles.text}>
              {translate(TranslationKeys.rec_done, { frames: recResult.frames, mb: (recResult.bytes / 1e6).toFixed(1) })}
            </Text>
            <Btn label={translate(TranslationKeys.share_files)} onPress={() => ref.current?.share(recResult.files)} />
            <Btn label={translate(TranslationKeys.head_start)} onPress={startHead} secondary />
            <Btn label={translate(TranslationKeys.rec_start)} onPress={startRecording} secondary />
            <Btn label={translate(TranslationKeys.start_scan)} onPress={start} secondary />
          </>
        )}

        {(phase === 'scan' || phase === 'record') && expert && depthPreview !== 'off' && (
          <View style={styles.rangeRow}>
            <Stepper label={translate(TranslationKeys.range_near, { cm: range[0] })} onMinus={() => stepRange(0, -5)} onPlus={() => stepRange(0, 5)} />
            <Stepper label={translate(TranslationKeys.range_far, { cm: range[1] })} onMinus={() => stepRange(1, -5)} onPlus={() => stepRange(1, 5)} />
          </View>
        )}

        {phase === 'scan' && (
          <>
            <Text style={styles.instr}>
              {pose.tracked
                ? `${poseIdx + 1}/${POSES.length}: ${translate(target.text)}`
                : translate(TranslationKeys.no_face)}
            </Text>
            {pose.tracked && poseIdx === 0 && <Text style={styles.small}>{translate(TranslationKeys.pose_target_hint)}</Text>}
            {pose.tracked && (
              <Text style={styles.small}>
                {translate(TranslationKeys.distance, { cm: (pose.distance * 100).toFixed(0) })}
              </Text>
            )}
          </>
        )}

        {phase === 'saving' && <Text style={styles.instr}>{translate(TranslationKeys.computing)}</Text>}

        {debug && expert && phase !== 'intro' && <Text style={styles.debug}>{debug}</Text>}

        {phase === 'done' && result && (
          <>
            <Text style={styles.instr}>{translate(TranslationKeys.scan_done)}</Text>
            <Text style={styles.small}>{translate(TranslationKeys.points_files, { points: result.points })}</Text>
            <Text style={styles.small}>{translate(TranslationKeys.profile_saved)}</Text>
            <Btn label={translate(TranslationKeys.scan_to_beard)} onPress={() => router.navigate('/head')} />
            <Btn label={translate(TranslationKeys.share_files)} onPress={() => ref.current?.share(result.files)} secondary />
            <Btn label={translate(TranslationKeys.scan_again)} onPress={start} secondary />
          </>
        )}
        {phase === 'done' && !result && <Btn label={translate(TranslationKeys.scan_again)} onPress={start} />}
      </View>
    </View>
  );
}

function Stepper(props: { label: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={styles.stepper}>
      <Pressable onPress={props.onMinus} style={styles.stepBtn}>
        <Text style={styles.btnText}>−</Text>
      </Pressable>
      <Text style={styles.stepLabel}>{props.label}</Text>
      <Pressable onPress={props.onPlus} style={styles.stepBtn}>
        <Text style={styles.btnText}>+</Text>
      </Pressable>
    </View>
  );
}

// Zielscheibe für die Kopfhaltung. Die Kamera zeigt ein Spiegelbild, darum wandert der Punkt
// beim Drehen nach rechts auch auf dem Bildschirm nach rechts und beim Kinn heben nach oben.
const PAD = 210;
const YAW_RANGE = 60;
const PITCH_RANGE = 40;

function padOffset(yaw: number, pitch: number) {
  const r = PAD / 2 - 16;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return { x: clamp(yaw / YAW_RANGE) * r, y: clamp(-pitch / PITCH_RANGE) * r };
}

function PoseTarget(props: {
  yaw: number;
  pitch: number;
  distance: number;
  target: Pose;
  okYaw: boolean;
  okPitch: boolean;
  hold: number;
  shots: number;
}) {
  const cur = padOffset(props.yaw, props.pitch);
  const tgt = padOffset(props.target.yaw, props.target.pitch);
  const ok = props.okYaw && props.okPitch;
  const hints: { icon: keyof typeof Ionicons.glyphMap; text: TranslationKeys }[] = [];
  if (!props.okYaw) {
    hints.push(
      props.target.yaw > props.yaw
        ? { icon: 'arrow-forward', text: TranslationKeys.dir_turn_right }
        : { icon: 'arrow-back', text: TranslationKeys.dir_turn_left },
    );
  }
  if (!props.okPitch) {
    hints.push(
      props.target.pitch > props.pitch
        ? { icon: 'arrow-up', text: TranslationKeys.dir_chin_up }
        : { icon: 'arrow-down', text: TranslationKeys.dir_chin_down },
    );
  }
  if (props.distance > 0.55) hints.push({ icon: 'phone-portrait-outline', text: TranslationKeys.dir_closer });
  if (props.distance > 0 && props.distance < 0.2) hints.push({ icon: 'phone-portrait-outline', text: TranslationKeys.dir_farther });
  const ringSize = 54 + props.hold * 10;
  return (
    <View pointerEvents="none" style={styles.targetWrap}>
      <View style={styles.pad}>
        <View style={styles.padCrossH} />
        <View style={styles.padCrossV} />
        <View
          style={[
            styles.ring,
            {
              width: ringSize,
              height: ringSize,
              borderRadius: ringSize / 2,
              transform: [{ translateX: tgt.x }, { translateY: tgt.y }],
            },
            ok && { borderColor: OK, backgroundColor: `rgba(60,207,122,${0.15 + props.hold * 0.45})` },
          ]}
        />
        <View
          style={[
            styles.dot,
            { transform: [{ translateX: cur.x }, { translateY: cur.y }] },
            ok && { backgroundColor: OK },
          ]}
        />
      </View>
      <View style={styles.hintBox}>
        {ok ? (
          <View style={styles.hintRow}>
            <Ionicons name="checkmark-circle" size={30} color={OK} />
            <Text style={styles.hintText}>
              {translate(TranslationKeys.dir_hold)} {props.shots > 0 ? `(${props.shots + 1}/${FRAMES_PER_POSE})` : ''}
            </Text>
          </View>
        ) : (
          hints.map(h => (
            <View key={String(h.text)} style={styles.hintRow}>
              <Ionicons name={h.icon} size={30} color="#ffb347" />
              <Text style={styles.hintText}>{translate(h.text)}</Text>
            </View>
          ))
        )}
      </View>
    </View>
  );
}

function Btn(props: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return (
    <Pressable
      onPress={props.onPress}
      disabled={props.disabled}
      style={({ pressed }) => [
        styles.btn,
        props.secondary && { backgroundColor: '#262d37' },
        (pressed || props.disabled) && { opacity: 0.5 },
      ]}
    >
      <Text style={styles.btnText}>{props.label}</Text>
    </Pressable>
  );
}

const OK = '#3ccf7a';
const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  top: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 16, backgroundColor: 'rgba(0,0,0,0.45)', paddingBottom: 8 },
  title: { color: '#e8ecf1', fontSize: 17, fontWeight: '600' },
  steps: { flexDirection: 'row', gap: 4, marginTop: 8 },
  step: { flex: 1, height: 6, borderRadius: 3, backgroundColor: '#2a313b' },
  stepDone: { backgroundColor: OK },
  stepNow: { backgroundColor: '#ffb347' },
  panel: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, backgroundColor: 'rgba(14,17,22,0.88)' },
  text: { color: '#e8ecf1', fontSize: 15, lineHeight: 21 },
  instr: { color: '#e8ecf1', fontSize: 18, fontWeight: '600' },
  small: { color: '#8b95a3', fontSize: 12, marginTop: 4 },
  listTitle: { color: '#e8ecf1', fontSize: 14, fontWeight: '700', marginTop: 14 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  listText: { color: '#c3cad4', fontSize: 13, flex: 1 },
  shareBtn: { backgroundColor: '#262d37', borderRadius: 8, paddingHorizontal: 14, paddingVertical: 8 },
  link: { color: '#8b95a3', fontSize: 13, marginTop: 14, textAlign: 'center', textDecorationLine: 'underline' },
  warn: { color: '#ff6b6b', marginBottom: 8 },
  debug: { color: '#8b95a3', fontSize: 10, marginTop: 8 },
  depthBtn: { alignSelf: 'flex-end', backgroundColor: 'rgba(77,163,255,0.9)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6 },
  rangeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#1c222b', borderRadius: 10, padding: 4 },
  stepBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#2f3845', alignItems: 'center', justifyContent: 'center' },
  stepLabel: { color: '#e8ecf1', fontSize: 13 },
  depthBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  // Links, damit die kleine Tiefenvorschau oben rechts frei bleibt
  targetWrap: { position: 'absolute', top: 70, left: 16, alignItems: 'flex-start' },
  pad: {
    width: PAD,
    height: PAD,
    borderRadius: PAD / 2,
    backgroundColor: 'rgba(0,0,0,0.35)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  padCrossH: { position: 'absolute', width: PAD - 20, height: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  padCrossV: { position: 'absolute', height: PAD - 20, width: 1, backgroundColor: 'rgba(255,255,255,0.18)' },
  ring: { position: 'absolute', borderWidth: 4, borderColor: '#ffb347' },
  dot: { position: 'absolute', width: 26, height: 26, borderRadius: 13, backgroundColor: '#4da3ff', borderWidth: 3, borderColor: '#fff' },
  track: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 10, overflow: 'hidden' },
  trackFill: { height: 8, backgroundColor: '#4da3ff' },
  hintBox: { marginTop: 10, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 8, gap: 4 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  hintText: { color: '#fff', fontSize: 20, fontWeight: '700' },
  btn: { backgroundColor: '#4da3ff', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 10 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
});
