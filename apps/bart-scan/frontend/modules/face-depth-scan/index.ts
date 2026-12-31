// Re-export the native module. On web, it will be resolved to FaceDepthScanModule.web.ts
// and on native platforms to FaceDepthScanModule.ts
export { default } from './src/FaceDepthScanModule';
export { default as FaceDepthScanView } from './src/FaceDepthScanView';
export * from './src/FaceDepthScan.types';
