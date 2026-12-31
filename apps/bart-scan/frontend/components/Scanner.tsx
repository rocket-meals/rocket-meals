import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import FaceDepthScanModule, {
  FaceDepthScanView,
  type FaceDepthScanViewRef,
  type FinishResult,
  type RecordingResult,
  type PoseEvent,
} from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';
import { RECORDING_SECONDS, SCAN_CONFIG } from './scanConfig';

type Pose = { id: string; text: TranslationKeys; yaw: number; pitch: number };

// Gleiche Posen wie auf der Web-Scan-Seite. pitch > 0 heißt Kinn hoch.
const POSES: Pose[] = [
  { id: 'frontal', text: TranslationKeys.pose_frontal, yaw: 0, pitch: 0 },
  { id: 'seite_a_30', text: TranslationKeys.pose_side_a_small, yaw: 25, pitch: 0 },
  { id: 'seite_b_30', text: TranslationKeys.pose_side_b_small, yaw: -25, pitch: 0 },
  { id: 'seite_a_50', text: TranslationKeys.pose_side_a_large, yaw: 48, pitch: 0 },
  { id: 'seite_b_50', text: TranslationKeys.pose_side_b_large, yaw: -48, pitch: 0 },
  { id: 'kinn_hoch', text: TranslationKeys.pose_chin_up, yaw: 0, pitch: 22 },
  { id: 'kinn_hoch_a', text: TranslationKeys.pose_chin_up_a, yaw: 32, pitch: 18 },
  { id: 'kinn_hoch_b', text: TranslationKeys.pose_chin_up_b, yaw: -32, pitch: 18 },
];
const FRAMES_PER_POSE = 2;
const TOL = 7;
const HOLD_MS = 600;

type Phase = 'intro' | 'scan' | 'saving' | 'done' | 'record' | 'recorded';
const REC_SECONDS = RECORDING_SECONDS;

export default function Scanner() {
  const insets = { top: 0, bottom: useSafeAreaInsets().bottom };
  const ref = useRef<FaceDepthScanViewRef>(null);
  const [phase, setPhase] = useState<Phase>('intro');
  const [pose, setPose] = useState<PoseEvent>({ tracked: false });
  const [poseIdx, setPoseIdx] = useState(0);
  const [shots, setShots] = useState(0);
  const [result, setResult] = useState<FinishResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debug, setDebug] = useState<string | null>(null);
  const [depthPreview, setDepthPreview] = useState<'small' | 'large' | 'off'>('small');
  const [range, setRange] = useState<[number, number]>([20, 80]);
  const [rec, setRec] = useState<{ elapsed: number; frames: number } | null>(null);
  const [recResult, setRecResult] = useState<RecordingResult | null>(null);
  const holdSince = useRef(0);
  const busy = useRef(false);

  const supported = FaceDepthScanModule?.isSupported() ?? false;
  const target = POSES[Math.min(poseIdx, POSES.length - 1)];

  const okYaw = pose.tracked && Math.abs(pose.yaw - target.yaw) < TOL;
  // Bei "Kinn hoch" zählt der Betrag, falls das Vorzeichen auf dem Gerät andersherum ist.
  const okPitch =
    pose.tracked &&
    (target.pitch === 0
      ? Math.abs(pose.pitch) < TOL
      : Math.abs(Math.abs(pose.pitch) - target.pitch) < TOL + 6);
  const ok = okYaw && okPitch;

  const finish = useCallback(async () => {
    setPhase('saving');
    try {
      const r = await ref.current!.finish();
      setResult(r);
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
          setPhase('recorded');
        })
        .catch(e => {
          setError(String(e));
          setPhase('intro');
        });
    }, 800);
    return () => clearTimeout(timer);
  }, [phase]);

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
      {phase !== 'intro' && (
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
        {phase !== 'intro' && (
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

      <View style={[styles.panel, { paddingBottom: insets.bottom + 12 }]}>
        {!supported && <Text style={styles.warn}>{translate(TranslationKeys.no_truedepth)}</Text>}
        {error && <Text style={styles.warn}>{error}</Text>}

        {phase === 'intro' && (
          <>
            <Text style={styles.text}>{translate(TranslationKeys.intro)}</Text>
            <Btn label={translate(TranslationKeys.start_scan)} onPress={start} disabled={!supported} />
            <Btn label={translate(TranslationKeys.rec_start)} onPress={startRecording} disabled={!supported} secondary />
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

        {phase === 'recorded' && recResult && (
          <>
            <Text style={styles.text}>
              {translate(TranslationKeys.rec_done, { frames: recResult.frames, mb: (recResult.bytes / 1e6).toFixed(1) })}
            </Text>
            <Btn label={translate(TranslationKeys.share_files)} onPress={() => ref.current?.share(recResult.files)} />
            <Btn label={translate(TranslationKeys.rec_start)} onPress={startRecording} secondary />
            <Btn label={translate(TranslationKeys.start_scan)} onPress={start} secondary />
          </>
        )}

        {(phase === 'scan' || phase === 'record') && depthPreview !== 'off' && (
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
            <Gauge label={translate(TranslationKeys.gauge_turn)} value={pose.tracked ? -pose.yaw : 0} target={-target.yaw} range={70} ok={okYaw} />
            <Gauge
              label={translate(TranslationKeys.gauge_tilt)}
              value={pose.tracked ? pose.pitch : 0}
              target={target.pitch}
              range={40}
              ok={okPitch}
            />
            {pose.tracked && (
              <Text style={styles.small}>
                {translate(TranslationKeys.distance, { cm: (pose.distance * 100).toFixed(0) })}
              </Text>
            )}
          </>
        )}

        {phase === 'saving' && <Text style={styles.instr}>{translate(TranslationKeys.computing)}</Text>}

        {debug && phase !== 'intro' && <Text style={styles.debug}>{debug}</Text>}

        {phase === 'done' && result && (
          <>
            <Text style={styles.instr}>{translate(TranslationKeys.scan_done)}</Text>
            <Text style={styles.small}>{translate(TranslationKeys.points_files, { points: result.points })}</Text>
            <Text style={styles.small}>{translate(TranslationKeys.profile_saved)}</Text>
            <Btn label={translate(TranslationKeys.share_files)} onPress={() => ref.current?.share(result.files)} />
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

function Gauge(props: { label: string; value: number; target: number; range: number; ok: boolean }) {
  const pos = (v: number) => `${Math.max(0, Math.min(100, 50 + (v / props.range) * 50))}%` as const;
  return (
    <View style={{ marginTop: 8 }}>
      <Text style={styles.small}>{props.label}</Text>
      <View style={styles.track}>
        <View style={[styles.tgt, { left: pos(props.target) }, props.ok && { borderColor: OK }]} />
        <View style={[styles.cur, { left: pos(props.value) }, props.ok && { backgroundColor: OK }]} />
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
  warn: { color: '#ff6b6b', marginBottom: 8 },
  debug: { color: '#8b95a3', fontSize: 10, marginTop: 8 },
  depthBtn: { alignSelf: 'flex-end', backgroundColor: 'rgba(77,163,255,0.9)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 6 },
  rangeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  stepper: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#1c222b', borderRadius: 10, padding: 4 },
  stepBtn: { width: 36, height: 36, borderRadius: 8, backgroundColor: '#2f3845', alignItems: 'center', justifyContent: 'center' },
  stepLabel: { color: '#e8ecf1', fontSize: 13 },
  depthBtnText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  track: { height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.18)', marginTop: 6 },
  tgt: { position: 'absolute', top: -3, width: 18, height: 16, marginLeft: -9, borderWidth: 2, borderColor: '#ffb347', borderRadius: 5 },
  cur: { position: 'absolute', top: -2, width: 14, height: 14, marginLeft: -7, borderRadius: 7, backgroundColor: '#4da3ff' },
  btn: { backgroundColor: '#4da3ff', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 10 },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
});
