import type { StyleProp, ViewStyle } from 'react-native';

export type PoseEvent =
  | { tracked: false }
  | { tracked: true; yaw: number; pitch: number; distance: number; depthAge: number };

export type StatusEvent = {
  status: 'running' | 'unsupported' | 'error' | 'debug' | 'recording';
  elapsed?: number;
  duration?: number;
  frames?: number;
  message?: string;
  overlayPoints?: number;
  // Diagnose, einmal pro Sekunde
  fps?: number;
  depthFps?: number;
  tracking?: string;
  face?: boolean;
  light?: number;
  view?: string;
  scene?: string;
  depthValid?: number;
  centerCm?: number;
  depthImage?: boolean;
  depthSize?: string;
};

export type CaptureResult = { points: number; captures: number; landmarks: number };
export type RecordingResult = { files: string[]; frames: number; bytes: number };
export type FinishResult = { directory: string; points: number; files: string[] };

/**
 * A point on the face, 7 numbers: [type, a, b, c, d, e, f].
 * type 1: on the ARKit face mesh, vertex indices a b c with weights d e f (deforms with the face).
 * type 0: fixed in head anchor space, x y z = a b c in metres.
 */
export type FaceLayer = {
  id: string;
  pts: number[];
  /** RGBA 0..1, either one color (4 numbers) or one per point. */
  colors: number[];
  sizeM?: number;
  maxPx?: number;
  offsetM?: number;
  onTop?: boolean;
};
export type ProbeConfig = { pts: number[]; intervalS: number };
export type ProbeEvent = { y: number[]; cb: number[]; cr: number[]; vis: number[]; light: number; t: number };
export type FaceMesh = { vertices: number[]; uvs: number[]; triangles: number[] };

export type FaceDepthScanViewRef = {
  setLayerColors: (id: string, colors: number[]) => Promise<void>;
  getFaceMesh: () => Promise<FaceMesh>;
  capture: (pose: string) => Promise<CaptureResult>;
  reset: () => Promise<void>;
  finish: () => Promise<FinishResult>;
  share: (paths: string[]) => Promise<void>;
  startRecording: (seconds: number) => Promise<RecordingResult>;
  stopRecording: () => Promise<void>;
};

export type PhotoEntry = { id: string; preview: string; points: number; mirrored: boolean; fit: number; date: string };
export type ProfileInfo = { hasScan: boolean; points: number; landmarks: number; photos: PhotoEntry[] };

export type FaceDepthScanViewProps = {
  mode?: 'scan' | 'beard' | 'overlay';
  faceLayers?: FaceLayer[];
  probe?: ProbeConfig;
  onProbe?: (event: { nativeEvent: ProbeEvent }) => void;
  depthPreview?: 'small' | 'large' | 'off';
  depthRangeCm?: number[];
  scanConfig?: Record<string, number>;
  onPose?: (event: { nativeEvent: PoseEvent }) => void;
  onStatus?: (event: { nativeEvent: StatusEvent }) => void;
  style?: StyleProp<ViewStyle>;
};
