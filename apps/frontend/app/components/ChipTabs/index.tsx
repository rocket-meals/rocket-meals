import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';
import { useMyContrastColor } from '@/helper/ColorHelper';

export interface ChipTabsOption<K extends string> {
	key: K;
	label: string;
	icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
}

export interface ChipTabsProps<K extends string> {
	options: ChipTabsOption<K>[];
	selectedKey: K;
	onSelect: (key: K) => void;
	/** Background of the selected chip. Default: the foods area color, else the primary color. */
	accentColor?: string;
}

/**
 * A row of round chips of which exactly one is selected (tabs, modes). The row scrolls sideways
 * when it is wider than the screen. Used by the food search for Speisen/Angebote and for
 * Beginnt mit/Enthält.
 */
export function ChipTabs<K extends string>({ options, selectedKey, onSelect, accentColor }: ChipTabsProps<K>) {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	const appSettings = useAppSelector(state => state.settings.appSettings);
	const mode = useAppSelector(state => state.settings.selectedTheme);
	const activeColor = accentColor || appSettings?.foods_area_color || primaryColor;
	const activeTextColor = useMyContrastColor(activeColor, theme as any, mode === 'dark');

	return (
		<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.row}>
			<View style={styles.group} accessibilityRole="tablist">
				{options.map(option => {
					const isActive = option.key === selectedKey;
					const color = isActive ? activeTextColor : theme.screen.text;
					return (
						<TouchableOpacity
							key={option.key}
							style={[styles.chip, { backgroundColor: isActive ? activeColor : theme.screen.iconBg }]}
							onPress={() => onSelect(option.key)}
							accessibilityRole="tab"
							accessibilityState={{ selected: isActive }}
						>
							{option.icon ? <MaterialCommunityIcons name={option.icon} size={20} color={color} /> : null}
							<Text style={[styles.text, { color }]}>{option.label}</Text>
						</TouchableOpacity>
					);
				})}
			</View>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	group: {
		flexDirection: 'row',
		gap: 8,
	},
	chip: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: 20,
		paddingHorizontal: 16,
		paddingVertical: 8,
	},
	text: {
		fontSize: 15,
		fontFamily: 'Poppins_400Regular',
	},
});

export default ChipTabs;
