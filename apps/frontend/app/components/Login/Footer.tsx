import { Text, TouchableOpacity, View } from 'react-native';
import React from 'react';
import { styles } from './styles';
import { useTheme } from '@/hooks/useTheme';
import { router } from 'expo-router';
import { useAppSelector } from '@/redux/hooks';
import { getTitleFromTranslation } from '@/helper/resourceHelper';
import { WikiVariables } from '@/helper/WikiVariables';

const Footer = () => {
	const { theme } = useTheme();
	const { wikis, language, serverInfo, appSettings } = useAppSelector(state => state.settings);
	const wikiVariables = WikiVariables.valuesFrom(serverInfo, appSettings);

	return (
		<View style={styles.footer}>
			{wikis?.map((wiki: any) => {
					if (wiki?.custom_id && !wiki?.url && wiki?.show_in_drawer_as_bottom_item) {
						return (
							<React.Fragment key={wiki.custom_id}>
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
									<Text style={{ ...styles.link, color: theme.screen.text }}>{WikiVariables.applyForWiki(getTitleFromTranslation(wiki?.translations, language), wiki, wikiVariables)}</Text>
								</TouchableOpacity>
								<Text style={{ ...styles.divider, color: theme.screen.text }}>|</Text>
							</React.Fragment>
						);
					}
				})}
		</View>
	);
};

export default Footer;
