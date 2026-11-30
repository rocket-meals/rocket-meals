import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { UrlHelper } from '@/constants/UrlHelper';
import { styles } from './styles';
import { FormProps } from './types';
import { generateCodeChallenge, generateCodeVerifier } from '@/constants/HelperFunctions';
import usePlatformHelper from '@/helper/platformHelper';
import { fetchAuthorizationUrl } from '@/redux/actions/ApiService/ApiService';
import { fetchTokenWithRetry, handleNativeLogin, handleWebLogin } from '@/helper/authHelper';
import { addLoginLog, describeError } from '@/helper/loginDebug';
import { useLanguage } from '@/hooks/useLanguage';
import { useDispatch } from 'react-redux';
import { UPDATE_PRIVACY_POLICY_DATE } from '@/redux/Types/types';
import { format } from 'date-fns';
import { myContrastColor } from '@/helper/ColorHelper';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';
import { ComponentIds } from '@/constants/ComponentIds';

const LoginForm: React.FC<FormProps> = ({ openSheet, onSuccess, onGuestLogin, showGuestLogin, openAttentionSheet, providers, onPhoto }) => {
	const { theme } = useTheme();
	const dispatch = useDispatch();
	const { isWeb } = usePlatformHelper();
	const { translate } = useLanguage();
	const state = useAppSelector((state) => state);
	const { primaryColor, selectedTheme: mode } = state.settings;
	const contrastColor = myContrastColor(primaryColor || theme.login.linkButton, theme, mode === 'dark');

	const getToken = async (codeVerifier: string, code: string) => {
		try {
			const { directus_refresh_token } = await fetchTokenWithRetry(codeVerifier, code);

			if (directus_refresh_token && onSuccess) {
				addLoginLog('Token-Austausch erfolgreich, melde an');
				onSuccess(directus_refresh_token);
			} else {
				addLoginLog('Token-Austausch lieferte keinen Refresh-Token');
			}
		} catch (error) {
			console.error('Error fetching token:', error);
			addLoginLog(`Token-Austausch fehlgeschlagen: ${describeError(error)}`);
		}
	};

	const onPressLogin = async (provider: string) => {
		try {
			const desiredRedirectURL = UrlHelper.getURLToLogin();
			const codeVerifier = await generateCodeVerifier();
			const codeChallenge = await generateCodeChallenge(codeVerifier);
			const currentDate = getCurrentDate();

			const payload = {
				provider,
				redirect_url: desiredRedirectURL,
				code_challenge_method: 'S256',
				code_challenge: codeChallenge,
			};

			addLoginLog(`Fordere Authorize-URL an (Provider: ${provider}, redirect_url: ${desiredRedirectURL})`);
			const { urlToProviderLogin } = await fetchAuthorizationUrl(payload);
			addLoginLog('Authorize-URL vom Server erhalten');

			if (isWeb()) {
				await handleWebLogin(urlToProviderLogin, desiredRedirectURL, codeVerifier, getToken);
			} else {
				await handleNativeLogin(urlToProviderLogin, desiredRedirectURL, codeVerifier, getToken);
			}

			dispatch({
				type: UPDATE_PRIVACY_POLICY_DATE,
				payload: currentDate,
			});
		} catch (error) {
			console.error('Login Error:', error);
			addLoginLog(`Login-Fehler: ${describeError(error)}`);
		}
	};

	const getCurrentDate = () => {
		const now = new Date();
		const currentDate = format(now, 'dd.MM.yyyy HH:mm:ss');
		return currentDate;
	};

	const textColor = onPhoto ? '#FFFFFF' : theme.login.text;
	const secondaryTextColor = onPhoto ? 'rgba(255,255,255,0.85)' : theme.login.text;
	const outlineColor = onPhoto ? 'rgba(255,255,255,0.35)' : theme.login.border;

	const getProviderLabel = (provider: any): string => {
		const name = provider?.label || provider?.name?.charAt(0)?.toUpperCase() + provider?.name?.slice(1)?.toLowerCase();
		return `${translate(TranslationKeys.sign_in_with)}: ${name}`;
	};

	return (
		<View style={{ ...styles.loginForm, alignItems: 'center' }}>
			<Text role="heading" aria-level={1} style={{ ...styles.heading, color: textColor }}>{translate(TranslationKeys.sign_in)}</Text>
			{/* No checkbox: continuing with any of the buttons below counts as agreeing to the terms
			    and having taken note of the privacy policy (the date is stored on login as before). */}
			<Text
				id={ComponentIds.LOGIN_ACCEPT_PRIVACY}
				style={{
					...styles.consentHint,
					color: secondaryTextColor,
					textAlign: 'center',
				}}
			>
				{translate(TranslationKeys.by_continuing_you_accept_privacy_policy_and_terms_of_service)}
			</Text>
			<View style={styles.firstRow}>
				{/* All ways to sign in look the same (none preferred): outlined button, icon on the
				    left in a tile of the app colour, text centered */}
				{providers?.map((provider: any) => (
					<TouchableOpacity
						key={provider?.name}
						style={{
							...styles.button,
							height: 52,
							borderColor: outlineColor,
							backgroundColor: onPhoto ? 'rgba(0,0,0,0.25)' : 'transparent',
						}}
						onPress={() => onPressLogin(provider?.name)}
					>
						<View style={{ ...styles.leftIcon, backgroundColor: primaryColor }}>
							<MaterialCommunityIcons name={provider?.icon} size={22} color={contrastColor} />
						</View>
						<Text style={{ ...styles.buttonLabel, color: textColor }}>{getProviderLabel(provider)}</Text>
						<View style={styles.buttonRightSpacer} />
					</TouchableOpacity>
				))}
				{showGuestLogin && (
					<TouchableOpacity
						style={{
							...styles.button,
							height: 52,
							borderColor: outlineColor,
							backgroundColor: onPhoto ? 'rgba(0,0,0,0.25)' : 'transparent',
						}}
						onPress={onGuestLogin}
						id={ComponentIds.LOGIN_CONTINUE_AS_GUEST}
					>
						<View style={{ ...styles.leftIcon, backgroundColor: primaryColor }}>
							<MaterialCommunityIcons name="account-outline" size={24} color={contrastColor} />
						</View>
						<Text style={{ ...styles.buttonLabel, color: textColor }}>{translate(TranslationKeys.sign_in_as_guest)}</Text>
						<View style={styles.buttonRightSpacer} />
					</TouchableOpacity>
				)}
			</View>

			<View style={{ ...styles.managementLogin, marginTop: 14 }}>
				<Text style={{ ...styles.fromManagement, color: secondaryTextColor }}>{translate(TranslationKeys.without_account_question)}</Text>
				<TouchableOpacity
					style={styles.linkTouchTarget}
					onPress={openAttentionSheet}
					accessibilityRole="link"
					id={ComponentIds.LOGIN_CONTINUE_WITHOUT_ACCOUNT}
				>
					<Text style={{ ...styles.loginText, color: textColor, textDecorationLine: 'underline' }}>{translate(TranslationKeys.continue_without_account)}</Text>
				</TouchableOpacity>
			</View>
			<View style={{ ...styles.managementLogin, marginTop: 0 }}>
				<Text style={{ ...styles.fromManagement, color: secondaryTextColor }}>{translate(TranslationKeys.management_login_question)}</Text>
				<TouchableOpacity
					style={styles.linkTouchTarget}
					onPress={openSheet}
					accessibilityRole="link"
				>
					<Text style={{ ...styles.loginText, color: textColor, textDecorationLine: 'underline' }}>{translate(TranslationKeys.sign_in_here)}</Text>
				</TouchableOpacity>
			</View>
		</View>
	);
};

export default LoginForm;
