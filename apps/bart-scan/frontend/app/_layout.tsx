import { Ionicons } from '@expo/vector-icons';
import { Drawer, type DrawerContentComponentProps } from 'expo-router/drawer';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
// Deep imports: only the drawer and the theme of the shared UI package, without the
// barrel file (it would pull native peer dependencies this app does not need).
import AppDrawer from 'repo-depkit-common-ui/src/components/AppDrawer';
import type { DrawerItem } from 'repo-depkit-common-ui/src/components/AppDrawer';
import { ThemeProvider, useTheme } from 'repo-depkit-common-ui/src/context/ThemeContext';

import { useState } from 'react';
import { View } from 'react-native';

import NewBuildBanner from '../components/NewBuildBanner';
import { getVersionInternalForAppsettingsScreen } from '../config';
import { TranslationKeys, translate } from '../locales/translations';

const PRIMARY = '#4da3ff';

function DrawerContent(props: DrawerContentComponentProps) {
  const activeKey = props.state.routes[props.state.index]?.name;
  const items: DrawerItem[] = [
    {
      key: 'photo',
      label: translate(TranslationKeys.nav_photo),
      renderIcon: (_, color) => <Ionicons name="camera-outline" size={24} color={color} />,
      onPress: () => props.navigation.navigate('photo'),
    },
    {
      key: 'index',
      label: translate(TranslationKeys.nav_scan),
      renderIcon: (_, color) => <Ionicons name="scan-outline" size={24} color={color} />,
      onPress: () => props.navigation.navigate('index'),
    },
    {
      key: 'head',
      label: translate(TranslationKeys.nav_head),
      renderIcon: (_, color) => <Ionicons name="person-circle-outline" size={24} color={color} />,
      onPress: () => props.navigation.navigate('head'),
    },
    {
      key: 'live',
      label: translate(TranslationKeys.nav_live),
      renderIcon: (_, color) => <Ionicons name="happy-outline" size={24} color={color} />,
      onPress: () => props.navigation.navigate('live'),
    },
    {
      key: 'debug',
      label: translate(TranslationKeys.nav_debug),
      renderIcon: (_, color) => <Ionicons name="bug-outline" size={24} color={color} />,
      onPress: () => props.navigation.navigate('debug'),
    },
  ];
  return (
    <AppDrawer
      logoSource={require('../assets/icon.png')}
      title="Bart Scan"
      items={items}
      activeKey={activeKey}
      primaryColor={PRIMARY}
      onLogoPress={() => props.navigation.navigate('index')}
      version={getVersionInternalForAppsettingsScreen()}
    />
  );
}

const renderDrawerContent = (props: DrawerContentComponentProps) => <DrawerContent {...props} />;

function Navigator() {
  const { theme } = useTheme();
  // The banner already covers the status bar area, the header must not add it a second time
  const [bannerVisible, setBannerVisible] = useState(false);
  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="auto" />
      <NewBuildBanner onVisibleChange={setBannerVisible} />
      <Drawer
        drawerContent={renderDrawerContent}
        screenOptions={{
          drawerType: 'front',
          headerStyle: { backgroundColor: theme.header.background },
          headerTintColor: theme.header.text,
          headerTitleStyle: { fontWeight: '700' },
          sceneStyle: { backgroundColor: theme.screen.background },
          // The camera screens must not be swiped away by accident
          swipeEnabled: false,
          ...(bannerVisible ? { headerStatusBarHeight: 0 } : {}),
        }}
      >
        <Drawer.Screen name="index" options={{ title: translate(TranslationKeys.nav_scan) }} />
        <Drawer.Screen name="head" options={{ title: translate(TranslationKeys.nav_head) }} />
        <Drawer.Screen name="live" options={{ title: translate(TranslationKeys.nav_live) }} />
        <Drawer.Screen name="photo" options={{ title: translate(TranslationKeys.nav_photo) }} />
        <Drawer.Screen name="debug" options={{ title: translate(TranslationKeys.nav_debug) }} />
      </Drawer>
    </View>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider>
          <Navigator />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
