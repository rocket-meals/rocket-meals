import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { AiConnectConsentContentValue, AiConnectTextPart } from 'repo-depkit-common';
import MyImage from '@/components/MyImage';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';
import { darkTheme } from '@/styles/themes';
import ClaudeSymbol from '@/assets/icons/brands/claude-symbol.svg';
import OpenAiSymbol from '@/assets/icons/brands/openai-symbol.svg';

/** Name, Logo und Farbe der App, wie sie `GET /ai-connect/app-consent` liefert. */
export type AiConnectConsentBranding = { appName: string; logoUrl: string | null; color: string | null };

type Props = {
	content: AiConnectConsentContentValue;
	branding: AiConnectConsentBranding;
	onAllow: () => void;
	onDeny: () => void;
	/** Während die Antwort zum Backend geht: Knöpfe gesperrt, Spinner im gewählten Knopf. */
	pending?: 'allow' | 'deny' | null;
};

const WARNING_COLORS = { light: { background: '#fef3c7', text: '#78350f' }, dark: { background: '#422006', text: '#fde68a' } };

/**
 * Die Zustimmung "Claude verbinden mit App" in der App. Den Inhalt baut `AiConnectConsentContent` aus
 * `repo-depkit-common`, dieselbe Quelle wie die Seite des Backends. Hier wird er nur gezeichnet.
 */
const AiConnectConsentView: React.FC<Props> = ({ content, branding, onAllow, onDeny, pending = null }) => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector((state) => state.settings.primaryColor);
	// Same decision as useTheme (selected mode or the system appearance).
	const isDark = theme === darkTheme;
	const warning = isDark ? WARNING_COLORS.dark : WARNING_COLORS.light;
	const textColor = theme.screen.text;
	const mutedColor = theme.screen.placeholder;
	const borderColor = isDark ? '#3f3f46' : '#d4d4d8';
	const checkColor = isDark ? '#4ade80' : '#15803d';
	const isBusy = pending !== null;

	const renderParts = (parts: AiConnectTextPart[], style: object) => (
		<Text style={[style, { color: textColor }]}>
			{parts.map((part, index) => (
				<Text key={index} style={part.strong ? styles.strong : undefined}>
					{part.text}
				</Text>
			))}
		</Text>
	);

	const assistantIcon =
		content.assistant.icon === 'claude' ? (
			<ClaudeSymbol width={28} height={28} />
		) : content.assistant.icon === 'openai' ? (
			<OpenAiSymbol width={28} height={28} fill={textColor} />
		) : (
			<Text style={[styles.letter, { color: textColor }]}>{content.assistant.name.slice(0, 1).toUpperCase()}</Text>
		);

	return (
		<View style={styles.container}>
			<View style={styles.logos}>
				<View style={[styles.logo, { borderColor, backgroundColor: theme.screen.iconBg }]}>{assistantIcon}</View>
				<View style={styles.dots}>
					{[0, 1, 2].map((dot) => (
						<View key={dot} style={[styles.dot, { backgroundColor: mutedColor }]} />
					))}
				</View>
				{branding.logoUrl ? (
					<MyImage remote_image_url={branding.logoUrl} style={styles.projectLogo} contentFit="contain" />
				) : (
					<View style={[styles.logo, { backgroundColor: branding.color ?? primaryColor, borderColor: branding.color ?? primaryColor }]}>
						<Text style={[styles.letter, { color: '#ffffff' }]}>{branding.appName.slice(0, 1).toUpperCase()}</Text>
					</View>
				)}
			</View>

			{renderParts(content.title, styles.title)}
			{content.clientHint ? <Text style={[styles.paragraph, { color: mutedColor }]}>{content.clientHint}</Text> : null}
			{renderParts(content.scopeIntro, styles.paragraph)}

			<View style={styles.scopes}>
				{content.scopes.map((scope) => (
					<View key={scope} style={styles.scope}>
						<MaterialCommunityIcons name="check" size={18} color={checkColor} style={styles.scopeIcon} />
						<Text style={[styles.scopeText, { color: textColor }]}>{scope}</Text>
					</View>
				))}
			</View>

			<View style={[styles.warning, { backgroundColor: warning.background }]}>
				<MaterialCommunityIcons name="alert" size={18} color={warning.text} />
				<Text style={[styles.warningText, { color: warning.text }]}>{content.warning}</Text>
			</View>

			<View style={[styles.redirect, { borderColor }]}>
				<Text style={[styles.small, { color: mutedColor }]}>{content.redirectLabel}</Text>
				<Text style={[styles.small, styles.strong, { color: textColor }]}>{content.redirectUri}</Text>
			</View>

			<View style={styles.actions}>
				<TouchableOpacity accessibilityRole="button" disabled={isBusy} onPress={onDeny} style={[styles.button, { borderColor }]}>
					{pending === 'deny' ? <ActivityIndicator color={textColor} /> : <Text style={[styles.buttonText, { color: textColor }]}>{content.deny}</Text>}
				</TouchableOpacity>
				<TouchableOpacity accessibilityRole="button" disabled={isBusy} onPress={onAllow} style={[styles.button, { backgroundColor: primaryColor, borderColor: primaryColor }]}>
					{pending === 'allow' ? <ActivityIndicator color="#ffffff" /> : <Text style={[styles.buttonText, { color: '#ffffff' }]}>{content.allow}</Text>}
				</TouchableOpacity>
			</View>

			{content.signedInAs ? <Text style={[styles.small, styles.center, { color: mutedColor }]}>{content.signedInAs}</Text> : null}
			<Text style={[styles.small, { color: mutedColor }]}>{content.privacyHint}</Text>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		width: '100%',
		maxWidth: 460,
		alignSelf: 'center',
		gap: 10,
	},
	logos: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 10,
		marginBottom: 4,
	},
	logo: {
		width: 48,
		height: 48,
		borderRadius: 12,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		overflow: 'hidden',
	},
	projectLogo: {
		width: 48,
		height: 48,
		borderRadius: 12,
	},
	letter: {
		fontSize: 22,
		fontFamily: 'Poppins_700Bold',
	},
	dots: {
		flexDirection: 'row',
		gap: 4,
	},
	dot: {
		width: 5,
		height: 5,
		borderRadius: 3,
		opacity: 0.5,
	},
	title: {
		fontSize: 18,
		fontFamily: 'Poppins_400Regular',
		textAlign: 'center',
	},
	strong: {
		fontFamily: 'Poppins_700Bold',
	},
	paragraph: {
		fontSize: 14,
		fontFamily: 'Poppins_400Regular',
	},
	scopes: {
		gap: 4,
	},
	scope: {
		flexDirection: 'row',
		gap: 8,
	},
	scopeIcon: {
		marginTop: 1,
	},
	scopeText: {
		flex: 1,
		fontSize: 14,
		fontFamily: 'Poppins_400Regular',
	},
	warning: {
		flexDirection: 'row',
		gap: 8,
		padding: 10,
		borderRadius: 10,
	},
	warningText: {
		flex: 1,
		fontSize: 13,
		fontFamily: 'Poppins_700Bold',
	},
	redirect: {
		borderWidth: 1,
		borderRadius: 10,
		paddingVertical: 8,
		paddingHorizontal: 12,
	},
	small: {
		fontSize: 12,
		fontFamily: 'Poppins_400Regular',
	},
	center: {
		textAlign: 'center',
	},
	actions: {
		flexDirection: 'row',
		gap: 10,
	},
	button: {
		flex: 1,
		minHeight: 44,
		borderRadius: 10,
		borderWidth: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 12,
	},
	buttonText: {
		fontSize: 14,
		fontFamily: 'Poppins_700Bold',
	},
});

export default AiConnectConsentView;
