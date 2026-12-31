import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import HeadScanView from '../components/HeadScanView';
import { useScreenFocused } from '../components/useScreenFocused';

/** Head scan without the depth camera: an empty 3D head that fills live with the camera picture. */
export default function PhotoScreen() {
  const focused = useScreenFocused();
  const { camera } = useLocalSearchParams<{ camera?: string }>();
  return focused ? <HeadScanView forceFrames={camera === 'frames'} /> : <View style={{ flex: 1, backgroundColor: '#0e1116' }} />;
}
