import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import { useDispatch } from 'react-redux';
import { AiConnectHelper, CollectionNames } from 'repo-depkit-common';
import AiConnectionsList, { type AiConnection } from '@/components/AiConnectionsList';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import ProjectButton from '@/components/ProjectButton';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import SettingsList from '@/components/SettingsList';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import Server from '@/constants/ServerUrl';
import { authorizedFetch } from '@/helper/authorizedFetch';
import { performLogout } from '@/helper/logoutHelper';
import { UserHelper } from '@/helper/UserHelper';
import { useLanguage } from '@/hooks/useLanguage';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import { useTheme } from '@/hooks/useTheme';
import useToast from '@/hooks/useToast';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';

const CONNECTIONS_PATH = '/items/' + CollectionNames.AI_CONNECTIONS;
const CONNECTIONS_QUERY = '?fields=id,client_name,redirect_host,date_created,date_last_used&sort=-date_created&limit=-1';

/** Tokens and urls have no spaces - zero-width spaces let a long one wrap inside its row. Display only, the copy keeps the raw value. */
function makeWrappable(value: string): string {
	return value.match(/.{1,16}/g)?.join('​') ?? value;
}

/**
 * KI assistants: the address to enter in Claude, ChatGPT and others, and the list of assistants that
 * are connected to the account (rows of `ai_connections`), each with a way to disconnect it.
 * The connecting itself happens in the assistant and on the consent page `/public/ai-connect`.
 */
const AiAssistants = () => {
	useSetPageTitle(TranslationKeys.ai_assistants);
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const toast = useToast();
	const router = useRouter();
	const dispatch = useDispatch();
	const { show: showModal, close: closeModal } = useMyScrollViewModal();
	const { loggedIn, user } = useAppSelector((state) => state.authReducer);
	const hasAccount = loggedIn && !!user && !UserHelper.isAnonymousUser(user);
	const [connections, setConnections] = useState<AiConnection[] | null>(null);
	const serverUrl = AiConnectHelper.buildMcpServerUrl(Server.ServerUrl);

	const loadConnections = useCallback(async () => {
		if (!hasAccount) {
			setConnections([]);
			return;
		}
		try {
			const response = await authorizedFetch(CONNECTIONS_PATH + CONNECTIONS_QUERY);
			const json = response.ok ? await response.json() : null;
			setConnections(Array.isArray(json?.data) ? (json.data as AiConnection[]) : []);
		} catch (error) {
			console.error('ai-assistants: could not load connections', error);
			setConnections([]);
		}
	}, [hasAccount]);

	useEffect(() => {
		void loadConnections();
	}, [loadConnections]);

	const copyServerUrl = async () => {
		await Clipboard.setStringAsync(serverUrl);
		toast(translate(TranslationKeys.copied), 'success');
	};

	const disconnect = async (connection: AiConnection) => {
		closeModal();
		try {
			const response = await authorizedFetch(CONNECTIONS_PATH + '/' + encodeURIComponent(connection.id), { method: 'DELETE' });
			if (!response.ok) {
				throw new Error('delete failed with status ' + response.status);
			}
			setConnections((current) => (current ?? []).filter((entry) => entry.id !== connection.id));
		} catch (error) {
			console.error('ai-assistants: could not disconnect', error);
			toast(translate(TranslationKeys.error), 'error');
		}
	};

	const confirmDisconnect = (connection: AiConnection) => {
		showModal({
			title: translate(TranslationKeys.ai_assistants_disconnect),
			children: (
				<View style={styles.modalContent}>
					<Text style={[styles.modalText, { color: theme.screen.text }]}>{translate(TranslationKeys.ai_assistants_disconnect_confirm)}</Text>
					<ProjectButton text={translate(TranslationKeys.ai_assistants_disconnect)} onPress={() => void disconnect(connection)} style={styles.modalButton} />
					<TouchableOpacity onPress={closeModal} style={styles.modalCancel}>
						<Text style={{ color: theme.screen.text }}>{translate(TranslationKeys.cancel)}</Text>
					</TouchableOpacity>
				</View>
			),
		});
	};

	const openLogin = () => {
		if (loggedIn) {
			void performLogout(dispatch, router);
		} else {
			router.push('/(auth)/login');
		}
	};

	const renderConnections = () => {
		if (!hasAccount) {
			return (
				<>
					<MyMarkdownProjectColored content={translate(TranslationKeys.ai_assistants_login_required)} />
					<SettingsList leftIcon={<MaterialCommunityIcons name="login" size={24} color={theme.screen.icon} />} title={translate(TranslationKeys.sign_in)} handleFunction={openLogin} groupPosition="single" />
				</>
			);
		}
		return <AiConnectionsList connections={connections} onDisconnect={confirmDisconnect} />;
	};

	return (
		<ScrollView style={{ ...styles.container, backgroundColor: theme.screen.background }} contentContainerStyle={{ backgroundColor: theme.screen.background }}>
			<View style={styles.content}>
				<MyMarkdownProjectColored content={translate(TranslationKeys.ai_assistants_intro)} />

				<SettingsGroupTitle>{translate(TranslationKeys.ai_assistants_server_url)}</SettingsGroupTitle>
				<View style={styles.group}>
					<SettingsList title={makeWrappable(serverUrl)} noIconIndent rightIcon={<MaterialCommunityIcons name="content-copy" size={22} color={theme.screen.icon} />} handleFunction={() => void copyServerUrl()} groupPosition="single" />
					<View style={styles.steps}>
						<MyMarkdownProjectColored content={translate(TranslationKeys.ai_assistants_steps)} />
					</View>
				</View>

				<SettingsGroupTitle>{translate(TranslationKeys.ai_assistants_connected)}</SettingsGroupTitle>
				<View style={styles.group}>{renderConnections()}</View>
			</View>
		</ScrollView>
	);
};

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		width: '100%',
		padding: 20,
	},
	group: {
		marginBottom: 20,
	},
	steps: {
		marginTop: 12,
	},
	modalContent: {
		gap: 12,
	},
	modalText: {
		fontSize: 16,
		fontFamily: 'Poppins_400Regular',
	},
	modalButton: {
		marginVertical: 0,
	},
	modalCancel: {
		alignSelf: 'center',
		paddingVertical: 6,
	},
});

export default AiAssistants;
