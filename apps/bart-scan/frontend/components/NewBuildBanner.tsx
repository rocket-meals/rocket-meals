import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';

import { TranslationKeys, translate } from '../locales/translations';

/**
 * Points to a newer native build. The newest build is listed in apps/bart-scan/latest-build.json in the
 * public repo (updated together with the install link in the README). The installed build number comes
 * from the runtime version (1.<build>.0), which stays the same across OTA updates.
 */
const LATEST_URL = 'https://raw.githubusercontent.com/rocket-meals/rocket-meals/master/apps/bart-scan/latest-build.json';

export function installedBuild(): number | null {
  const runtime = Updates.runtimeVersion ?? '';
  const parts = runtime.split('.');
  const fromRuntime = parts.length === 3 ? Number.parseInt(parts[1] ?? '', 10) : Number.NaN;
  if (Number.isFinite(fromRuntime)) return fromRuntime;
  const fromConfig = Number.parseInt(String(Constants.expoConfig?.ios?.buildNumber ?? ''), 10);
  return Number.isFinite(fromConfig) ? fromConfig : null;
}

export default function NewBuildBanner(props: { onVisibleChange?: (visible: boolean) => void }) {
  const insets = useSafeAreaInsets();
  const [latest, setLatest] = useState<{ buildNumber: number; url: string } | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`${LATEST_URL}?t=${Date.now()}`, { signal: controller.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(j => {
        if (j && typeof j.buildNumber === 'number' && typeof j.url === 'string') setLatest(j);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const current = installedBuild();
  const visible = !dismissed && latest !== null && current !== null && latest.buildNumber > current;
  const { onVisibleChange } = props;
  useEffect(() => {
    onVisibleChange?.(visible);
  }, [visible, onVisibleChange]);
  if (!visible || !latest) return null;

  return (
    <View style={[styles.root, { paddingTop: insets.top + 8 }]}>
      <Ionicons name="download-outline" size={26} color="#fff" />
      <View style={styles.texts}>
        <Text style={styles.title}>{translate(TranslationKeys.new_build_title, { n: latest.buildNumber })}</Text>
        <Text style={styles.subtitle}>{translate(TranslationKeys.new_build_subtitle, { n: current })}</Text>
      </View>
      <Pressable style={styles.btn} onPress={() => Linking.openURL(latest.url)}>
        <Text style={styles.btnText}>{translate(TranslationKeys.new_build_install)}</Text>
      </Pressable>
      <Pressable
        onPress={() => setDismissed(true)}
        hitSlop={10}
        accessibilityLabel={translate(TranslationKeys.new_build_dismiss)}
      >
        <Ionicons name="close" size={22} color="#cfe3ff" />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#1f5fae',
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  texts: { flex: 1 },
  title: { color: '#fff', fontWeight: '700', fontSize: 14 },
  subtitle: { color: '#cfe3ff', fontSize: 12, marginTop: 2 },
  btn: { backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  btnText: { color: '#1f5fae', fontWeight: '700', fontSize: 13 },
});
