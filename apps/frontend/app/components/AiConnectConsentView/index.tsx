import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { AiConnectHelper, interpolateTranslation, type AiConnectRequestInfo } from 'repo-depkit-common';
import LoadingIndicator from '@/components/LoadingIndicator/LoadingIndicator';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import ProjectButton from '@/components/ProjectButton';
import SettingsList from '@/components/SettingsList';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { TranslationKeys } from '@/locales/keys';

export type AiConnectConsentState = { kind: 'loading' } | { kind: 'expired' } | { kind: 'ready'; info: AiConnectRequestInfo } | { kind: 'redirecting' } | { kind: 'error' };

export type AiConnectConsentViewProps = {
	state: AiConnectConsentState;
	/** Signed in with a real account (not anonymous): only then allow and deny are offered. */
	hasAccount: boolean;
	isSubmitting: boolean;
	/** Called with `AiConnectHelper.CONSENT_SUB_PATH` or `AiConnectHelper.DENY_SUB_PATH`. */
	decide: (subPath: string) => void;
	openLogin: () => void;
};

/**
 * What the consent page `/public/ai-connect` shows: who asks, what the assistant may read and what
 * not, the privacy hint, and allow or deny. Without logic, so the playbook can show every state.
 */
const AiConnectConsentView = ({ state, hasAccount, isSubmitting, decide, openLogin }: AiConnectConsentViewProps) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();

	const renderMessage = (key: TranslationKeys, icon: React.ComponentProps<typeof MaterialCommunityIcons>['name']) => (
		<View style={styles.message}>
			<MaterialCommunityIcons name={icon} size={48} color={theme.screen.icon} />
			<MyMarkdownProjectColored content={translate(key)} />
		</View>
	);

	const renderBullet = (icon: React.ComponentProps<typeof MaterialCommunityIcons>['name'], key: TranslationKeys) => (
		<View style={styles.bullet}>
			<MaterialCommunityIcons name={icon} size={22} color={theme.screen.icon} style={styles.bulletIcon} />
			<View style={styles.bulletText}>
				<MyMarkdownProjectColored content={translate(key)} />
			</View>
		</View>
	);

	const renderContent = () => {
		if (state.kind === 'loading') {
			return <LoadingIndicator color={theme.screen.text} />;
		}
		if (state.kind === 'expired') {
			return renderMessage(TranslationKeys.ai_connect_request_expired, 'timer-sand-complete');
		}
		if (state.kind === 'error') {
			return renderMessage(TranslationKeys.ai_connect_error, 'alert-circle-outline');
		}
		if (state.kind === 'redirecting') {
			return renderMessage(TranslationKeys.ai_connect_redirecting, 'check-circle-outline');
		}
		const { info } = state;
		return (
			<>
				<View style={styles.header}>
					<MaterialCommunityIcons name="robot-outline" size={56} color={theme.screen.icon} />
					<MyMarkdownProjectColored content={interpolateTranslation(translate(TranslationKeys.ai_connect_request_intro), { client: info.clientName || info.redirectHost })} />
					<Text style={[styles.host, { color: theme.modal.placeholder }]}>{interpolateTranslation(translate(TranslationKeys.ai_connect_redirect_host), { host: info.redirectHost })}</Text>
				</View>
				{renderBullet('check-circle-outline', TranslationKeys.ai_connect_shared_data)}
				{renderBullet('shield-lock-outline', TranslationKeys.ai_connect_not_shared)}
				{renderBullet('information-outline', TranslationKeys.ai_connect_privacy_hint)}
				{hasAccount ? (
					<View style={styles.actions}>
						{isSubmitting ? (
							<LoadingIndicator color={theme.screen.text} />
						) : (
							<>
								<ProjectButton text={translate(TranslationKeys.ai_connect_allow)} onPress={() => decide(AiConnectHelper.CONSENT_SUB_PATH)} style={styles.button} />
								<TouchableOpacity onPress={() => decide(AiConnectHelper.DENY_SUB_PATH)} style={styles.deny} accessibilityRole="button">
									<Text style={[styles.denyText, { color: theme.screen.text }]}>{translate(TranslationKeys.ai_connect_deny)}</Text>
								</TouchableOpacity>
							</>
						)}
					</View>
				) : (
					<View style={styles.actions}>
						<MyMarkdownProjectColored content={translate(TranslationKeys.ai_connect_login_required)} />
						<SettingsList
							leftIcon={<MaterialCommunityIcons name="login" size={24} color={theme.screen.icon} />}
							title={translate(TranslationKeys.sign_in)}
							handleFunction={openLogin}
							groupPosition="single"
						/>
					</View>
				)}
			</>
		);
	};

	return (
		<ScrollView style={{ ...styles.container, backgroundColor: theme.screen.background }} contentContainerStyle={{ backgroundColor: theme.screen.background }}>
			<View style={styles.content}>{renderContent()}</View>
		</ScrollView>
	);
};

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		width: '100%',
		maxWidth: 560,
		alignSelf: 'center',
		padding: 20,
		gap: 12,
	},
	header: {
		alignItems: 'center',
		gap: 8,
		marginBottom: 8,
	},
	host: {
		fontSize: 13,
		fontFamily: 'Poppins_400Regular',
		textAlign: 'center',
	},
	bullet: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 10,
	},
	bulletIcon: {
		// Markdown puts a margin above its paragraph, the icon follows the first line.
		marginTop: 14,
	},
	bulletText: {
		flex: 1,
	},
	actions: {
		marginTop: 12,
		gap: 8,
	},
	button: {
		marginVertical: 0,
	},
	deny: {
		alignSelf: 'center',
		paddingVertical: 10,
		paddingHorizontal: 16,
	},
	denyText: {
		fontSize: 15,
		fontFamily: 'Poppins_400Regular',
	},
	message: {
		alignItems: 'center',
		gap: 12,
		paddingVertical: 24,
	},
});

export default AiConnectConsentView;
