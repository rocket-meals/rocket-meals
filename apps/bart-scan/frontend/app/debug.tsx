import { View } from 'react-native';

import Scanner from '../components/Scanner';
import { useScreenFocused } from '../components/useScreenFocused';

/** Debug recording: raw depth and color frames with poses, to work out the head reconstruction offline. */
export default function DebugScreen() {
  const focused = useScreenFocused();
  return focused ? <Scanner debug /> : <View style={{ flex: 1, backgroundColor: '#000' }} />;
}
