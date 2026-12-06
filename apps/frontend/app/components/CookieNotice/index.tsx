import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import useKioskMode from '@/hooks/useKioskMode';
import { TranslationKeys } from '@/locales/keys';
import { dismissCookieNotice, isCookieNoticeDismissed } from '@/helper/cookieNoticeStorage';

export type CookieNoticeCardProps = {
	onDismiss: () => void;
};

/**
 * The card itself, without the visibility logic, so the playbook can show it too.
 */
export const CookieNoticeCard: React.FC<CookieNoticeCardProps> = ({ onDismiss }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();

	return (
		<View style={[styles.card, { backgroundColor: theme.screen.background }]} accessibilityRole="alert">
			<View style={styles.header}>
				<Text style={[styles.title, { color: theme.screen.text }]}>{translate(TranslationKeys.cookie_notice_title)}</Text>
				<TouchableOpacity onPress={onDismiss} accessibilityRole="button" accessibilityLabel={translate(TranslationKeys.cookie_notice_close)} hitSlop={10}>
					<MaterialCommunityIcons name="close" size={16} color={theme.screen.icon} />
				</TouchableOpacity>
			</View>
			<Text style={[styles.message, { color: theme.screen.text }]}>{translate(TranslationKeys.cookie_notice_no_cookies)}</Text>
			<View style={styles.footer}>
				<Text style={[styles.message, styles.footerText, { color: theme.screen.text }]}>{translate(TranslationKeys.cookie_notice_proud)}</Text>
				<Text style={styles.emoji} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
					🍪👍
				</Text>
			</View>
		</View>
	);
};

const isOpenedInKioskMode = (): boolean => {
	try {
		return typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('kioskMode') === 'true';
	} catch {
		return false;
	}
};

/**
 * Playful "legally required cookie banner" for the web app. The app sets no
 * cookies and stores only what it needs to work (login, settings, cache) in
 * localStorage, which needs no consent (§ 25 Abs. 2 TDDDG). So this is only a
 * notice, shown once per browser and closed with the X.
 * Mounted once in the root layout. Native apps never show it.
 */
const CookieNotice: React.FC = () => {
	const kioskMode = useKioskMode();
	// A kiosk screen may be redirected (e.g. to the login) and lose the query
	// parameter, so the URL the page was opened with counts too.
	const [openedInKioskMode] = useState<boolean>(() => isOpenedInKioskMode());
	const [dismissed, setDismissed] = useState<boolean>(() => isCookieNoticeDismissed());

	const handleDismiss = useCallback(() => {
		setDismissed(true);
		dismissCookieNotice();
	}, []);

	if (Platform.OS !== 'web' || kioskMode || openedInKioskMode || dismissed) {
		return null;
	}

	return (
		<View style={styles.overlay} pointerEvents="box-none">
			<CookieNoticeCard onDismiss={handleDismiss} />
		</View>
	);
};

const styles = StyleSheet.create({
	overlay: {
		position: 'absolute',
		left: 12,
		right: 12,
		bottom: 12,
		alignItems: 'flex-end',
		zIndex: 1000,
	},
	card: {
		width: '100%',
		maxWidth: 340,
		borderRadius: 16,
		borderWidth: StyleSheet.hairlineWidth,
		borderColor: 'rgba(127, 127, 127, 0.35)',
		paddingHorizontal: 14,
		paddingTop: 12,
		paddingBottom: 12,
		gap: 6,
		shadowColor: '#000',
		shadowOpacity: 0.18,
		shadowRadius: 16,
		shadowOffset: { width: 0, height: 6 },
		elevation: 8,
	},
	header: {
		flexDirection: 'row',
		alignItems: 'flex-start',
		gap: 12,
	},
	title: {
		flex: 1,
		fontSize: 13,
		fontFamily: 'Poppins_700Bold',
	},
	message: {
		fontSize: 11,
		lineHeight: 16,
		fontFamily: 'Poppins_400Regular',
	},
	footer: {
		flexDirection: 'row',
		alignItems: 'flex-end',
		gap: 12,
	},
	footerText: {
		flex: 1,
	},
	emoji: {
		fontSize: 24,
	},
});

export default CookieNotice;
