import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from 'repo-depkit-common-ui/src/context/ThemeContext';

import FaceDepthScanModule, { type PhotoEntry, type ProfileInfo } from '../modules/face-depth-scan';
import { TranslationKeys, translate } from '../locales/translations';

const ERROR_TEXTS: Record<string, TranslationKeys> = {
  E_NO_FACE: TranslationKeys.photos_error_no_face,
  E_BAD_FIT: TranslationKeys.photos_error_bad_fit,
  E_UNREADABLE: TranslationKeys.photos_error_unreadable,
  E_NO_SCAN: TranslationKeys.photos_no_scan,
};

/** Fotos des Wunschbarts hinzufügen. Die Auswertung läuft komplett auf dem Gerät. */
export default function PhotosScreen() {
  const { theme } = useTheme();
  const [info, setInfo] = useState<ProfileInfo | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const reload = useCallback(async () => {
    if (FaceDepthScanModule) {
      setInfo(await FaceDepthScanModule.getProfileInfo());
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload])
  );

  const addPhotos = async () => {
    if (!FaceDepthScanModule) {
      return;
    }
    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 0,
      quality: 1,
    });
    if (picked.canceled) {
      return;
    }
    const failures: string[] = [];
    setErrors([]);
    for (const [index, asset] of picked.assets.entries()) {
      setBusy({ done: index, total: picked.assets.length });
      try {
        await FaceDepthScanModule.analyzePhoto(asset.uri);
      } catch (e) {
        const code = (e as { code?: string }).code ?? '';
        const name = asset.fileName ?? `#${index + 1}`;
        failures.push(`${name}: ${translate(ERROR_TEXTS[code] ?? TranslationKeys.photos_error_other)}`);
      }
    }
    setBusy(null);
    setErrors(failures);
    await reload();
  };

  const reset = async () => {
    await FaceDepthScanModule?.resetBeard();
    setErrors([]);
    await reload();
  };

  const textColor = { color: theme.screen.text };
  const photos = info?.photos ?? [];

  return (
    <FlatList
      style={{ backgroundColor: theme.screen.background }}
      contentContainerStyle={styles.content}
      data={[...photos].reverse()}
      keyExtractor={item => item.id}
      ListHeaderComponent={
        <View>
          <Text style={[styles.text, textColor]}>{translate(TranslationKeys.photos_intro)}</Text>
          {info && !info.hasScan && <Text style={styles.warn}>{translate(TranslationKeys.photos_no_scan)}</Text>}
          <Btn label={translate(TranslationKeys.photos_add)} onPress={addPhotos} disabled={!info?.hasScan || busy !== null} />
          {busy && (
            <View style={styles.row}>
              <ActivityIndicator />
              <Text style={[styles.small, textColor]}>{translate(TranslationKeys.photos_status, { done: busy.done, total: busy.total })}</Text>
            </View>
          )}
          {errors.map(e => (
            <Text key={e} style={styles.warn}>
              {e}
            </Text>
          ))}
          {photos.length === 0 && !busy && <Text style={[styles.small, textColor]}>{translate(TranslationKeys.photos_none)}</Text>}
        </View>
      }
      renderItem={({ item }) => <PhotoCard item={item} textColor={theme.screen.text} />}
      ListFooterComponent={photos.length > 0 ? <Btn label={translate(TranslationKeys.photos_reset)} onPress={reset} secondary /> : undefined}
    />
  );
}

function PhotoCard({ item, textColor }: { item: PhotoEntry; textColor: string }) {
  return (
    <View style={styles.card}>
      <Image source={{ uri: 'file://' + item.preview }} style={styles.preview} resizeMode="contain" />
      <Text style={[styles.small, { color: textColor }]}>
        {translate(TranslationKeys.photos_points, { points: item.points })}
        {item.mirrored ? `, ${translate(TranslationKeys.photos_mirrored)}` : ''}
      </Text>
    </View>
  );
}

function Btn(props: { label: string; onPress: () => void; disabled?: boolean; secondary?: boolean }) {
  return (
    <Pressable onPress={props.onPress} disabled={props.disabled} style={({ pressed }) => [styles.btn, props.secondary && styles.btnSecondary, (pressed || props.disabled) && { opacity: 0.5 }]}>
      <Text style={styles.btnText}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  text: { fontSize: 15, lineHeight: 21 },
  small: { fontSize: 13, marginTop: 6 },
  warn: { color: '#ff6b6b', marginTop: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  card: { borderRadius: 12, overflow: 'hidden' },
  preview: { width: '100%', aspectRatio: 3 / 4, backgroundColor: '#000', borderRadius: 12 },
  btn: { backgroundColor: '#4da3ff', borderRadius: 10, paddingVertical: 14, alignItems: 'center', marginTop: 12 },
  btnSecondary: { backgroundColor: '#8b95a3' },
  btnText: { color: '#fff', fontWeight: '600', fontSize: 16 },
});
