import React from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { myContrastColor } from '../../helpers/ColorHelper';
import SettingsList from '../SettingsList';
import type { SettingsListItemBaseProps, SettingsListProps } from '../SettingsList/types';

export type SettingsListSelectOptionSingleProps = Pick<
	SettingsListItemBaseProps,
	'leftIcon' | 'iconBgColor' | 'showSeparator' | 'noIconIndent'
> & {
	label: string;
	onPress: () => void;
	selectionColor?: string;
	isSelected: boolean;
	groupPosition?: SettingsListProps['groupPosition'];
	nativeID?: string;
	/** Optional content rendered to the left of the radio button. */
	extraRightContent?: React.ReactNode;
};

const SettingsListSelectOptionSingle: React.FC<SettingsListSelectOptionSingleProps> = ({
	label,
	leftIcon,
	iconBgColor,
	selectionColor,
	isSelected,
	onPress,
	groupPosition,
	showSeparator = true,
	noIconIndent = false,
	nativeID,
	extraRightContent,
}) => {
	const { theme, isDark } = useTheme();
	const resolvedSelectionColor = selectionColor ?? iconBgColor ?? theme.screen.text;

	// Selected: filled circle in the selection color with a check in its contrast color.
	// The border in the text color keeps the circle visible even when the selection color
	// (e.g. a light yellow) is close to the background.
	const radioButton = isSelected ? (
		<View style={[styles.selectedCircle, { backgroundColor: resolvedSelectionColor, borderColor: theme.screen.text }]}>
			<MaterialCommunityIcons name="check" size={16} color={myContrastColor(resolvedSelectionColor, theme, isDark)} />
		</View>
	) : (
		<MaterialCommunityIcons name="radiobox-blank" size={24} color={theme.screen.icon} />
	);

	return (
		<SettingsList
			label={label}
			leftIcon={leftIcon}
			iconBgColor={iconBgColor}
			groupPosition={groupPosition}
			showSeparator={showSeparator}
			noIconIndent={noIconIndent}
			nativeID={nativeID}
			rightElement={
				extraRightContent ? (
					<View style={styles.rightRow}>
						{extraRightContent}
						{radioButton}
					</View>
				) : undefined
			}
			rightIcon={!extraRightContent ? radioButton : undefined}
			handleFunction={onPress}
		/>
	);
};

export default SettingsListSelectOptionSingle;

const styles = StyleSheet.create({
	selectedCircle: {
		width: 24,
		height: 24,
		borderRadius: 12,
		borderWidth: 1.5,
		alignItems: 'center',
		justifyContent: 'center',
	},
	rightRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
});
