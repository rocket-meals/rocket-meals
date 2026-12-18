import 'setimmediate';
import React from 'react';
import { Drawer, type DrawerContentComponentProps } from 'expo-router/drawer';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Poppins_400Regular, useFonts } from '@expo-google-fonts/poppins';
import { Ionicons } from '@expo/vector-icons';
import { StyleSheet } from 'react-native';
import { AppDrawer, DrawerItem, ModalProvider, SettingsProvider, ThemeProvider, ToastProvider, useTheme } from 'repo-depkit-common-ui';
import { getAppIconInsideExpoLocalSaved, getCustomerConfig, getVersionInternalForAppsettingsScreen } from '../config';
import ExpoUpdateLoader from '../components/ExpoUpdateLoader';
import { useExpoUpdateForegroundCheck } from '../hooks/useExpoUpdateForegroundCheck';
import { useTranslation } from '../hooks/useTranslation';
import { GamesTranslationKeys } from '../locales/keys';
import { PRIMARY_COLOR } from '../constants/colors';
import { COLLECTION_ROUTE, GAMES, findGameForRoute, getGameStartRoute } from '../games/registry';


const renderDrawerContent = (props: DrawerContentComponentProps) => <CollectionDrawerContent {...props} />;

/**
 * The sidebar changes with the open game: in the collection it lists the collection and every
 * game, inside a game it starts with "Back to collection" followed by the menu of that game.
 */
function CollectionDrawerContent(props: DrawerContentComponentProps) {
	const { translate } = useTranslation();
	const activeRoute = props.state.routes[props.state.index]?.name ?? COLLECTION_ROUTE;
	const activeGame = findGameForRoute(activeRoute);

	const items: DrawerItem[] = activeGame
		? [
				{
					key: 'back-to-collection',
					label: translate(GamesTranslationKeys.back_to_collection),
					renderIcon: (_, color) => <Ionicons name="arrow-back" size={24} color={color} />,
					onPress: () => props.navigation.navigate(COLLECTION_ROUTE),
				},
				...activeGame.menu.map((entry) => ({
					key: entry.route,
					label: translate(entry.labelKey),
					renderIcon: (_: boolean, color: string) => <Ionicons name={entry.icon} size={24} color={color} />,
					onPress: () => props.navigation.navigate(entry.route),
				})),
			]
		: [
				{
					key: COLLECTION_ROUTE,
					label: translate(GamesTranslationKeys.collection_title),
					renderIcon: (_, color) => <Ionicons name="apps-outline" size={24} color={color} />,
					onPress: () => props.navigation.navigate(COLLECTION_ROUTE),
				},
				...GAMES.map((game) => ({
					key: game.id,
					label: translate(game.titleKey),
					renderIcon: (_: boolean, color: string) => <Ionicons name={game.icon} size={24} color={color} />,
					onPress: () => props.navigation.navigate(getGameStartRoute(game)),
				})),
			];

	return (
		<AppDrawer
			logoSource={getAppIconInsideExpoLocalSaved()}
			title={activeGame ? translate(activeGame.titleKey) : getCustomerConfig().projectName}
			items={items}
			activeKey={activeRoute}
			primaryColor={PRIMARY_COLOR}
			onLogoPress={() => props.navigation.navigate(COLLECTION_ROUTE)}
			version={getVersionInternalForAppsettingsScreen()}
		/>
	);
}

function ThemedDrawerNavigator() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	// Screen titles of the games: the drawer entry decides what the header shows.
	const gameScreens = GAMES.flatMap((game) => game.menu.map((entry) => ({ route: entry.route, title: translate(entry.labelKey), fullscreen: entry.fullscreen === true })));

	return (
		<>
			<StatusBar style="auto" />
			<Drawer
				drawerContent={renderDrawerContent}
				backBehavior="history"
				screenOptions={{
					headerStyle: { backgroundColor: theme.header.background },
					headerTintColor: theme.header.text,
					sceneStyle: { backgroundColor: theme.screen.background },
					// Overlay the drawer over the content like in the other apps.
					drawerType: 'front',
				}}
			>
				<Drawer.Screen name={COLLECTION_ROUTE} options={{ title: translate(GamesTranslationKeys.collection_title) }} />
				{gameScreens.map((screen) => (
					<Drawer.Screen key={screen.route} name={screen.route} options={{ title: screen.title, headerShown: !screen.fullscreen, swipeEnabled: !screen.fullscreen }} />
				))}
			</Drawer>
		</>
	);
}

export default function Layout() {
	useExpoUpdateForegroundCheck();
	// The buttons of repo-depkit-common-ui use Poppins.
	const [fontsLoaded] = useFonts({ Poppins_400Regular });
	if (!fontsLoaded) {
		return null;
	}

	return (
		<GestureHandlerRootView style={styles.root}>
			<ExpoUpdateLoader>
				<SafeAreaProvider>
					<ThemeProvider>
						<SettingsProvider primaryColor={PRIMARY_COLOR}>
							<ToastProvider>
								<ModalProvider>
									<ThemedDrawerNavigator />
								</ModalProvider>
							</ToastProvider>
						</SettingsProvider>
					</ThemeProvider>
				</SafeAreaProvider>
			</ExpoUpdateLoader>
		</GestureHandlerRootView>
	);
}

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
});
