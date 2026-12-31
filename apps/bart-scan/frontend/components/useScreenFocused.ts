import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

/**
 * True while the screen is focused. The drawer keeps screens mounted, but only one
 * ARKit session may run at a time, so camera screens unmount their view when hidden.
 */
export function useScreenFocused(): boolean {
  const [focused, setFocused] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, [])
  );
  return focused;
}
