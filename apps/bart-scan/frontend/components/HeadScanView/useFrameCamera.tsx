import { CameraView, useCameraPermissions } from 'expo-camera';
import { useCallback, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';

type FrameCameraTarget = {
  sendFrame: (pictureBase64: string) => void;
  sendFailed: () => void;
};

/**
 * Camera mode "frames" of the head scan: the platform camera takes single pictures and the scan page reads
 * them. Only used when the page may not open the camera itself. The page asks for every next picture, so
 * pictures never pile up.
 */
export function useFrameCamera(target: FrameCameraTarget) {
  const [active, setActive] = useState(false);
  const [, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const targetRef = useRef(target);
  targetRef.current = target;

  const takeFrame = useCallback(async () => {
    try {
      const picture = await cameraRef.current?.takePictureAsync({ base64: true, quality: 0.7, exif: false, shutterSound: false });
      // The browser returns a data URI, the devices return plain base64
      const base64 = picture?.base64?.split(',').pop();
      if (base64) targetRef.current.sendFrame(base64);
    } catch {
      // The camera was closed while a picture was taken
      targetRef.current.sendFailed();
    }
  }, []);

  const onMessage = useCallback(
    async (type: string) => {
      if (type === 'start-frames') {
        const permission = await requestPermission();
        if (permission.granted) setActive(true);
        else targetRef.current.sendFailed();
      }
      if (type === 'next-frame') void takeFrame();
      if (type === 'stop-frames') setActive(false);
    },
    [requestPermission, takeFrame]
  );

  // Lies behind the scan page, the page shows the pictures itself
  const camera = active ? (
    <CameraView
      ref={cameraRef}
      style={StyleSheet.absoluteFill}
      facing="front"
      mirror={false}
      animateShutter={false}
      pictureSize="1280x720"
      onCameraReady={() => void takeFrame()}
      onMountError={() => targetRef.current.sendFailed()}
    />
  ) : null;

  return { camera, onMessage };
}

/** One piece of a file the user wants to share, base64. */
export type SharePiece = { name: string; index: number; total: number; data: string };
type ScanMessage = { type: string; keys?: string[]; share?: SharePiece };

/** A message from the scan page, or null for anything else. */
export function parseScanMessage(raw: unknown): ScanMessage | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as (Partial<ScanMessage> & Partial<SharePiece>) | null;
    if (typeof parsed?.type !== 'string') return null;
    const { name, index, total, data } = parsed;
    const isPiece = typeof name === 'string' && typeof index === 'number' && typeof total === 'number' && typeof data === 'string';
    return { type: parsed.type, keys: Array.isArray(parsed.keys) ? parsed.keys : undefined, share: isPiece ? { name, index, total, data } : undefined };
  } catch {
    return null;
  }
}
