import { View } from 'react-native';

import Scanner from '../components/Scanner';
import { useScreenFocused } from '../components/useScreenFocused';

export default function ScanScreen() {
  const focused = useScreenFocused();
  return focused ? <Scanner /> : <View style={{ flex: 1, backgroundColor: '#000' }} />;
}
