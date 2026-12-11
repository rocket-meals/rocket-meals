import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useDispatch } from 'react-redux';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AiConnectConsentContent, AiConnectHelper, type AiConnectConsentRequest } from 'repo-depkit-common';
import AiConnectConsentView, { type AiConnectConsentBranding } from '@/components/AiConnectConsent/AiConnectConsentView';
import LoadingIndicator from '@/components/LoadingIndicator/LoadingIndicator';
import ProjectButton from '@/components/ProjectButton';
import { authorizedFetch } from '@/helper/authorizedFetch';
import { LoginReturnHelper } from '@/helper/LoginReturnHelper';
import { performLogout } from '@/helper/logoutHelper';
import { UserHelper } from '@/helper/UserHelper';
import { useLanguage } from '@/hooks/useLanguage';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import { useTheme } from '@/hooks/useTheme';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';

type ConsentInfo = { request: AiConnectConsentRequest; branding: AiConnectConsentBranding; accountLabel: string | null; consentToken: string };
type ScreenState = { kind: 'loading' } | { kind: 'expired' } | { kind: 'error' } | { kind: 'consent'; info: ConsentInfo };

const ENDPOINT_PATH = '/' + AiConnectHelper.ENDPOINT_ID + AiConnectHelper.APP_CONSENT_SUB_PATH;

/**
 * Zustimmung "Claude verbinden mit App" in der App (`/public/ai-connect?request=<id>`). Die Anfrage kommt
 * vom Backend (`GET /ai-connect/app-consent`, mit dem Token der App), die Antwort geht dorthin zurück und
 * liefert die Rücksprungadresse des Assistenten. Inhalt und Texte sind dieselben wie auf der Seite des
 * Backends (`AiConnectConsentContent`).
 */
const AiConnectScreen = () => {
	useSetPageTitle(TranslationKeys.ai_connect_title);
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const router = useRouter();
	const dispatch = useDispatch();
	const { loggedIn, user } = useAppSelector((state) => state.authReducer);
	const hasAccount = loggedIn && UserHelper.isRegisteredUser(user);
	const { [AiConnectHelper.CONSENT_REQUEST_PARAM]: requestParam } = useLocalSearchParams();
	const requestId = typeof requestParam === 'string' ? requestParam : '';
	const [state, setState] = useState<ScreenState>({ kind: 'loading' });
	const [pending, setPending] = useState<'allow' | 'deny' | null>(null);

	useEffect(() => {
		if (!hasAccount || !requestId) {
			return;
		}
		const cancelled = { value: false };
		const load = async () => {
			setState({ kind: 'loading' });
			try {
				const response = await authorizedFetch(ENDPOINT_PATH + '?' + AiConnectHelper.CONSENT_REQUEST_PARAM + '=' + encodeURIComponent(requestId));
				if (cancelled.value) return;
				if (response.status === 410) {
					setState({ kind: 'expired' });
					return;
				}
				if (!response.ok) {
					setState({ kind: 'error' });
					return;
				}
				setState({ kind: 'consent', info: (await response.json()) as ConsentInfo });
			} catch (error) {
				console.error('Could not load the AI connect request:', error);
				if (!cancelled.value) setState({ kind: 'error' });
			}
		};
		void load();
		return () => {
			cancelled.value = true;
		};
	}, [hasAccount, requestId, user?.id]);

	const answer = useCallback(
		async (allow: boolean) => {
			if (state.kind !== 'consent') return;
			setPending(allow ? 'allow' : 'deny');
			try {
				const response = await authorizedFetch(ENDPOINT_PATH, {
					method: 'POST',
					headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ [AiConnectHelper.CONSENT_REQUEST_PARAM]: requestId, [AiConnectHelper.CONSENT_TOKEN_PARAM]: state.info.consentToken, allow }),
				});
				if (!response.ok) {
					setState({ kind: response.status === 410 ? 'expired' : 'error' });
					return;
				}
				const { redirect } = (await response.json()) as { redirect: string };
				// Back to the assistant: in the browser in the same window, so its sign-in window gets the code.
				if (Platform.OS === 'web') {
					window.location.assign(redirect);
				} else {
					await Linking.openURL(redirect);
				}
			} catch (error) {
				console.error('Could not answer the AI connect request:', error);
				setState({ kind: 'error' });
			} finally {
				setPending(null);
			}
		},
		[requestId, state]
	);

	const openLogin = () => {
		// After the login the app comes back to this request instead of the start screen.
		LoginReturnHelper.remember(AiConnectHelper.buildConsentPageUrl(AiConnectHelper.APP_CONSENT_SCREEN_PATH, requestId));
		if (loggedIn) {
			// Anonymous users are "logged in" without an account, the way to the login goes over the logout.
			void performLogout(dispatch, router);
		} else {
			router.push('/(auth)/login');
		}
	};

	const renderMessage = (text: string, withLogin: boolean) => (
		<View style={styles.message}>
			<Text style={[styles.messageText, { color: theme.screen.text }]}>{text}</Text>
			{withLogin ? <ProjectButton text={translate(TranslationKeys.sign_in)} onPress={openLogin} /> : null}
		</View>
	);

	const renderContent = () => {
		if (!requestId) {
			return renderMessage(translate(TranslationKeys.ai_connect_request_expired), false);
		}
		if (!hasAccount) {
			return renderMessage(translate(loggedIn ? TranslationKeys.ai_connect_guest_not_possible : TranslationKeys.ai_connect_sign_in_required), true);
		}
		switch (state.kind) {
			case 'loading':
				return <LoadingIndicator color={theme.screen.text} />;
			case 'expired':
				return renderMessage(translate(TranslationKeys.ai_connect_request_expired), false);
			case 'error':
				return renderMessage(translate(TranslationKeys.ai_connect_error), false);
			case 'consent': {
				const content = AiConnectConsentContent.build({ request: state.info.request, appName: state.info.branding.appName, accountLabel: state.info.accountLabel }, (key) => translate(key));
				return <AiConnectConsentView content={content} branding={state.info.branding} pending={pending} onAllow={() => void answer(true)} onDeny={() => void answer(false)} />;
			}
		}
	};

	return (
		<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.content}>
			{renderContent()}
		</ScrollView>
	);
};

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		padding: 16,
	},
	message: {
		width: '100%',
		maxWidth: 460,
		alignSelf: 'center',
		gap: 12,
	},
	messageText: {
		fontSize: 15,
		fontFamily: 'Poppins_400Regular',
	},
});

export default AiConnectScreen;
