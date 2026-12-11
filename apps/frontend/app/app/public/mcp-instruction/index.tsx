import React, { useCallback, useEffect, useRef, useState } from 'react';
import { resolveSettingsGroupPosition } from '@/helper/settingsListGroupPosition';
import { ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { MaterialCommunityIcons, Octicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDispatch } from 'react-redux';
import { McpAccessHelper, McpInstructionHelper, type McpAccessMode, type McpHttpClient, type McpProvider, type McpProviderOption } from 'repo-depkit-common';
import { CollapsibleView } from 'repo-depkit-common-ui';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import useToast from '@/hooks/useToast';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import useCustomerConfig from '@/hooks/useCustomerConfig';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';
import SettingsList from '@/components/SettingsList';
import SettingsGroupTitle from '@/components/SettingsGroupTitle';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import { ServerInfoHelper } from '@/helper/ServerInfoHelper';
import { UserHelper } from '@/helper/UserHelper';
import { authorizedFetch } from '@/helper/authorizedFetch';
import { myContrastColor } from '@/helper/ColorHelper';
import Server from '@/constants/ServerUrl';
import ClaudeSymbol from '@/assets/icons/brands/claude-symbol.svg';
import OpenAiSymbol from '@/assets/icons/brands/openai-symbol.svg';
import { performLogout } from '@/helper/logoutHelper';
import { AiConnectHandoffHelper } from '@/helper/AiConnectHandoffHelper';

type ProviderLogoProps = { size: number; color: string };

/**
 * Brand symbols, used exactly as the companies provide them and only to identify their service
 * (OpenAI/Anthropic brand rules) - not recolored, not on our primary color. OpenAI's symbol has no
 * own color: OpenAI offers it in black and in white, so it takes the text color of the theme.
 * Providers, steps and the token flow come from `McpInstructionHelper`, shared with the Directus module.
 */
const PROVIDER_LOGOS: Record<McpProvider, (props: ProviderLogoProps) => React.ReactNode> = {
	openai: ({ size, color }) => <OpenAiSymbol width={size} height={size} fill={color} />,
	claude: ({ size }) => <ClaudeSymbol width={size} height={size} />,
	other: ({ size, color }) => <MaterialCommunityIcons name="dots-horizontal-circle-outline" size={size} color={color} />,
};

async function readJsonResponse(response: Response): Promise<unknown> {
	if (!response.ok) {
		throw new Error('MCP request ' + response.url + ' failed with status ' + response.status);
	}
	return await response.json();
}

/** The app's way to the server for `McpInstructionHelper`: `fetch` with the token of the signed-in user. */
const mcpHttpClient: McpHttpClient = {
	get: async (path) => readJsonResponse(await authorizedFetch(path)),
	patch: async (path, body) =>
		readJsonResponse(await authorizedFetch(path, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })),
	// Only the public MCP user is posted to - no login needed, the token is public anyway.
	post: async (path) => readJsonResponse(await fetch(Server.ServerUrl + path, { method: 'POST' })),
};

const { ASSISTANT_PARAM, LEGACY_ASSISTANT_PARAM } = McpInstructionHelper;

/** Tokens have no spaces - zero-width spaces let a long one wrap inside its row. Display only, the copy keeps the raw value. */
function makeWrappable(value: string): string {
	return value.match(/.{1,16}/g)?.join('​') ?? value;
}

const McpInstruction = () => {
	useSetPageTitle(TranslationKeys.mcp_instruction);
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const toast = useToast();
	const router = useRouter();
	const dispatch = useDispatch();
	const customerConfig = useCustomerConfig();
	const { serverInfo, primaryColor, selectedTheme: mode } = useAppSelector((state) => state.settings);
	const contrastColor = myContrastColor(primaryColor, theme, mode === 'dark');
	const { loggedIn, user } = useAppSelector((state) => state.authReducer);
	// Anonymous users ("continue without account") have no Directus user and thus no own token.
	const hasAccount = loggedIn && UserHelper.isRegisteredUser(user);

	const { [ASSISTANT_PARAM]: assistantParamValue, [LEGACY_ASSISTANT_PARAM]: legacyAssistantParamValue } = useLocalSearchParams();
	const assistantParam = assistantParamValue ?? legacyAssistantParamValue;
	const [provider, setProvider] = useState<McpProvider | null>(() => McpInstructionHelper.parseAssistantParam(assistantParam));
	const [accessMode, setAccessMode] = useState<McpAccessMode | null>(null);
	// A section folds itself away once something is picked in it (a preselected assistant starts
	// folded) and can be opened again by hand. Without a pick it always stays open.
	const [isProviderSectionCollapsed, setIsProviderSectionCollapsed] = useState(() => McpInstructionHelper.parseAssistantParam(assistantParam) !== null);
	const [isAccountSectionCollapsed, setIsAccountSectionCollapsed] = useState(false);
	// The fixed token is the same on every server; the server is still asked, in case it changed.
	const [publicToken, setPublicToken] = useState<string>(McpAccessHelper.PUBLIC_USER_TOKEN);
	const hasEnsuredPublicUser = useRef(false);

	const appName = ServerInfoHelper.getServerName(serverInfo || {}, customerConfig);
	// With the own account the assistant signs in itself (OAuth via `ai-connect`), no token to copy.
	const token = accessMode === 'public' ? publicToken : null;

	useEffect(() => {
		const providerFromParam = McpInstructionHelper.parseAssistantParam(assistantParam);
		if (providerFromParam) {
			setProvider(providerFromParam);
			setIsProviderSectionCollapsed(true);
		}
	}, [assistantParam]);

	// Without an account the server makes sure the public MCP user exists and names its token.
	useEffect(() => {
		if (accessMode !== 'public' || hasEnsuredPublicUser.current) {
			return;
		}
		hasEnsuredPublicUser.current = true;
		McpInstructionHelper.ensurePublicUser(mcpHttpClient)
			.then(setPublicToken)
			.catch((error) => {
				// The fixed token from McpAccessHelper stays in place - it is right on every up-to-date server.
				console.error('Could not ensure the public MCP user:', error);
			});
	}, [accessMode]);

	const selectProvider = (selected: McpProvider) => {
		setProvider(selected);
		setIsProviderSectionCollapsed(true);
		// Keeps the choice in the url, so the page can be shared or bookmarked as it is.
		router.setParams({ [ASSISTANT_PARAM]: selected, [LEGACY_ASSISTANT_PARAM]: undefined });
	};

	// Brand names stay as they are, only "Andere" is translated.
	const getProviderLabel = (option: McpProviderOption) => option.brandName ?? (option.labelKey ? translate(option.labelKey) : option.provider);

	const selectAccessMode = (selected: McpAccessMode) => {
		setAccessMode(selected);
		setIsAccountSectionCollapsed(true);
	};

	/** Opens the support form with the assistant already named in the title, so a ticket says where it got stuck. */
	const openSupport = () => {
		const providerOption = McpInstructionHelper.getProviderOption(provider);
		const providerLabel = providerOption ? getProviderLabel(providerOption) : '';
		const title = `${translate(TranslationKeys.mcp_instruction)} – ${providerLabel}`;
		router.push({ pathname: '/feedback-support', params: { title } });
	};

	const openLogin = () => {
		if (loggedIn) {
			// Anonymous users are "logged in" without an account - same way to the login screen as the popup events take.
			void performLogout(dispatch, router);
		} else {
			router.push('/(auth)/login');
		}
	};

	const copyToClipboard = useCallback(
		async (value: string) => {
			await Clipboard.setStringAsync(value);
			toast(translate(TranslationKeys.copied), 'success');
		},
		[toast, translate]
	);

	/** "MCP anbinden": signs the browser in with the account of the app and opens the backend page with the MCP address. */
	const openMcpPageInBrowser = () => {
		AiConnectHandoffHelper.openMcpPageInBrowser().catch((error) => {
			console.error('Could not open the MCP page of the backend:', error);
			toast(translate(TranslationKeys.ai_connect_error), 'error');
		});
	};

	/** The code the sign in page of the assistant shows: typed in here, the page then continues signed in. */
	const [pairingCode, setPairingCode] = useState('');
	const [isConfirmingPairing, setIsConfirmingPairing] = useState(false);
	/** Pastes the code copied on the sign in page. A full code (8 digits) is confirmed right away. */
	const pastePairingCode = async () => {
		const pasted = (await Clipboard.getStringAsync()).replace(/\D/g, '').slice(0, 8);
		if (pasted.length === 0) {
			toast(translate(TranslationKeys.ai_connect_app_code_invalid), 'error');
			return;
		}
		setPairingCode(pasted);
		if (pasted.length === 8) {
			confirmPairingCode(pasted);
		}
	};
	const confirmPairingCode = (value: string = pairingCode) => {
		const code = value.replace(/\D/g, '');
		if (isConfirmingPairing || code.length === 0) {
			return;
		}
		setIsConfirmingPairing(true);
		AiConnectHandoffHelper.confirmPairingCode(code)
			.then((result) => {
				if (result === 'ok') {
					setPairingCode('');
					toast(translate(TranslationKeys.ai_connect_app_code_success), 'success');
				} else {
					toast(translate(result === 'too_many_attempts' ? TranslationKeys.ai_connect_app_code_no_attempts : TranslationKeys.ai_connect_app_code_invalid), 'error');
				}
			})
			.catch((error) => {
				console.error('Could not confirm the AI connect code:', error);
				toast(translate(TranslationKeys.ai_connect_error), 'error');
			})
			.finally(() => setIsConfirmingPairing(false));
	};

	const copyValueContext = { appName, backendUrl: Server.ServerUrl, token };

	/** Just the value and a copy icon on the right - the step text above already says what it is for. */
	const renderCopyRow = (value: string, showTapHint: boolean) => (
		<>
			<SettingsList
				title={makeWrappable(value)}
				noIconIndent
				rightIcon={<MaterialCommunityIcons name="content-copy" size={22} color={theme.screen.icon} />}
				handleFunction={() => void copyToClipboard(value)}
				groupPosition="single"
			/>
			{showTapHint ? <Text style={[styles.tapHint, { color: theme.modal.placeholder }]}>{translate(TranslationKeys.mcp_tap_to_copy)}</Text> : null}
		</>
	);

	const renderRadioIcon = (isSelected: boolean) => (
		<MaterialCommunityIcons name={isSelected ? 'radiobox-marked' : 'radiobox-blank'} size={24} color={isSelected ? primaryColor : theme.screen.icon} />
	);

	const renderSectionHeader = (title: string, value: string | undefined, leftIcon: React.ReactNode, isCollapsed: boolean, toggle: () => void) => (
		<SettingsList
			iconBgColor="transparent"
			leftIcon={leftIcon}
			title={title}
			value={value}
			stackedValue
			rightIcon={<MaterialCommunityIcons name={isCollapsed ? 'chevron-down' : 'chevron-up'} size={26} color={theme.screen.icon} />}
			handleFunction={toggle}
			groupPosition="single"
		/>
	);

	const selectedProviderOption = McpInstructionHelper.getProviderOption(provider);
	const accessModeLabels: Record<McpAccessMode, string> = {
		personal: translate(TranslationKeys.mcp_connect_with_account),
		public: translate(TranslationKeys.mcp_continue_without_account),
	};
	const accessModeIcons: Record<McpAccessMode, React.ComponentProps<typeof MaterialCommunityIcons>['name']> = {
		personal: 'login',
		public: 'earth',
	};
	const isProviderCollapsed = isProviderSectionCollapsed && provider !== null;
	const isAccountCollapsed = isAccountSectionCollapsed && accessMode !== null;

	const renderAccessChoice = () => (
		<>
			<MyMarkdownProjectColored content={translate(hasAccount ? TranslationKeys.mcp_access_choice_question : TranslationKeys.mcp_access_no_account_hint)} />
			<View style={styles.choiceGroup}>
				{hasAccount ? (
					<SettingsList
						leftIcon={<MaterialCommunityIcons name="login" size={24} color={theme.screen.icon} />}
						title={translate(TranslationKeys.mcp_connect_with_account)}
						rightIcon={renderRadioIcon(accessMode === 'personal')}
						handleFunction={() => selectAccessMode('personal')}
						groupPosition="top"
					/>
				) : (
					<SettingsList
						leftIcon={<MaterialCommunityIcons name="login" size={24} color={theme.screen.icon} />}
						title={`${translate(TranslationKeys.sign_in)} / ${translate(TranslationKeys.create_account)}`}
						rightIcon={<Octicons name="chevron-right" size={24} color={theme.screen.icon} />}
						handleFunction={openLogin}
						groupPosition="top"
					/>
				)}
				<SettingsList
					leftIcon={<MaterialCommunityIcons name="earth" size={24} color={theme.screen.icon} />}
					title={translate(TranslationKeys.mcp_continue_without_account)}
					rightIcon={renderRadioIcon(accessMode === 'public')}
					handleFunction={() => selectAccessMode('public')}
					groupPosition="bottom"
				/>
			</View>
		</>
	);

	const renderSteps = () => {
		if (!provider || !accessMode) {
			return null;
		}
		const steps = McpInstructionHelper.getStepsForConnectMode(provider, accessMode === 'personal' ? 'oauth' : 'public');
		const firstCopyIndex = steps.findIndex((step) => !!step.copy);
		return (
			<>
				<SettingsGroupTitle>{translate(TranslationKeys.mcp_steps_title)}</SettingsGroupTitle>
				<View style={styles.groupContainer}>
					{steps.map((step, index) => {
						const copyValue = step.copy ? McpInstructionHelper.getCopyValue(step.copy, copyValueContext) : null;
						return (
							<View key={step.textKey} style={styles.step}>
								<View style={styles.stepRow}>
									<View style={[styles.stepNumber, { backgroundColor: primaryColor }]}>
										<Text style={[styles.stepNumberText, { color: contrastColor }]}>{index + 1}</Text>
									</View>
									<View style={styles.stepText}>
										<MyMarkdownProjectColored content={translate(step.textKey)} />
									</View>
								</View>
								{copyValue ? <View style={styles.stepCopy}>{renderCopyRow(copyValue, index === firstCopyIndex)}</View> : null}
							</View>
						);
					})}
					<TouchableOpacity style={styles.support} onPress={openSupport} accessibilityRole="link">
						<MaterialCommunityIcons name="lifebuoy" size={16} color={theme.modal.placeholder} />
						<Text style={[styles.supportText, { color: theme.modal.placeholder }]}>{translate(TranslationKeys.mcp_step_problems)}</Text>
					</TouchableOpacity>
				</View>
			</>
		);
	};

	return (
		<ScrollView style={{ ...styles.container, backgroundColor: theme.screen.background }} contentContainerStyle={{ backgroundColor: theme.screen.background }}>
			<View style={styles.content}>
				<MyMarkdownProjectColored content={translate(TranslationKeys.mcp_instruction_intro)} />

				{hasAccount ? (
					<View style={styles.groupContainer}>
						<SettingsList
							iconBgColor={primaryColor}
							leftIcon={<MaterialCommunityIcons name="link-variant" size={24} color={contrastColor} />}
							title={translate(TranslationKeys.ai_connect_mcp_button)}
							rightIcon={<MaterialCommunityIcons name="open-in-new" size={24} color={theme.screen.icon} />}
							handleFunction={openMcpPageInBrowser}
							groupPosition="single"
						/>
						<Text style={[styles.tapHint, { color: theme.modal.placeholder }]}>{translate(TranslationKeys.ai_connect_mcp_button_hint)}</Text>
						<View style={styles.loginCodeGroup}>
							<SettingsGroupTitle>{translate(TranslationKeys.ai_connect_app_code_show)}</SettingsGroupTitle>
							<Text style={[styles.tapHint, { color: theme.modal.placeholder }]}>{translate(TranslationKeys.ai_connect_app_code_app_hint)}</Text>
							<View style={styles.loginCodeRow}>
								<TextInput
									style={[styles.loginCodeInput, { color: theme.screen.text, borderColor: theme.screen.icon, backgroundColor: theme.screen.background }]}
									value={pairingCode}
									onChangeText={setPairingCode}
									placeholder="1234 5678"
									placeholderTextColor={theme.modal.placeholder}
									keyboardType="number-pad"
									autoComplete="one-time-code"
									textContentType="oneTimeCode"
									maxLength={12}
									returnKeyType="done"
									onSubmitEditing={() => confirmPairingCode()}
									accessibilityLabel={translate(TranslationKeys.ai_connect_app_code_show)}
								/>
								<TouchableOpacity
									style={[styles.loginCodePaste, { borderColor: theme.screen.icon }]}
									onPress={() => void pastePairingCode()}
									disabled={isConfirmingPairing}
									accessibilityRole="button"
									accessibilityLabel={translate(TranslationKeys.paste)}
								>
									<MaterialCommunityIcons name="content-paste" size={22} color={theme.screen.icon} />
								</TouchableOpacity>
								<TouchableOpacity
									style={[styles.loginCodeButton, { backgroundColor: primaryColor, opacity: isConfirmingPairing ? 0.6 : 1 }]}
									onPress={() => confirmPairingCode()}
									disabled={isConfirmingPairing}
									accessibilityRole="button"
								>
									<Text style={[styles.loginCodeButtonText, { color: contrastColor }]}>{translate(TranslationKeys.sign_in)}</Text>
								</TouchableOpacity>
							</View>
						</View>
					</View>
				) : null}

				<View style={styles.groupContainer}>
					{renderSectionHeader(
						translate(TranslationKeys.mcp_provider),
						selectedProviderOption ? getProviderLabel(selectedProviderOption) : undefined,
						selectedProviderOption ? (
							PROVIDER_LOGOS[selectedProviderOption.provider]({ size: 24, color: theme.screen.text })
						) : (
							<MaterialCommunityIcons name="robot-outline" size={24} color={theme.screen.text} />
						),
						isProviderCollapsed,
						() => setIsProviderSectionCollapsed(!isProviderCollapsed)
					)}
					<CollapsibleView collapsed={isProviderCollapsed}>
						<View style={styles.sectionContent}>
							<MyMarkdownProjectColored content={translate(TranslationKeys.mcp_choose_provider)} />
							<View style={styles.choiceGroup}>
								{McpInstructionHelper.PROVIDERS.map((option, index) => {
									const groupPosition = resolveSettingsGroupPosition(index, McpInstructionHelper.PROVIDERS.length);
									return (
										<SettingsList
											key={option.provider}
											iconBgColor="transparent"
											leftIcon={PROVIDER_LOGOS[option.provider]({ size: 24, color: theme.screen.text })}
											title={getProviderLabel(option)}
											rightIcon={renderRadioIcon(option.provider === provider)}
											handleFunction={() => selectProvider(option.provider)}
											groupPosition={groupPosition}
										/>
									);
								})}
							</View>
						</View>
					</CollapsibleView>
				</View>

				{provider ? (
					<View style={styles.groupContainer}>
						{renderSectionHeader(
							translate(TranslationKeys.mcp_account),
							accessMode ? accessModeLabels[accessMode] : undefined,
							<MaterialCommunityIcons name={accessMode ? accessModeIcons[accessMode] : 'account-question-outline'} size={24} color={theme.screen.text} />,
							isAccountCollapsed,
							() => setIsAccountSectionCollapsed(!isAccountCollapsed)
						)}
						<CollapsibleView collapsed={isAccountCollapsed}>
							<View style={styles.sectionContent}>{renderAccessChoice()}</View>
						</CollapsibleView>
					</View>
				) : null}

				{renderSteps()}

				<Text style={[styles.trademarkNotice, { color: theme.modal.placeholder }]}>{translate(TranslationKeys.mcp_trademark_notice)}</Text>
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
	groupContainer: {
		marginBottom: 20,
	},
	loginCodeGroup: {
		marginTop: 12,
	},
	loginCodeRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		marginTop: 10,
	},
	loginCodeInput: {
		flex: 1,
		borderWidth: 1,
		borderRadius: 10,
		paddingHorizontal: 12,
		paddingVertical: 10,
		fontSize: 20,
		fontFamily: 'Poppins_700Bold',
		letterSpacing: 2,
	},
	loginCodePaste: {
		borderWidth: 1,
		borderRadius: 10,
		padding: 11,
	},
	loginCodeButton: {
		borderRadius: 10,
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
	loginCodeButtonText: {
		fontFamily: 'Poppins_700Bold',
		fontSize: 15,
	},
	choiceGroup: {
		marginBottom: 12,
	},
	sectionContent: {
		paddingTop: 12,
	},
	support: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		marginTop: 4,
		alignSelf: 'flex-start',
		paddingVertical: 4,
	},
	supportText: {
		fontSize: 13,
		fontFamily: 'Poppins_400Regular',
		textDecorationLine: 'underline',
	},
	tapHint: {
		fontSize: 12,
		fontFamily: 'Poppins_400Regular',
		marginTop: 4,
		marginLeft: 4,
	},
	trademarkNotice: {
		fontSize: 12,
		fontFamily: 'Poppins_400Regular',
		marginTop: 10,
	},
	step: {
		marginBottom: 14,
	},
	stepRow: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 12,
	},
	stepNumber: {
		width: 28,
		height: 28,
		borderRadius: 14,
		alignItems: 'center',
		justifyContent: 'center',
		marginTop: 2,
	},
	stepNumberText: {
		fontFamily: 'Poppins_700Bold',
		fontSize: 14,
	},
	stepText: {
		flex: 1,
	},
	stepCopy: {
		marginTop: 8,
		marginLeft: 40,
	},
});

export default McpInstruction;
