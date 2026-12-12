import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SettingsList, SettingsListGroupTitle, useTheme } from 'repo-depkit-common-ui';
import StartupLoader from '../../../components/StartupLoader';
import { MapLoadingOverlay } from '../../../components/MapLoadingOverlay';
import { useTranslation } from '../../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../../locales/keys';

const EXPERIMENTAL_COLOR = '#7c3aed';

/** Throws while rendering so the app error boundary shows its screen. */
function ErrorTrigger(): React.ReactElement {
	throw new Error('Playbook: test error to preview the error screen');
}

/**
 * Preview of the full screen states that are hard to reach on purpose: the
 * startup loader (only shown on a phone while the OTA check runs), the map
 * loading overlay and the error screen. `?screen=startup|startup-dark|map`
 * opens one directly, which is also how the PR screenshots are taken.
 */
export default function LoadingScreensPreview() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const router = useRouter();
	const params = useLocalSearchParams<{ screen?: string }>();
	const [throwError, setThrowError] = useState(false);
	const screen = params.screen;

	if (throwError) {
		return <ErrorTrigger />;
	}
	if (screen === 'startup' || screen === 'startup-dark') {
		return (
			<StartupLoader
				status={translate(GeonexiaTranslationKeys.update_checking)}
				showCancel
				onCancel={() => router.setParams({ screen: '' })}
				forceScheme={screen === 'startup-dark' ? 'dark' : 'light'}
			/>
		);
	}
	if (screen === 'map') {
		return <MapLoadingOverlay />;
	}

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView contentContainerStyle={styles.listContent}>
				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.nav_loading_screens)} />
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="rocket-outline" size={22} color="#ffffff" />}
					label={translate(GeonexiaTranslationKeys.update_checking)}
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.setParams({ screen: 'startup' })}
					groupPosition="top"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<Ionicons name="moon-outline" size={22} color="#ffffff" />}
					label={`${translate(GeonexiaTranslationKeys.update_checking)} (Dark)`}
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.setParams({ screen: 'startup-dark' })}
					groupPosition="middle"
				/>
				<SettingsList
					iconBgColor={EXPERIMENTAL_COLOR}
					leftIcon={<MaterialCommunityIcons name="hexagon-multiple-outline" size={22} color="#ffffff" />}
					label={translate(GeonexiaTranslationKeys.map_preparing)}
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => router.setParams({ screen: 'map' })}
					groupPosition="middle"
				/>
				<SettingsList
					iconBgColor="#ef4444"
					leftIcon={<Ionicons name="alert-circle-outline" size={22} color="#ffffff" />}
					label={translate(GeonexiaTranslationKeys.error_title)}
					rightIcon={<Ionicons name="chevron-forward" size={20} color="#9ca3af" />}
					handleFunction={() => setThrowError(true)}
					groupPosition="bottom"
				/>
			</ScrollView>
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContent: {
		paddingVertical: 16,
		paddingHorizontal: 16,
	},
});
