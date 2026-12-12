import React, { useEffect, useRef, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import * as Updates from 'expo-updates';
import { areExpoUpdatesAvailable } from 'repo-depkit-common-ui';
import StartupLoader from './StartupLoader';
import { translateText } from '../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../locales/keys';

interface ExpoUpdateLoaderProps {
	children?: React.ReactNode;
}

const TIMEOUT_MS = 10000;
const IS_SMARTPHONE = Platform.OS === 'ios' || Platform.OS === 'android';

function createTimeoutPromise(ms: number): Promise<null> {
	return new Promise<null>(resolve => setTimeout(() => resolve(null), ms));
}

/**
 * Blocks the very first render behind a branded loading screen while checking
 * for (and applying) an OTA update, so a cold app start always runs the latest
 * published code instead of only picking it up on the next-next launch (which
 * is all expo-updates' native default gives you). Mirrors the score-tracker
 * ExpoUpdateLoader; web and Expo Go/dev builds skip the check entirely (no
 * update channel there) via areExpoUpdatesAvailable().
 */
const ExpoUpdateLoader: React.FC<ExpoUpdateLoaderProps> = ({ children }) => {
	const [loading, setLoading] = useState<boolean>(IS_SMARTPHONE);
	const [status, setStatus] = useState(() => translateText(GeonexiaTranslationKeys.update_checking));
	const [showCancel, setShowCancel] = useState(false);
	const cancelUpdateRef = useRef(false);

	useEffect(() => {
		async function loadUpdates() {
			if (!IS_SMARTPHONE || !areExpoUpdatesAvailable()) {
				setLoading(false);
				return;
			}

			const timeoutPromise = createTimeoutPromise(TIMEOUT_MS);

			try {
				setStatus(translateText(GeonexiaTranslationKeys.update_checking));
				const update = (await Promise.race([Updates.checkForUpdateAsync(), timeoutPromise])) as Awaited<
					ReturnType<typeof Updates.checkForUpdateAsync>
				> | null;

				if (cancelUpdateRef.current) return;
				if (!update?.isAvailable) {
					setLoading(false);
					return;
				}

				setStatus(translateText(GeonexiaTranslationKeys.update_downloading));
				const fetchResult = await Promise.race([Updates.fetchUpdateAsync(), timeoutPromise]);

				if (cancelUpdateRef.current) return;
				if (fetchResult) {
					await Updates.reloadAsync();
				}
			} catch (e) {
				console.warn('[ExpoUpdateLoader] Error while applying updates:', e);
			} finally {
				setLoading(false);
			}
		}

		void loadUpdates();
	}, []);

	useEffect(() => {
		const timer = setTimeout(() => setShowCancel(true), 3000);
		return () => clearTimeout(timer);
	}, []);

	const handleCancel = () => {
		cancelUpdateRef.current = true;
		setLoading(false);
	};

	// Once loading ends, the app is mounted underneath and the loader fades
	// out on top of it instead of disappearing in a hard cut.
	const [overlayVisible, setOverlayVisible] = useState<boolean>(IS_SMARTPHONE);
	const overlayOpacity = useRef(new Animated.Value(1)).current;

	useEffect(() => {
		if (loading || !overlayVisible) return;
		Animated.timing(overlayOpacity, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setOverlayVisible(false));
	}, [loading, overlayVisible, overlayOpacity]);

	if (loading) {
		return <StartupLoader status={status} showCancel={showCancel} onCancel={handleCancel} />;
	}

	return (
		<View style={styles.root}>
			{children}
			{overlayVisible && (
				<Animated.View style={[StyleSheet.absoluteFill, { opacity: overlayOpacity }]} pointerEvents="none">
					<StartupLoader status={status} />
				</Animated.View>
			)}
		</View>
	);
};

const styles = StyleSheet.create({
	root: {
		flex: 1,
	},
});

export default ExpoUpdateLoader;
