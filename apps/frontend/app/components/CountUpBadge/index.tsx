import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { CountUpBuffer, NumberHelper } from 'repo-depkit-common';
import { FontHelper } from 'repo-depkit-common-ui';
import { useTheme } from '@/hooks/useTheme';
import { myContrastColor } from '@/helper/ColorHelper';
import { useAppSelector } from '@/redux/hooks';
import { useLanguage } from '@/hooks/useLanguage';

/**
 * A live number in a colored badge, the same look as the user counter of the onboarding
 * ("Schön, dass du dabei bist, wie auch 12.345"). Every new `value` does not jump but counts up
 * evenly over `stepDurationMs` (the poll interval of the screen). Up to two newer values wait
 * (`CountUpBuffer`), so the number keeps climbing between two polls. The digits are zero padded to
 * the length of the target and use a monospace font, so the badge keeps its width while counting.
 * `small` fits as `rightElement` into a `SettingsList` row (event screen), `large` is for the monitor.
 */
export type CountUpBadgeSize = 'small' | 'medium' | 'large';

type CountUpBadgeProps = {
	value: number | null | undefined;
	stepDurationMs?: number;
	size?: CountUpBadgeSize;
	/** Text above the badge. */
	label?: string;
	/** Text below the badge. */
	caption?: string;
	/** Text color for label and caption, e.g. white on the monitor image. */
	textColor?: string;
	testID?: string;
};

/** How often the shown value is updated while it climbs. */
const TICK_MS = 60;
const COUNT_FONT_FAMILY = FontHelper.getMonospaceFontFamily();

const SIZES: Record<CountUpBadgeSize, { fontSize: number; paddingHorizontal: number; paddingVertical: number; borderRadius: number; labelSize: number }> = {
	small: { fontSize: 18, paddingHorizontal: 12, paddingVertical: 4, borderRadius: 10, labelSize: 14 },
	medium: { fontSize: 48, paddingHorizontal: 32, paddingVertical: 16, borderRadius: 24, labelSize: 16 },
	large: { fontSize: 96, paddingHorizontal: 48, paddingVertical: 20, borderRadius: 36, labelSize: 28 },
};

const CountUpBadge: React.FC<CountUpBadgeProps> = ({ value, stepDurationMs = CountUpBuffer.DEFAULT_STEP_DURATION_MS, size = 'medium', label, caption, textColor, testID }) => {
	const { theme } = useTheme();
	const { language } = useLanguage();
	const { primaryColor, selectedTheme } = useAppSelector(state => state.settings);
	const contrastColor = myContrastColor(primaryColor, theme, selectedTheme === 'dark');
	const bufferRef = useRef(new CountUpBuffer({ stepDurationMs }));
	const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
	const [shown, setShown] = useState<number | null>(null);

	useEffect(() => {
		if (value === null || value === undefined) {
			return;
		}
		const buffer = bufferRef.current;
		buffer.push(value, Date.now());
		const tick = () => {
			const now = Date.now();
			setShown(buffer.getValue(now));
			if (!buffer.isAnimating(now) && buffer.getQueueLength() === 0 && timerRef.current) {
				clearInterval(timerRef.current);
				timerRef.current = null;
			}
		};
		tick();
		if (!timerRef.current && buffer.isAnimating(Date.now())) {
			timerRef.current = setInterval(tick, TICK_MS);
		}
	}, [value]);

	useEffect(
		() => () => {
			if (timerRef.current) clearInterval(timerRef.current);
		},
		[]
	);

	const digits = String(Math.max(0, Math.floor(bufferRef.current.getTarget() ?? shown ?? 0))).length;
	const text = useMemo(() => NumberHelper.formatZeroPadded(shown ?? 0, digits, language), [shown, digits, language]);
	const sizeStyle = SIZES[size];

	return (
		<View style={styles.container} testID={testID}>
			{label ? <Text style={[styles.label, { color: textColor ?? theme.screen.text, fontSize: sizeStyle.labelSize }]}>{label}</Text> : null}
			<View
				style={[
					styles.badge,
					size !== 'small' && styles.badgeWide,
					{
						backgroundColor: primaryColor,
						paddingHorizontal: sizeStyle.paddingHorizontal,
						paddingVertical: sizeStyle.paddingVertical,
						borderRadius: sizeStyle.borderRadius,
					},
				]}
			>
				<Text style={[styles.number, { color: contrastColor, fontSize: sizeStyle.fontSize }]} accessibilityLiveRegion="polite">
					{text}
				</Text>
			</View>
			{caption ? <Text style={[styles.caption, { color: textColor ?? theme.inactiveText, fontSize: sizeStyle.labelSize * 0.85 }]}>{caption}</Text> : null}
		</View>
	);
};

const styles = StyleSheet.create({
	container: {
		alignItems: 'center',
		gap: 10,
	},
	label: {
		fontWeight: '600',
		textAlign: 'center',
	},
	badge: {
		alignItems: 'center',
		justifyContent: 'center',
	},
	badgeWide: {
		minWidth: '50%',
	},
	number: {
		fontFamily: COUNT_FONT_FAMILY,
		fontWeight: '700',
		fontVariant: ['tabular-nums'],
	},
	caption: {
		textAlign: 'center',
	},
});

export default CountUpBadge;
