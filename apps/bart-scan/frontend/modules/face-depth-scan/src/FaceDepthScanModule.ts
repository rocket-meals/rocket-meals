import { NativeModule, requireOptionalNativeModule } from 'expo';

declare class FaceDepthScanModule extends NativeModule<Record<string, never>> {
  isSupported(): boolean;
}

// Optional, damit die App auf Android/Web nicht abstürzt (dort gibt es kein TrueDepth).
export default requireOptionalNativeModule<FaceDepthScanModule>('FaceDepthScan');
