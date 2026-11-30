import React, { useMemo } from 'react';
import { Platform, View } from 'react-native';
import * as Linking from 'expo-linking';
import { Entypo, Octicons } from '@expo/vector-icons';
import { shallowEqual } from 'react-redux';
import { useRouter } from 'expo-router';

import SettingsList from '@/components/SettingsList';
import { iconLibraries } from '@/components/Drawer/CustomDrawerContent';
import { getTitleFromTranslation } from '@/helper/resourceHelper';
import { useAppSelector } from '@/redux/hooks';
import { useTheme } from '@/hooks/useTheme';

/** Wikis whose custom_id starts with this are shown as links at the top of the housing screen. */
export const HOUSING_WIKI_LINK_PREFIX = 'housing-link';

type HousingWikiLinksProps = {
	housingAreaColor: string;
	paddingHorizontal: number;
};

const renderIcon = (icon: string | null | undefined, color: string) => {
	const [library, name] = (icon ?? '').split(':');
	const IconLib = library ? iconLibraries[library] : undefined;
	if (IconLib && name) {
		return <IconLib name={name} size={20} color={color} />;
	}
	return <Entypo name="link" size={20} color={color} />;
};

const getGroupPosition = (index: number, count: number): 'single' | 'top' | 'middle' | 'bottom' => {
	if (count === 1) {
		return 'single';
	}
	if (index === 0) {
		return 'top';
	}
	return index === count - 1 ? 'bottom' : 'middle';
};

const openUrl = async (url: string) => {
	if (Platform.OS === 'web') {
		window.open(url, '_blank');
		return;
	}
	await Linking.openURL(url);
};

/**
 * Links at the top of the housing screen (e.g. how to apply for a room, FAQ). They are wikis
 * of the tenant with a custom_id starting with "housing-link", sorted by position, so each
 * Studierendenwerk can maintain them in Directus without a new app release.
 */
const HousingWikiLinks: React.FC<HousingWikiLinksProps> = ({ housingAreaColor, paddingHorizontal }) => {
	const router = useRouter();
	const { theme } = useTheme();
	const wikis = useAppSelector(state => state.settings.wikis, shallowEqual);
	const language = useAppSelector(state => state.settings.language);

	const links = useMemo(
		() =>
			(wikis ?? [])
				.filter((wiki: any) => typeof wiki?.custom_id === 'string' && wiki.custom_id.startsWith(HOUSING_WIKI_LINK_PREFIX))
				.sort((a: any, b: any) => (a?.position ?? Number.MAX_SAFE_INTEGER) - (b?.position ?? Number.MAX_SAFE_INTEGER)),
		[wikis]
	);

	if (links.length === 0) {
		return null;
	}

	return (
		<View style={{ paddingHorizontal, paddingTop: 10 }}>
			{links.map((wiki: any, index: number) => {
				const onPress = wiki.url
					? () => void openUrl(wiki.url)
					: () => router.push({ pathname: '/wikis', params: { custom_id: wiki.custom_id } });
				return (
					<SettingsList
						key={wiki.id}
						iconBgColor={housingAreaColor}
						leftIcon={renderIcon(wiki.icon, theme.screen.icon)}
						label={getTitleFromTranslation(wiki.translations, language)}
						rightIcon={<Octicons name={wiki.url ? 'link-external' : 'chevron-right'} size={20} color={theme.screen.icon} />}
						handleFunction={onPress}
						groupPosition={getGroupPosition(index, links.length)}
					/>
				);
			})}
		</View>
	);
};

export default HousingWikiLinks;
