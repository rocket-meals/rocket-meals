import React, { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';
import { GEONEXIA_BLUE } from '../StartupLoader';

type EmptyStateProps = {
	/** Icon inside the hexagon badge, e.g. <Ionicons name="fitness-outline" size={34} color={...} />. */
	renderIcon: (color: string) => React.ReactNode;
	title: string;
	description?: string;
	/** Accent of the badge, defaults to the brand blue. */
	color?: string;
	style?: StyleProp<ViewStyle>;
};

const BADGE_SIZE = 104;

/**
 * Friendly empty state used by the list screens (activities, routes,
 * statistics). The hexagon badge floats gently, the texts fade in from below.
 */
export default function EmptyState({ renderIcon, title, description, color = GEONEXIA_BLUE, style }: Readonly<EmptyStateProps>) {
	const { theme, isDark } = useTheme();
	const intro = useRef(new Animated.Value(0)).current;
	const float = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.spring(intro, { toValue: 1, friction: 8, tension: 50, useNativeDriver: true }).start();
		const loop = Animated.loop(
			Animated.sequence([
				Animated.timing(float, { toValue: 1, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
				Animated.timing(float, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
			]),
		);
		loop.start();
		return () => loop.stop();
	}, [intro, float]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [16, 0] });
	const floatY = float.interpolate({ inputRange: [0, 1], outputRange: [0, -6] });
	const badgeScale = intro.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] });

	return (
		<Animated.View style={[styles.container, { opacity: intro, transform: [{ translateY }] }, style]}>
			<Animated.View style={[styles.badge, { transform: [{ translateY: floatY }, { scale: badgeScale }] }]}>
				<MaterialCommunityIcons
					name="hexagon"
					size={BADGE_SIZE}
					color={color}
					style={[styles.badgeFill, { opacity: isDark ? 0.24 : 0.12 }]}
				/>
				<MaterialCommunityIcons name="hexagon-outline" size={BADGE_SIZE} color={color} style={[styles.badgeFill, { opacity: 0.35 }]} />
				{renderIcon(color)}
			</Animated.View>
			<Text style={[styles.title, { color: theme.screen.text }]}>{title}</Text>
			{description ? <Text style={[styles.description, { color: theme.screen.placeholder }]}>{description}</Text> : null}
		</Animated.View>
	);
}

const styles = StyleSheet.create({
	container: {
		alignItems: 'center',
		paddingHorizontal: 32,
		paddingVertical: 32,
	},
	badge: {
		width: BADGE_SIZE,
		height: BADGE_SIZE,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 16,
	},
	badgeFill: {
		position: 'absolute',
	},
	title: {
		fontSize: 20,
		fontWeight: '700',
		textAlign: 'center',
		marginBottom: 6,
	},
	description: {
		fontSize: 15,
		lineHeight: 21,
		textAlign: 'center',
		maxWidth: 320,
	},
});
