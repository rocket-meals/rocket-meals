import { Platform, Text, TouchableOpacity, View } from 'react-native';
import React, { useEffect } from 'react';
import { useTheme } from '@/hooks/useTheme';
import { styles } from './styles';
import { useLanguage } from '@/hooks/useLanguage';
import { useLocales } from 'expo-localization';
import { useDispatch } from 'react-redux';
import { SET_DRAWER_POSITION } from '@/redux/Types/types';
import { languageDict, LanguageCode } from '../../constants/SettingData';
import MyImage from '@/components/MyImage';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getImageUrl } from '@/constants/HelperFunctions';
import { useLanguageModal } from '@/hooks/useLanguageModal';
import { useAppSelector } from '@/redux/hooks';
import { TranslationKeys } from '@/locales/keys';
import { isSameBaseLanguage } from 'repo-depkit-common';
import { ServerInfoHelper } from '@/helper/ServerInfoHelper';

type LoginHeaderProps = {
	// Long-pressing the app logo toggles the hidden login debug options.
	onLogoLongPress?: () => void;
};

const LoginHeader = ({ onLogoLongPress }: LoginHeaderProps) => {
        const { setLanguageMode, language, translationLanguage, translate } = useLanguage();
        const locales = useLocales();
        const dispatch = useDispatch();
        const { theme } = useTheme();
        const { serverInfo } = useAppSelector((state) => state.settings);
        const deviceLocale: any = useDeviceLocaleCodesWithoutRegionCode();
        const { openLanguageModal } = useLanguageModal();

	function useDeviceLocaleCodesWithoutRegionCode(): string[] {
		let localeCodes: string[] = [];

		for (const locale of locales) {
			localeCodes.push(locale.languageTag);
		}

		const defaultLanguageCode = 'de';
		const defaultFallbackLanguageCode = 'en';

		if (Platform.OS === 'web') {
			localeCodes = localeCodes.sort((a, b) => {
				if (a.startsWith(defaultLanguageCode)) {
					return -1;
				} else if (b.startsWith(defaultLanguageCode)) {
					return 1;
				} else {
					return 0;
				}
			});
		}

		return localeCodes.length > 0 ? localeCodes : [defaultFallbackLanguageCode];
	}

	useEffect(() => {
		if (!language) {
			const langCode = deviceLocale[0]?.split('-')[0];
			setLanguageMode(langCode);
			if (isSameBaseLanguage(langCode, LanguageCode.AR)) {
				dispatch({
					type: SET_DRAWER_POSITION,
					payload: 'right',
				});
			}
		} else if (isSameBaseLanguage(language, LanguageCode.AR)) {
			dispatch({
				type: SET_DRAWER_POSITION,
				payload: 'right',
			});
		}
	}, []);

        const selectedLanguage = language;
        // The store holds the full code ("de-DE"), the dictionary is keyed by the language ("de").
        const selectedLanguageOption = selectedLanguage ? languageDict[translationLanguage as keyof typeof languageDict] : undefined;
	// Like the sign in of many apps: logo centered with the app name below as sender, the language
	// button small in the top right corner. Long names (e.g. "Studierendenwerk ...") wrap centered.
	return (
		<View style={styles.headerColumn}>
			<TouchableOpacity
				onLongPress={onLogoLongPress}
				disabled={!onLogoLongPress}
				activeOpacity={1}
				// "imagebutton" has no web mapping, so the aria-label ended up on a plain div (axe aria-prohibited-attr)
				accessibilityRole="button"
				accessibilityLabel={translate(TranslationKeys.long_press_logo_to_show_debug_options)}
			>
				<MyImage
					remote_image_url={getImageUrl(serverInfo?.info?.project?.project_logo)}
					style={{
						width: 96,
						height: 96,
						resizeMode: 'contain',
						borderRadius: 20,
					}}
				/>
			</TouchableOpacity>
			<Text style={[styles.appName, { color: theme.login.text }]} numberOfLines={2}>
				{ServerInfoHelper.getServerName(serverInfo)}
			</Text>
			{/* Flag and icon only, screen readers get "Sprache ändern: Deutsch" in the selected language */}
			<TouchableOpacity
				onPress={openLanguageModal}
				accessibilityRole="button"
				accessibilityLabel={`${translate(TranslationKeys.change_language)}: ${selectedLanguageOption?.label ?? ''}`}
				style={{
					...styles.picker,
					backgroundColor: theme.login.pickerBg,
				}}
			>
				<Text style={styles.pickerFlag} accessible={false} importantForAccessibility="no">
					{selectedLanguageOption?.emoji}
				</Text>
				<MaterialCommunityIcons name="translate" size={22} color={theme.screen.icon} accessible={false} importantForAccessibility="no" />
			</TouchableOpacity>
		</View>
        );
};

export default LoginHeader;
