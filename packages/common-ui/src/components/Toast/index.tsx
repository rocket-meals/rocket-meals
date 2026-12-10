import React, { createContext, useCallback, useContext, useMemo, useRef, useState, ReactNode } from 'react';
import { Animated, Platform, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CommonUiComponentIds } from '../../constants/ComponentIds';
import { useTheme } from '../../context/ThemeContext';

// ─── Toast (global, short-lived feedback message) ─────────────────────────────
//
// Mount ToastProvider AROUND ModalProvider (or ModalContextProvider + ModalRenderer):
// its host view is rendered as a sibling AFTER the children with a zIndex above
// the modal container (999, see ModalProvider), so a toast triggered from inside
// a bottom-sheet modal (e.g. "copied to clipboard", "snowflake collected") is
// visible on top of the open sheet.
//
// Deliberately minimal: one toast at a time (a new show() replaces the current
// one and restarts the timer), fixed position at the top so the keyboard that
// is usually open inside input modals never covers it, and no touch handling -
// the host is pointerEvents="none" and can never block the UI underneath.
//
// The toast background is always fully opaque, so it stays readable above
// images and the dimmed modal overlay. Only the fade in/out animates opacity.

export type ToastType = 'success' | 'error' | 'info';

/**
 * Visual style of the toast.
 * - `card`: surface colored card (white / dark gray) with a colored accent bar and icon badge.
 * - `solid`: filled with the type color, white text.
 * - `inverted`: contrast snackbar, dark in light mode and light in dark mode, colored icon.
 */
export type ToastDesign = 'card' | 'solid' | 'inverted';

export const TOAST_DESIGNS: readonly ToastDesign[] = ['card', 'solid', 'inverted'];

export type ShowToastOptions = {
	type?: ToastType;
	/** How long the toast stays fully visible before fading out. Default 2000ms. */
	durationMs?: number;
};

export type ToastContextType = {
	show: (message: string, options?: ShowToastOptions) => void;
};

const ToastContext = createContext<ToastContextType | null>(null);

const DEFAULT_DURATION_MS = 2000;
const FADE_MS = 200;
const SLIDE_DISTANCE = 12;

const TOAST_ICONS: Record<ToastType, keyof typeof Ionicons.glyphMap> = {
	success: 'checkmark-circle',
	error: 'alert-circle',
	info: 'information-circle',
};

type ToastPalette = {
	background: string;
	border: string;
	text: string;
	icon: string;
	iconBadge: string | null;
	accentBar: string | null;
};

/** Opaque colors per type, design and color scheme. No alpha anywhere on purpose. */
const TYPE_COLORS: Record<ToastType, { main: string; mainDark: string; light: string; tintLight: string; tintDark: string }> = {
	success: { main: '#16a34a', mainDark: '#15803d', light: '#4ade80', tintLight: '#dcfce7', tintDark: '#14532d' },
	error: { main: '#dc2626', mainDark: '#b91c1c', light: '#f87171', tintLight: '#fee2e2', tintDark: '#7f1d1d' },
	info: { main: '#2563eb', mainDark: '#1d4ed8', light: '#93c5fd', tintLight: '#dbeafe', tintDark: '#1e3a8a' },
};

export function getToastPalette(design: ToastDesign, type: ToastType, isDark: boolean): ToastPalette {
	const colors = TYPE_COLORS[type];
	if (design === 'solid') {
		return {
			background: isDark ? colors.mainDark : colors.main,
			border: isDark ? colors.mainDark : colors.main,
			text: '#ffffff',
			icon: isDark ? colors.mainDark : colors.main,
			iconBadge: '#ffffff',
			accentBar: null,
		};
	}
	if (design === 'inverted') {
		return {
			background: isDark ? '#f3f4f6' : '#1f2937',
			border: isDark ? '#d1d5db' : '#111827',
			text: isDark ? '#111827' : '#f9fafb',
			icon: isDark ? colors.main : colors.light,
			iconBadge: null,
			accentBar: null,
		};
	}
	return {
		background: isDark ? '#1f2937' : '#ffffff',
		border: isDark ? '#374151' : '#e5e7eb',
		text: isDark ? '#f9fafb' : '#111827',
		icon: isDark ? colors.light : colors.main,
		iconBadge: isDark ? colors.tintDark : colors.tintLight,
		accentBar: isDark ? colors.light : colors.main,
	};
}

export type ToastViewProps = {
	message: string;
	type?: ToastType;
	design?: ToastDesign;
	/** Overrides the color scheme of the theme, e.g. to show light and dark side by side in a playbook. */
	isDark?: boolean;
	style?: StyleProp<ViewStyle>;
	nativeID?: string;
};

/** The static look of a toast, without animation or provider. Used by ToastProvider and the playbook. */
export const ToastView: React.FC<ToastViewProps> = ({ message, type = 'success', design = 'card', isDark, style, nativeID }) => {
	const theme = useTheme();
	const palette = getToastPalette(design, type, isDark ?? theme.isDark);
	const isSolid = design === 'solid';

	return (
		<View
			nativeID={nativeID}
			accessibilityRole="alert"
			accessibilityLiveRegion="polite"
			style={[
				styles.toast,
				isSolid ? styles.toastPill : null,
				{ backgroundColor: palette.background, borderColor: palette.border },
				palette.accentBar ? { borderLeftWidth: 5, borderLeftColor: palette.accentBar } : null,
				style,
			]}
		>
			<View style={[styles.iconWrapper, palette.iconBadge ? { backgroundColor: palette.iconBadge } : null]}>
				<Ionicons name={TOAST_ICONS[type]} size={palette.iconBadge ? 20 : 24} color={palette.icon} />
			</View>
			<Text style={[styles.toastText, { color: palette.text }]} numberOfLines={4}>
				{message}
			</Text>
		</View>
	);
};

export type ToastProviderProps = {
	children: ReactNode;
	/** Look of all toasts of this provider. Default `card`. */
	design?: ToastDesign;
};

type ToastState = {
	message: string;
	type: ToastType;
};

export const ToastProvider: React.FC<ToastProviderProps> = ({ children, design = 'card' }) => {
	const [toast, setToast] = useState<ToastState | null>(null);
	const progress = useRef(new Animated.Value(0)).current;
	const hideTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const insets = useSafeAreaInsets();

	const show = useCallback(
		(message: string, options?: ShowToastOptions) => {
			if (hideTimeoutRef.current) {
				clearTimeout(hideTimeoutRef.current);
				hideTimeoutRef.current = null;
			}
			setToast({ message, type: options?.type ?? 'success' });
			Animated.timing(progress, { toValue: 1, duration: FADE_MS, useNativeDriver: Platform.OS !== 'web' }).start();
			hideTimeoutRef.current = setTimeout(() => {
				Animated.timing(progress, { toValue: 0, duration: FADE_MS, useNativeDriver: Platform.OS !== 'web' }).start(
					({ finished }) => {
						// Only unmount if no newer show() has restarted the fade-in meanwhile.
						if (finished) setToast(null);
					},
				);
			}, options?.durationMs ?? DEFAULT_DURATION_MS);
		},
		[progress],
	);

	const contextValue = useMemo<ToastContextType>(() => ({ show }), [show]);
	const translateY = progress.interpolate({ inputRange: [0, 1], outputRange: [-SLIDE_DISTANCE, 0] });

	return (
		<ToastContext.Provider value={contextValue}>
			{children}
			{toast && (
				<View style={[styles.host, { top: insets.top + 12 }]} pointerEvents="none">
					<Animated.View style={[styles.animated, { opacity: progress, transform: [{ translateY }] }]}>
						<ToastView nativeID={CommonUiComponentIds.TOAST} message={toast.message} type={toast.type} design={design} />
					</Animated.View>
				</View>
			)}
		</ToastContext.Provider>
	);
};

export const useToast = (): ToastContextType => {
	const ctx = useContext(ToastContext);
	if (!ctx) throw new Error('useToast must be used within a ToastProvider');
	return ctx;
};

const styles = StyleSheet.create({
	host: {
		position: 'absolute',
		left: 0,
		right: 0,
		alignItems: 'center',
		paddingHorizontal: 16,
		// Above the modal container (zIndex 999 in ModalProvider), so toasts
		// triggered from inside a bottom-sheet modal stay visible.
		zIndex: 2000,
		elevation: 2000,
	},
	animated: {
		maxWidth: 480,
		width: '100%',
		alignItems: 'center',
	},
	toast: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		maxWidth: '100%',
		minHeight: 52,
		paddingLeft: 16,
		paddingRight: 18,
		paddingVertical: 12,
		borderRadius: 14,
		borderWidth: StyleSheet.hairlineWidth,
		shadowColor: '#000000',
		shadowOffset: { width: 0, height: 6 },
		shadowOpacity: 0.18,
		shadowRadius: 16,
		elevation: 8,
	},
	toastPill: {
		borderRadius: 28,
		paddingLeft: 10,
	},
	iconWrapper: {
		width: 32,
		height: 32,
		borderRadius: 16,
		alignItems: 'center',
		justifyContent: 'center',
	},
	toastText: {
		fontSize: 15,
		lineHeight: 20,
		fontWeight: '600',
		flexShrink: 1,
	},
});
