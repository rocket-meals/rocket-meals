import { requireNativeView } from 'expo';
import * as React from 'react';
import { Platform, Text, View } from 'react-native';

import { FaceDepthScanViewProps, FaceDepthScanViewRef } from './FaceDepthScan.types';

type Props = FaceDepthScanViewProps & { ref?: React.Ref<FaceDepthScanViewRef>; fallbackText?: string };

// Die native Ansicht gibt es nur auf iOS (TrueDepth Kamera).
const NativeView: React.ComponentType<Props> | null =
  Platform.OS === 'ios' ? requireNativeView<Props>('FaceDepthScan') : null;

export default function FaceDepthScanView({ fallbackText, ...props }: Props) {
  if (!NativeView) {
    return (
      <View style={[props.style, { alignItems: 'center', justifyContent: 'center' }]}>
        <Text style={{ color: '#fff' }}>{fallbackText}</Text>
      </View>
    );
  }
  return <NativeView {...props} />;
}
