import { createElement } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';

import { TranslationKeys, translate } from '../locales/translations';

/**
 * Photo scan: the head scan without the depth camera. It is a plain web page (public/scan) that fits a
 * clean generic head to the camera picture and fills it live. On the web it runs inside this screen,
 * the iOS app opens it in the browser, so it needs no native build.
 */
const WEB_URL = 'https://rocket-meals.de/rocket-meals/bart-scan/scan/index.html';

export default function PhotoScreen() {
  if (Platform.OS === 'web') {
    const base = Constants.expoConfig?.experiments?.baseUrl ?? '';
    return (
      <View style={styles.root}>
        {createElement('iframe', {
          src: `${base}/scan/index.html`,
          allow: 'camera',
          style: { border: 0, width: '100%', height: '100%' },
        })}
      </View>
    );
  }
  return (
    <View style={[styles.root, styles.center]}>
      <Text style={styles.title}>{translate(TranslationKeys.photo_title)}</Text>
      <Text style={styles.text}>{translate(TranslationKeys.photo_text)}</Text>
      <Pressable style={styles.btn} onPress={() => Linking.openURL(WEB_URL)}>
        <Text style={styles.btnText}>{translate(TranslationKeys.photo_open)}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0e1116' },
  center: { justifyContent: 'center', padding: 28, gap: 14 },
  title: { color: '#eef1f5', fontSize: 26, fontWeight: '700' },
  text: { color: '#9aa4b2', fontSize: 16, lineHeight: 23 },
  btn: { backgroundColor: '#3ddc97', borderRadius: 12, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  btnText: { color: '#06281a', fontSize: 16, fontWeight: '700' },
});
