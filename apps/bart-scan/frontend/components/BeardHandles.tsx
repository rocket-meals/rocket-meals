import { useMemo, useRef, useState } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';

import type { BeardParams } from './beardGeometry';
import { TranslationKeys, translate } from '../locales/translations';

export type HandleKey = 'cheekStart' | 'cheekEnd' | 'neckChin' | 'neckJaw';
export type HandleSpot = { key: HandleKey; u: number; v: number; side: number };

const HANDLE_PARAM: Record<HandleKey, { dy: keyof BeardParams; dx?: keyof BeardParams }> = {
  cheekStart: { dy: 'cheekStartDownMM' },
  cheekEnd: { dy: 'cheekEndDownMM', dx: 'cheekEndOutMM' },
  neckChin: { dy: 'neckChinDownMM' },
  neckJaw: { dy: 'neckJawDownMM' },
};
export const HANDLE_LABEL: Record<HandleKey, TranslationKeys> = {
  cheekStart: TranslationKeys.head_handle_cheek_start,
  cheekEnd: TranslationKeys.head_handle_cheek_end,
  neckChin: TranslationKeys.head_handle_neck_chin,
  neckJaw: TranslationKeys.head_handle_neck_jaw,
};

/**
 * Yellow circles to drag a beard line. Dragging down moves the line down, the cheek end also sideways.
 * While dragging the parameters change live, so the line follows the finger.
 */
export default function BeardHandles(props: {
  spots: HandleSpot[];
  pxPerM: number;
  params: BeardParams;
  onChange: (p: BeardParams, done: boolean) => void;
}) {
  const latest = useRef(props);
  latest.current = props;
  const [active, setActive] = useState<HandleKey | null>(null);
  const responders = useMemo(() => {
    const make = (key: HandleKey) => {
      const start = { params: latest.current.params, side: 1 };
      const apply = (dx: number, dy: number, done: boolean) => {
        const mm = 1000 / Math.max(1, latest.current.pxPerM);
        const map = HANDLE_PARAM[key];
        const next = { ...start.params, [map.dy]: Math.round((start.params[map.dy] + dy * mm) * 2) / 2 };
        const out = map.dx;
        if (out) next[out] = Math.round((start.params[out] + dx * mm * start.side) * 2) / 2;
        latest.current.onChange(next, done);
      };
      return PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          start.params = latest.current.params;
          start.side = latest.current.spots.find(s => s.key === key)?.side ?? 1;
          setActive(key);
        },
        onPanResponderMove: (_, g) => apply(g.dx, g.dy, false),
        onPanResponderRelease: (_, g) => {
          apply(g.dx, g.dy, true);
          setActive(null);
        },
        onPanResponderTerminate: () => setActive(null),
      });
    };
    return { cheekStart: make('cheekStart'), cheekEnd: make('cheekEnd'), neckChin: make('neckChin'), neckJaw: make('neckJaw') };
  }, []);

  return (
    <>
      {props.spots.map(s => (
        <View
          key={s.key}
          {...responders[s.key].panHandlers}
          style={[styles.handle, { left: s.u - 18, top: s.v - 18 }, active === s.key && styles.active]}
        />
      ))}
      {active && (
        <View pointerEvents="none" style={styles.label}>
          <Text style={styles.labelText}>
            {translate(HANDLE_LABEL[active])}: {props.params[HANDLE_PARAM[active].dy]} mm
          </Text>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  handle: {
    position: 'absolute',
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    borderColor: '#ffd700',
    backgroundColor: 'rgba(255,215,0,0.25)',
  },
  active: { backgroundColor: 'rgba(255,215,0,0.6)', borderColor: '#fff' },
  label: { position: 'absolute', top: 8, left: 8, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  labelText: { color: '#fff', fontWeight: '700', fontSize: 14 },
});
