import { Text, TouchableOpacity, View } from 'react-native';
import React from 'react';
import { styles } from './styles';
import { useTheme } from '@/hooks/useTheme';
import { router } from 'expo-router';
import { useAppSelector } from '@/redux/hooks';
import { getTitleFromTranslation } from '@/helper/resourceHelper';
import { WikiVariables } from '@/helper/WikiVariables';

type FooterProps = {
	// White text for the photo background (LoginBackground)
	onPhoto?: boolean;
};

const Footer = ({ onPhoto }: FooterProps) => {
	const { theme } = useTheme();
	const { wikis, language, serverInfo, appSettings } = useAppSelector(state => state.settings);
	const wikiVariables = WikiVariables.valuesFrom(serverInfo, appSettings);
	const linkColor = onPhoto ? 'rgba(255,255,255,0.8)' : theme.screen.text;
	const footerWikis = (wikis ?? []).filter((wiki: any) => wiki?.custom_id && !wiki?.url && wiki?.show_in_drawer_as_bottom_item);

	// "AGB · Datenschutz · Barrierefreiheit": the dot stays at the end of its link, so a wrapped
	// line never starts with a dot
	return (
		<View style={styles.footer}>
			{footerWikis.map((wiki: any, index: number) => (
				<View key={wiki.custom_id} style={styles.footerItem}>
					<TouchableOpacity
						style={styles.linkTouchTarget}
						accessibilityRole="link"
						onPress={() =>
							router.push({
								pathname: '/wikis',
								params: { custom_id: wiki?.custom_id },
							})
						}
					>
						<Text style={{ ...styles.link, color: linkColor }}>{WikiVariables.applyForWiki(getTitleFromTranslation(wiki?.translations, language), wiki, wikiVariables)}</Text>
					</TouchableOpacity>
					{index < footerWikis.length - 1 && (
						<Text style={{ ...styles.divider, color: linkColor }} accessible={false} importantForAccessibility="no">
							·
						</Text>
					)}
				</View>
			))}
		</View>
	);
};

export default Footer;
