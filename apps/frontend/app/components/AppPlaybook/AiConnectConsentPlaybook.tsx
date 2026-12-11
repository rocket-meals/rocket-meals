import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { AiConnectConsentContent } from 'repo-depkit-common';
import AiConnectConsentView from '@/components/AiConnectConsent/AiConnectConsentView';
import useCustomerConfig from '@/hooks/useCustomerConfig';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { ServerInfoHelper } from '@/helper/ServerInfoHelper';
import { getImageUrl } from '@/constants/HelperFunctions';
import { useAppSelector } from '@/redux/hooks';

/**
 * Playbook page of the consent "Claude verbinden mit App" with an example request of Claude. The real
 * screen (`/public/ai-connect?request=<id>`) needs an open request of the backend.
 */
const AiConnectConsentPlaybook = () => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const customerConfig = useCustomerConfig();
	const { serverInfo, primaryColor } = useAppSelector((state) => state.settings);
	const appName = ServerInfoHelper.getServerName(serverInfo || {}, customerConfig);
	const logo = serverInfo?.info?.project?.project_logo;
	const branding = { appName, logoUrl: logo ? getImageUrl(logo) ?? null : null, color: primaryColor };
	const content = AiConnectConsentContent.build(
		{ request: { clientName: 'Claude', redirectHost: 'claude.ai', redirectUri: 'https://claude.ai/api/mcp/auth_callback' }, appName, accountLabel: 'max.mustermann@example.com' },
		(key) => translate(key)
	);
	return (
		<ScrollView style={{ backgroundColor: theme.screen.background }} contentContainerStyle={styles.content}>
			<AiConnectConsentView content={content} branding={branding} onAllow={() => {}} onDeny={() => {}} />
		</ScrollView>
	);
};

const styles = StyleSheet.create({
	content: {
		padding: 16,
	},
});

export default AiConnectConsentPlaybook;
