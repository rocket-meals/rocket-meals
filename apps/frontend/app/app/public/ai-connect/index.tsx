import React, { useCallback, useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useDispatch } from 'react-redux';
import { AiConnectHelper } from 'repo-depkit-common';
import AiConnectConsentView, { type AiConnectConsentState } from '@/components/AiConnectConsentView';
import Server from '@/constants/ServerUrl';
import { authorizedFetch } from '@/helper/authorizedFetch';
import { savePendingAiConnectRequest } from '@/helper/aiConnectPendingRequest';
import { performLogout } from '@/helper/logoutHelper';
import { UserHelper } from '@/helper/UserHelper';
import useSetPageTitle from '@/hooks/useSetPageTitle';
import { TranslationKeys } from '@/locales/keys';
import { useAppSelector } from '@/redux/hooks';

/** Back to the assistant: on web in this tab (the assistant waits for exactly this redirect), on native in the browser. */
async function openRedirect(url: string) {
	if (Platform.OS === 'web' && typeof window !== 'undefined') {
		window.location.assign(url);
		return;
	}
	await Linking.openURL(url);
}

async function postDecision(subPath: string, requestId: string): Promise<string | null> {
	const response = await authorizedFetch(AiConnectHelper.buildPath(subPath), {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ [AiConnectHelper.CONSENT_REQUEST_PARAM]: requestId }),
	});
	if (response.status === 404) {
		return null;
	}
	if (!response.ok) {
		throw new Error('ai-connect decision failed with status ' + response.status);
	}
	return AiConnectHelper.parseDecisionResult(await response.json())?.redirectUrl ?? null;
}

/**
 * Consent page of the own OAuth server (`ai-connect` in the backend): a KI assistant like Claude or
 * ChatGPT asks for access to the account. The backend sends the user here with `?request=<id>`.
 * Public route, because the assistant opens it in a browser where the user may not be logged in yet:
 * then the request is remembered and the (app) layout leads back here after the login.
 */
const AiConnectConsent = () => {
	useSetPageTitle(TranslationKeys.ai_connect_title);
	const router = useRouter();
	const dispatch = useDispatch();
	const params = useLocalSearchParams<{ request?: string | string[] }>();
	const requestId = AiConnectHelper.parseRequestParam(params[AiConnectHelper.CONSENT_REQUEST_PARAM as 'request']);
	const { loggedIn, user } = useAppSelector((state) => state.authReducer);
	const hasAccount = loggedIn && !!user && !UserHelper.isAnonymousUser(user);
	const [state, setState] = useState<AiConnectConsentState>({ kind: 'loading' });
	const [isSubmitting, setIsSubmitting] = useState(false);

	useEffect(() => {
		if (!requestId) {
			setState({ kind: 'expired' });
			return;
		}
		const request = { cancelled: false };
		fetch(Server.ServerUrl + AiConnectHelper.buildRequestInfoPath(requestId))
			.then(async (response) => (response.ok ? AiConnectHelper.parseRequestInfo(await response.json()) : null))
			.then((info) => {
				if (!request.cancelled) {
					setState(info ? { kind: 'ready', info } : { kind: 'expired' });
				}
			})
			.catch((error) => {
				console.error('ai-connect: could not load the request', error);
				if (!request.cancelled) {
					setState({ kind: 'error' });
				}
			});
		return () => {
			request.cancelled = true;
		};
	}, [requestId]);

	const decide = useCallback(
		async (subPath: string) => {
			if (!requestId) {
				return;
			}
			setIsSubmitting(true);
			try {
				const redirectUrl = await postDecision(subPath, requestId);
				if (!redirectUrl) {
					setState({ kind: 'expired' });
					return;
				}
				setState({ kind: 'redirecting' });
				await openRedirect(redirectUrl);
			} catch (error) {
				console.error('ai-connect: decision failed', error);
				setState({ kind: 'error' });
			} finally {
				setIsSubmitting(false);
			}
		},
		[requestId]
	);

	const openLogin = () => {
		if (requestId) {
			savePendingAiConnectRequest(requestId);
		}
		if (loggedIn) {
			// Anonymous users are "logged in" without an account - same way to the login screen as the MCP instruction takes.
			void performLogout(dispatch, router);
		} else {
			router.push('/(auth)/login');
		}
	};

	return <AiConnectConsentView state={state} hasAccount={hasAccount} isSubmitting={isSubmitting} decide={(subPath) => void decide(subPath)} openLogin={openLogin} />;
};

export default AiConnectConsent;
