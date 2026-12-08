import React from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DatabaseTypes, interpolateTranslation } from 'repo-depkit-common';
import LoadingIndicator from '@/components/LoadingIndicator/LoadingIndicator';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import SettingsList from '@/components/SettingsList';
import { resolveSettingsGroupPosition } from '@/helper/settingsListGroupPosition';
import { useLanguage } from '@/hooks/useLanguage';
import { useTheme } from '@/hooks/useTheme';
import { TranslationKeys } from '@/locales/keys';

export type AiConnection = Pick<DatabaseTypes.AiConnections, 'id' | 'client_name' | 'redirect_host' | 'date_created' | 'date_last_used'>;

export type AiConnectionsListProps = {
	/** `null` while loading. */
	connections: AiConnection[] | null;
	onDisconnect: (connection: AiConnection) => void;
};

/**
 * The KI assistants connected to the account (rows of `ai_connections`), one row each with the last
 * use. Tapping a row asks to disconnect it. Without logic, so the playbook can show it with example data.
 */
const AiConnectionsList = ({ connections, onDisconnect }: AiConnectionsListProps) => {
	const { theme } = useTheme();
	const { translate, language } = useLanguage();

	if (connections === null) {
		return <LoadingIndicator color={theme.screen.text} />;
	}
	if (connections.length === 0) {
		return <MyMarkdownProjectColored content={translate(TranslationKeys.ai_assistants_none)} />;
	}

	const formatDate = (value: string | null | undefined) => (value ? new Date(value).toLocaleDateString(language || undefined) : null);

	return (
		<>
			{connections.map((connection, index) => {
				const lastUsed = formatDate(connection.date_last_used);
				const value = lastUsed ? interpolateTranslation(translate(TranslationKeys.ai_assistants_last_used), { date: lastUsed }) : (connection.redirect_host ?? undefined);
				return (
					<SettingsList
						key={connection.id}
						leftIcon={<MaterialCommunityIcons name="robot-outline" size={24} color={theme.screen.icon} />}
						label={connection.client_name || connection.redirect_host || connection.id}
						value={value}
						stackedValue
						rightIcon={<MaterialCommunityIcons name="link-off" size={22} color={theme.screen.icon} />}
						handleFunction={() => onDisconnect(connection)}
						groupPosition={resolveSettingsGroupPosition(index, connections.length)}
					/>
				);
			})}
		</>
	);
};

export default AiConnectionsList;
