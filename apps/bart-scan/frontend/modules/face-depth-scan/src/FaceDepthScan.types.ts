import type { StyleProp, ViewStyle } from 'react-native';

export type PoseEvent =
  | { tracked: false }
  | { tracked: true; yaw: number; pitch: number; distance: number; depthAge: number };

export type StatusEvent = { status: 'running' | 'unsupported' | 'error'; message?: string };

export type CaptureResult = { points: number; captures: number };
export type FinishResult = { directory: string; points: number; files: string[] };

export type FaceDepthScanViewRef = {
  capture: (pose: string) => Promise<CaptureResult>;
  reset: () => Promise<void>;
  finish: () => Promise<FinishResult>;
  share: (paths: string[]) => Promise<void>;
};

export type FaceDepthScanViewProps = {
  onPose?: (event: { nativeEvent: PoseEvent }) => void;
  onStatus?: (event: { nativeEvent: StatusEvent }) => void;
  style?: StyleProp<ViewStyle>;
};
