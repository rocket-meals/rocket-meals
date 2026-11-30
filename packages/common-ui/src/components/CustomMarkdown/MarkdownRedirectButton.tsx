import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '../../context/ThemeContext';
import { myContrastColor } from '../../helpers/ColorHelper';

/**
 * Look and behaviour shared by every redirect button. Only the supported `type` values differ
 * per app, so those stay with the concrete component (see RedirectButtonProps in the frontend app).
 */
export type RedirectButtonBaseProps = {
	label: string;
	backgroundColor?: string;
	color?: string;
	onClick?: () => void;
};

export type MarkdownRedirectButtonProps = RedirectButtonBaseProps & {
	type: 'email' | 'tel' | 'link' | 'location';
};

const TYPE_ICONS: Record<MarkdownRedirectButtonProps['type'], React.ComponentProps<typeof MaterialCommunityIcons>['name']> = {
	email: 'email-outline',
	tel: 'phone-outline',
	location: 'map-marker-outline',
	link: 'open-in-new',
};

/**
 * Button for a link that stands alone in its paragraph: full width (up to a readable maximum),
 * the type icon on a tile on the left, the label left aligned and an arrow on the right, like a
 * settings row. Several links in a row form a compact list.
 */
const MarkdownRedirectButton: React.FC<MarkdownRedirectButtonProps> = ({ type, label, backgroundColor, color, onClick }) => {
	const { theme, isDark } = useTheme();
	const resolvedBackground = backgroundColor || theme.primary;
	const contrastColor = color || myContrastColor(resolvedBackground, theme, isDark);

	return (
		<TouchableOpacity style={[styles.container, { backgroundColor: resolvedBackground }]} onPress={onClick} accessibilityRole="link" accessibilityLabel={label}>
			<MaterialCommunityIcons name={TYPE_ICONS[type]} size={22} color={contrastColor} />
			<Text style={[styles.label, { color: contrastColor }]}>{label}</Text>
			<MaterialCommunityIcons name="chevron-right" size={24} color={contrastColor} />
		</TouchableOpacity>
	);
};

export default MarkdownRedirectButton;

const styles = StyleSheet.create({
	container: {
		flexDirection: 'row',
		alignItems: 'center',
		width: '100%',
		maxWidth: 560,
		minHeight: 52,
		borderRadius: 12,
		paddingVertical: 10,
		paddingLeft: 16,
		paddingRight: 10,
		gap: 12,
	},
	label: {
		flex: 1,
		fontSize: 16,
		lineHeight: 22,
		fontWeight: '600',
	},
});
