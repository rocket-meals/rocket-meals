import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import SettingsList from '@/components/SettingsList/SettingsList';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';
import { myContrastColor } from '@/helper/ColorHelper';

/**
 * Design proposals for the selected state of SettingsListSelectOptionSingle: a radio in the project
 * color (yellow) is hard to see on the grey row. Sample texts, developer page, not translated.
 */
const OPTIONS = ['Intelligent', 'Vorlesungszeit', 'Vorlesungsfreie Zeit'];

type Variant = { title: string; right: (selected: boolean, ctx: { primary: string; text: string; icon: string; onPrimary: string }) => React.ReactNode };

const VARIANTS: Variant[] = [
	{
		title: 'Heute: Radio in Projektfarbe',
		right: (selected, c) => <MaterialCommunityIcons name={selected ? 'radiobox-marked' : 'radiobox-blank'} size={24} color={selected ? c.primary : c.icon} />,
	},
	{
		title: 'A: Radio in Textfarbe',
		right: (selected, c) => <MaterialCommunityIcons name={selected ? 'radiobox-marked' : 'radiobox-blank'} size={24} color={c.text} />,
	},
	{
		title: 'B: Gefüllter Kreis in Projektfarbe mit Haken in Kontrastfarbe',
		right: (selected, c) =>
			selected ? (
				<View style={[styles.filled, { backgroundColor: c.primary, borderColor: c.text }]}>
					<MaterialCommunityIcons name="check" size={16} color={c.onPrimary} />
				</View>
			) : (
				<MaterialCommunityIcons name="radiobox-blank" size={24} color={c.icon} />
			),
	},
	{
		title: 'C: Nur Haken in Textfarbe (wie iOS)',
		right: (selected, c) => (selected ? <MaterialCommunityIcons name="check" size={24} color={c.text} /> : null),
	},
];

const getGroupPosition = (index: number, count: number): 'top' | 'middle' | 'bottom' => {
	if (index === 0) {
		return 'top';
	}
	return index === count - 1 ? 'bottom' : 'middle';
};

const SelectOptionContrastPlaybook = () => {
	const { theme } = useTheme();
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	const selectedTheme = useAppSelector(state => state.settings.selectedTheme);
	const onPrimary = myContrastColor(primaryColor, theme as Parameters<typeof myContrastColor>[1], selectedTheme === 'dark');
	const ctx = { primary: primaryColor, text: theme.screen.text, icon: theme.screen.icon, onPrimary };
	return (
		<View style={styles.container} nativeID="select-option-contrast-playbook">
			{VARIANTS.map(variant => (
				<View key={variant.title} style={styles.variant}>
					<Text style={[styles.title, { color: theme.screen.text }]}>{variant.title}</Text>
					<View>
						{OPTIONS.map((option, index) => {
							const selected = index === 0;
							return (
								<SettingsList
									key={option}
									label={option}
									rightIcon={variant.right(selected, ctx)}
									groupPosition={getGroupPosition(index, OPTIONS.length)}
									showSeparator={index < OPTIONS.length - 1}
									noIconIndent
								/>
							);
						})}
					</View>
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', padding: 14, gap: 18 },
	variant: { gap: 6 },
	title: { fontSize: 13, fontWeight: '600', opacity: 0.8 },
	filled: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5 },
});

export default SelectOptionContrastPlaybook;
