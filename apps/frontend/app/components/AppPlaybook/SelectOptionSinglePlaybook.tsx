import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import SettingsListSelectOptionSingle from '@/components/SettingsListSelectOptionSingle/SettingsListSelectOptionSingle';
import { useTheme } from '@/hooks/useTheme';
import { useAppSelector } from '@/redux/hooks';

/**
 * The selected state of every select list: a filled circle in the selection color with a check in
 * its contrast color. Shown with the project color (yellow, where the old radio was hard to see) and a dark
 * color. Sample texts, developer page, not translated.
 */
const OPTIONS = ['Automatisch', 'Hell', 'Dunkel'];
const DARK_BLUE = '#1E3A8A';

const getGroupPosition = (index: number, count: number): 'top' | 'middle' | 'bottom' => {
	if (index === 0) {
		return 'top';
	}
	return index === count - 1 ? 'bottom' : 'middle';
};

const SelectOptionList = ({ title, color }: { title: string; color: string }) => {
	const { theme } = useTheme();
	const [selected, setSelected] = useState(OPTIONS[0]);
	return (
		<View style={styles.group}>
			<Text style={[styles.title, { color: theme.screen.text }]}>{title}</Text>
			<View>
				{OPTIONS.map((option, index) => (
					<SettingsListSelectOptionSingle
						key={option}
						label={option}
						selectionColor={color}
						isSelected={option === selected}
						onPress={() => setSelected(option)}
						groupPosition={getGroupPosition(index, OPTIONS.length)}
						showSeparator={index < OPTIONS.length - 1}
						noIconIndent
					/>
				))}
			</View>
		</View>
	);
};

const SelectOptionSinglePlaybook = () => {
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	return (
		<View style={styles.container} nativeID="select-option-single-playbook">
			<SelectOptionList title="Projektfarbe" color={primaryColor} />
			<SelectOptionList title="Andere Projektfarbe (dunkel)" color={DARK_BLUE} />
		</View>
	);
};

const styles = StyleSheet.create({
	container: { width: '100%', padding: 14, gap: 18 },
	group: { gap: 6 },
	title: { fontSize: 13, fontWeight: '600', opacity: 0.8 },
});

export default SelectOptionSinglePlaybook;
