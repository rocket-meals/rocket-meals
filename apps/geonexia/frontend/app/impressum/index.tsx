import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getImpressumMarkdown } from 'repo-depkit-common';
import { CustomMarkdown, useTheme } from 'repo-depkit-common-ui';
import { GEONEXIA_BLUE } from '../../components/StartupLoader';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

export default function ImpressumScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();

	return (
		<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.content}>
			<View style={styles.column}>
				<View style={styles.intro}>
					<View style={styles.badge}>
						<MaterialCommunityIcons name="hexagon" size={40} color={GEONEXIA_BLUE} style={StyleSheet.absoluteFill} />
						<MaterialCommunityIcons name="domain" size={18} color="#ffffff" />
					</View>
					<Text style={[styles.subtitle, { color: theme.screen.placeholder }]}>
						{translate(GeonexiaTranslationKeys.settings_legal_imprint_subtitle)}
					</Text>
				</View>
				<View style={[styles.card, { backgroundColor: theme.screen.iconBg }]}>
					<CustomMarkdown content={getImpressumMarkdown()} accentColor={GEONEXIA_BLUE} />
				</View>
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
	card: {
		borderRadius: 16,
		paddingHorizontal: 18,
		paddingVertical: 16,
	},
});
