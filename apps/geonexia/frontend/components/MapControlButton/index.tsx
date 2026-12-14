import React from 'react';
import { StyleSheet, TouchableOpacity, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { GEONEXIA_BLUE } from '../StartupLoader';

/** One size for every floating button on a Geonexia map. */
export const MAP_CONTROL_SIZE = 44;
export const MAP_CONTROL_ICON_SIZE = 24;
export const MAP_CONTROL_RADIUS = 12;
export const MAP_CONTROL_GAP = 8;
export const MAP_CONTROL_BACKGROUND = '#ffffff';
export const MAP_CONTROL_ICON_COLOR = '#374151';

type MapControlButtonProps = Readonly<{
	iconName: React.ComponentProps<typeof MaterialIcons>['name'];
	onPress: () => void;
	/** Filled with `activeColor` and a white icon, e.g. while a mode is switched on. */
	active?: boolean;
	activeColor?: string;
	/** Icon color while not active. Use it to show a state without filling the button. */
	iconColor?: string;
	accessibilityLabel?: string;
	style?: StyleProp<ViewStyle>;
}>;

/**
 * Square floating map button (compass, home, search, edit, ...). Every map in
 * Geonexia uses it so the controls share size, corner radius, shadow and colors.
 */
export default function MapControlButton({
	iconName,
	onPress,
	active = false,
	activeColor = GEONEXIA_BLUE,
	iconColor = MAP_CONTROL_ICON_COLOR,
	accessibilityLabel,
	style,
}: MapControlButtonProps) {
	return (
		<TouchableOpacity
			style={[styles.button, active && { backgroundColor: activeColor }, style]}
			onPress={onPress}
			activeOpacity={0.8}
			accessibilityRole="button"
			accessibilityLabel={accessibilityLabel}
			accessibilityState={{ selected: active }}
		>
			<MaterialIcons name={iconName} size={MAP_CONTROL_ICON_SIZE} color={active ? '#ffffff' : iconColor} />
		</TouchableOpacity>
	);
}

export const mapControlStyles = StyleSheet.create({
	button: {
		width: MAP_CONTROL_SIZE,
		height: MAP_CONTROL_SIZE,
		borderRadius: MAP_CONTROL_RADIUS,
		backgroundColor: MAP_CONTROL_BACKGROUND,
		alignItems: 'center',
		justifyContent: 'center',
		shadowColor: '#000',
		shadowOffset: { width: 0, height: 2 },
		shadowOpacity: 0.18,
		shadowRadius: 4,
		elevation: 4,
	},
	column: {
		gap: MAP_CONTROL_GAP,
		alignItems: 'center',
	},
});

const styles = mapControlStyles;
