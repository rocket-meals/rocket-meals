import React, { useEffect } from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** Ground below the photo and the colour the photo fades into, the text on it is white. */
export const LOGIN_PHOTO_GROUND = '#121212';

/** Seconds for one way of the slow pan from left to right. */
const PAN_DURATION_MS = 36000;

type LoginBackgroundProps = {
	imageUrl: string;
};

/**
 * Photo behind the sign in (app_settings.login_background_image, e.g. the canteen most users
 * chose). It pans slowly from left to right and back, and fades into a dark ground so the
 * buttons and texts on it stay readable. With "reduce motion" in the system settings the photo
 * stands still.
 */
const LoginBackground: React.FC<LoginBackgroundProps> = ({ imageUrl }) => {
	const { width, height } = useWindowDimensions();
	const reduceMotion = useReducedMotion();
	const progress = useSharedValue(0);
	const photoWidth = Math.round(width * 1.45);
	const photoHeight = Math.round(height * 0.52);
	const panDistance = photoWidth - width;

	useEffect(() => {
		if (reduceMotion) {
			progress.value = 0;
			return;
		}
		progress.value = withRepeat(withTiming(1, { duration: PAN_DURATION_MS, easing: Easing.inOut(Easing.quad) }), -1, true);
	}, [reduceMotion]);

	const panStyle = useAnimatedStyle(() => ({
		transform: [{ translateX: -panDistance * progress.value }],
	}));

	return (
		<View style={styles.container} pointerEvents="none" aria-hidden={true} importantForAccessibility="no-hide-descendants">
			<Animated.View style={[{ width: photoWidth, height: photoHeight }, panStyle]}>
				<Image source={{ uri: imageUrl }} style={{ width: photoWidth, height: photoHeight }} resizeMode="cover" accessible={false} />
			</Animated.View>
			<Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
				<Defs>
					<LinearGradient id="loginPhotoFade" x1="0" y1="0" x2="0" y2="1">
						<Stop offset="0" stopColor="#000000" stopOpacity="0.45" />
						<Stop offset="0.16" stopColor="#000000" stopOpacity="0.15" />
						<Stop offset="0.3" stopColor={LOGIN_PHOTO_GROUND} stopOpacity="0.55" />
						<Stop offset="0.42" stopColor={LOGIN_PHOTO_GROUND} stopOpacity="0.92" />
						<Stop offset="0.5" stopColor={LOGIN_PHOTO_GROUND} stopOpacity="1" />
						<Stop offset="1" stopColor={LOGIN_PHOTO_GROUND} stopOpacity="1" />
					</LinearGradient>
				</Defs>
				<Rect x="0" y="0" width="100%" height="100%" fill="url(#loginPhotoFade)" />
			</Svg>
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		bottom: 0,
		backgroundColor: LOGIN_PHOTO_GROUND,
		overflow: 'hidden',
	},
});

export default LoginBackground;
