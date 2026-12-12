import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { CustomMarkdown, useTheme } from 'repo-depkit-common-ui';
import { getPrivacyPolicyMarkdown } from '../../constants/PrivacyPolicy';
import { GEONEXIA_BLUE } from '../../components/StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

export default function PrivacyPolicyScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();

	return (
		<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.content}>
			<View style={styles.column}>
				<View style={styles.intro}>
					<View style={styles.badge}>
						<MaterialCommunityIcons name="hexagon" size={40} color={GEONEXIA_BLUE} style={StyleSheet.absoluteFill} />
						<MaterialCommunityIcons name="shield-lock-outline" size={18} color="#ffffff" />
					</View>
					<Text style={[styles.subtitle, { color: theme.screen.placeholder }]}>
						{translate(GeonexiaTranslationKeys.settings_legal_privacy_subtitle)}
					</Text>
				</View>
				<CustomMarkdown content={getPrivacyPolicyMarkdown()} accentColor={GEONEXIA_BLUE} collapsibleSections />
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		paddingHorizontal: 16,
		paddingTop: 16,
		paddingBottom: 40,
	},
	column: {
		width: '100%',
		maxWidth: 720,
		alignSelf: 'center',
	},
	intro: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginBottom: 14,
		paddingHorizontal: 4,
	},
	badge: {
		width: 40,
		height: 40,
		alignItems: 'center',
		justifyContent: 'center',
	},
	subtitle: {
		flex: 1,
		fontSize: 14,
		fontWeight: '600',
	},
});
