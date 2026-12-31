import { NativeModule, requireOptionalNativeModule } from 'expo';

import type { CloudData, PhotoEntry, ProfileInfo } from './FaceDepthScan.types';

declare class FaceDepthScanModule extends NativeModule<Record<string, never>> {
  isSupported(): boolean;
  getProfileInfo(): Promise<ProfileInfo>;
  analyzePhoto(uri: string): Promise<PhotoEntry>;
  resetBeard(): Promise<void>;
  getSavedCloud(maxPoints: number): Promise<CloudData>;
}

// Optional, damit die App auf Android/Web nicht abstürzt (dort gibt es kein TrueDepth).
export default requireOptionalNativeModule<FaceDepthScanModule>('FaceDepthScan');
