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
	// White text for the photo background (LoginBackground)
	onPhoto?: boolean;
	// Long-pressing the app logo toggles the hidden login debug options.
	onLogoLongPress?: () => void;
};

const LoginHeader = ({ onLogoLongPress, onPhoto }: LoginHeaderProps) => {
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
	const textColor = onPhoto ? '#FFFFFF' : theme.login.text;
	const secondaryTextColor = onPhoto ? 'rgba(255,255,255,0.85)' : theme.login.text;
	const projectDescriptor = serverInfo?.info?.project?.project_descriptor;
	// Like the sign in of many apps: logo centered with the language button in the same row on
	// the right, below the app name and its short description as sender.
	return (
		<View style={styles.headerColumn}>
			{/* Logo centered, the language button in the same row on the right */}
			<View style={styles.headerLanguageRow}>
				<TouchableOpacity
					onLongPress={onLogoLongPress}
					disabled={!onLogoLongPress}
					activeOpacity={1}
					// "imagebutton" has no web mapping, so the aria-label ended up on a plain div (axe aria-prohibited-attr)
					accessibilityRole="button"
					accessibilityLabel={translate(TranslationKeys.long_press_logo_to_show_debug_options)}
					style={styles.logoTouch}
				>
					<MyImage
						remote_image_url={getImageUrl(serverInfo?.info?.project?.project_logo)}
						style={styles.logo}
					/>
				</TouchableOpacity>
				{/* Flag and icon only, screen readers get "Sprache ändern: Deutsch" in the selected language */}
				<TouchableOpacity
					onPress={openLanguageModal}
					accessibilityRole="button"
					accessibilityLabel={`${translate(TranslationKeys.change_language)}: ${selectedLanguageOption?.label ?? ''}`}
					style={{
						...styles.picker,
						...styles.pickerInLogoRow,
						backgroundColor: onPhoto ? 'rgba(0,0,0,0.35)' : theme.login.pickerBg,
						borderColor: onPhoto ? 'rgba(255,255,255,0.25)' : 'transparent',
					}}
				>
					<Text style={styles.pickerFlag} accessible={false} importantForAccessibility="no">
						{selectedLanguageOption?.emoji}
					</Text>
					<MaterialCommunityIcons name="translate" size={22} color={onPhoto ? '#FFFFFF' : theme.screen.icon} accessible={false} importantForAccessibility="no" />
				</TouchableOpacity>
			</View>
			<Text style={[styles.appName, { color: textColor }]} numberOfLines={2}>
				{ServerInfoHelper.getServerName(serverInfo)}
			</Text>
			{!!projectDescriptor && (
				<Text style={[styles.appDescriptor, { color: secondaryTextColor }]} numberOfLines={2}>
					{projectDescriptor}
				</Text>
			)}
		</View>
        );
};

export default LoginHeader;
