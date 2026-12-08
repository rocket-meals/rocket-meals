import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SettingsList, SettingsListGroupTitle } from 'repo-depkit-common-ui';

import AiConnectConsentView, { type AiConnectConsentState } from '@/components/AiConnectConsentView';
import AiConnectionsList, { type AiConnection } from '@/components/AiConnectionsList';
import { useTheme } from '@/hooks/useTheme';

const EXAMPLE_INFO = { clientName: 'Claude', redirectHost: 'claude.ai' };

const EXAMPLE_CONNECTIONS: AiConnection[] = [
	{ id: 'example-1', client_name: 'Claude', redirect_host: 'claude.ai', date_created: '2026-12-01T10:00:00Z', date_last_used: '2026-12-09T08:15:00Z' },
	{ id: 'example-2', client_name: 'ChatGPT', redirect_host: 'chatgpt.com', date_created: '2026-12-05T18:30:00Z', date_last_used: null },
];

type Variant = 'consent' | 'consent-login' | 'expired' | 'redirecting' | 'connections';

const VARIANTS: { key: Variant; label: string }[] = [
	{ key: 'consent', label: 'Consent, signed in' },
	{ key: 'consent-login', label: 'Consent, not signed in' },
	{ key: 'expired', label: 'Request expired' },
	{ key: 'redirecting', label: 'After allowing' },
	{ key: 'connections', label: 'Connected assistants (settings)' },
];

function stateFor(variant: Variant): AiConnectConsentState {
	if (variant === 'expired') {
		return { kind: 'expired' };
	}
	if (variant === 'redirecting') {
		return { kind: 'redirecting' };
	}
	return { kind: 'ready', info: EXAMPLE_INFO };
}

/**
 * Playbook page of connecting a KI assistant (`ai-connect`): the consent page `/public/ai-connect` in
 * its states and the list of connected assistants in the settings, with example data. The real page
 * needs a request the backend only creates when an assistant starts connecting. Developer page, so its
 * own texts are not translated, like the rest of the playbook.
 */
const AiConnectPlaybook = () => {
	const { theme } = useTheme();
	const [variant, setVariant] = useState<Variant>('consent');
	const [lastAction, setLastAction] = useState('-');

	return (
		<View style={styles.container}>
			<SettingsListGroupTitle title="Variant" />
			{VARIANTS.map((entry, index) => (
				<SettingsList
					key={entry.key}
					title={entry.label}
					value={entry.key === variant ? '✓' : undefined}
					handleFunction={() => setVariant(entry.key)}
					groupPosition={index === 0 ? 'top' : index === VARIANTS.length - 1 ? 'bottom' : 'middle'}
				/>
			))}
			<Text style={[styles.lastAction, { color: theme.screen.text }]}>Last action: {lastAction}</Text>
			<View style={[styles.preview, { borderColor: theme.screen.icon }]}>
				{variant === 'connections' ? (
					<AiConnectionsList connections={EXAMPLE_CONNECTIONS} onDisconnect={(connection) => setLastAction('disconnect ' + connection.client_name)} />
				) : (
					<AiConnectConsentView state={stateFor(variant)} hasAccount={variant !== 'consent-login'} isSubmitting={false} decide={(subPath) => setLastAction('decide ' + subPath)} openLogin={() => setLastAction('open login')} />
				)}
			</View>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		gap: 8,
	},
	lastAction: {
		fontSize: 12,
		marginVertical: 8,
	},
	preview: {
		borderWidth: 1,
		borderStyle: 'dashed',
		borderRadius: 12,
		padding: 8,
	},
});

export default AiConnectPlaybook;
