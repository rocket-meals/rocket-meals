import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import { BEARD_LOOKS, sameParams, type BeardParams } from './beardGeometry';
import { TranslationKeys, translate } from '../locales/translations';

const LOOK_NAME: Record<string, TranslationKeys> = {
  classic: TranslationKeys.look_classic,
  high: TranslationKeys.look_high,
  low: TranslationKeys.look_low,
  tight_neck: TranslationKeys.look_tight_neck,
  long_neck: TranslationKeys.look_long_neck,
};

/** Row of looks to try out. A look is a set of line parameters, "Custom" shows the user's own lines. */
export default function LookChips(props: { params: BeardParams; onPick: (p: BeardParams) => void }) {
  const custom = !BEARD_LOOKS.some(l => sameParams(l.params, props.params));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row} contentContainerStyle={styles.content}>
      {BEARD_LOOKS.map(l => {
        const on = sameParams(l.params, props.params);
        return (
          <Pressable key={l.id} onPress={() => props.onPick(l.params)} style={[styles.chip, on && styles.on]}>
            <Text style={styles.text}>{translate(LOOK_NAME[l.id] ?? TranslationKeys.look_classic)}</Text>
          </Pressable>
        );
      })}
      {custom && (
        <Pressable style={[styles.chip, styles.on]}>
          <Text style={styles.text}>{translate(TranslationKeys.look_custom)}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { flexGrow: 0, marginTop: 10 },
  content: { gap: 8, paddingRight: 8 },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: '#1c222b' },
  on: { backgroundColor: '#4da3ff' },
  text: { color: '#fff', fontWeight: '600', fontSize: 14 },
});
