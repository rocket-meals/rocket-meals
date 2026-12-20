import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useTheme } from '@/hooks/useTheme';
import { useDayHeaderSize } from '@/hooks/useDayHeaderSize';

/**
 * Playbook page with design variants for the line above each day in the food offers list: the day
 * with its opening hours on the left, the canteen visits on the right. Goal: both in one line, also
 * on narrow phones (320 and 375 pt). Sample data: signed in, 3 friends, 124 visitors.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];

interface Sizes {
	fontSize: number;
	iconSize: number;
	paddingHorizontal: number;
	paddingVertical: number;
	gap: number;
}

const DAYS = [
	{ label: 'Heute', short: 'Heute', hours: '11:30-14:15' },
	{ label: 'Montag, 21.12.', short: 'Mo 21.12.', hours: '11:30-14:15' },
];

const FRIENDS = '3';
const TOTAL = '124';

/** One rounded box made of parts with a thin line between them, like the day box and the visits box. */
const Box: React.FC<{ parts: React.ReactNode[]; sizes: Sizes; style?: object }> = ({ parts, sizes, style }) => {
	const { theme } = useTheme();
	return (
		<View style={[styles.box, { backgroundColor: theme.screen.iconBg }, style]}>
			{parts.map((part, index) => (
				<React.Fragment key={index}>
					{index > 0 ? <View style={[styles.separator, { backgroundColor: theme.screen.text }]} /> : null}
					<View style={[styles.part, { paddingHorizontal: sizes.paddingHorizontal, paddingVertical: sizes.paddingVertical, gap: sizes.gap }]}>{part}</View>
				</React.Fragment>
			))}
		</View>
	);
};

const IconText: React.FC<{ icon?: IconName; text?: string; sizes: Sizes; shrink?: boolean }> = ({ icon, text, sizes, shrink }) => {
	const { theme } = useTheme();
	return (
		<>
			{icon ? <MaterialCommunityIcons name={icon} size={sizes.iconSize} color={theme.screen.text} /> : null}
			{text ? (
				<Text style={[{ color: theme.screen.text, fontSize: sizes.fontSize }, shrink ? styles.shrinkText : null]} numberOfLines={1}>
					{text}
				</Text>
			) : null}
		</>
	);
};

const Counts: React.FC<{ sizes: Sizes; showFriends: boolean }> = ({ sizes, showFriends }) => (
	<>
		{showFriends ? (
			<View style={[styles.inline, { gap: 2 }]}>
				<IconText icon="account-heart" text={FRIENDS} sizes={sizes} />
			</View>
		) : null}
		<View style={[styles.inline, { gap: 2, marginLeft: showFriends ? sizes.gap + 2 : 0 }]}>
			<IconText icon="account-group" text={TOTAL} sizes={sizes} />
		</View>
	</>
);

/** Day box left, visits box right, the visits box wraps into a second line when both do not fit. */
const SplitRow: React.FC<{ day: (typeof DAYS)[number]; sizes: Sizes; shortDay?: boolean; hideClock?: boolean; showFriends?: boolean; wrap?: boolean }> = ({
	day,
	sizes,
	shortDay,
	hideClock,
	showFriends = true,
	wrap = true,
}) => (
	<View style={[styles.row, wrap ? styles.rowWrap : null]}>
		<Box
			sizes={sizes}
			style={wrap ? styles.leftWrap : styles.leftShrink}
			parts={[<IconText key="day" text={shortDay ? day.short : day.label} sizes={sizes} shrink={!wrap} />, <IconText key="hours" icon={hideClock ? undefined : 'clock-outline'} text={day.hours} sizes={sizes} shrink={!wrap} />]}
		/>
		<Box sizes={sizes} style={styles.right} parts={[<IconText key="join" icon="silverware-fork-knife" sizes={sizes} />, <Counts key="counts" sizes={sizes} showFriends={showFriends} />]} />
	</View>
);

/** Day and hours stacked in the left box, friends and visitors stacked in the right box. */
const StackedRow: React.FC<{ day: (typeof DAYS)[number]; sizes: Sizes }> = ({ day, sizes }) => {
	const { theme } = useTheme();
	const small = { ...sizes, fontSize: sizes.fontSize - 2, iconSize: sizes.iconSize - 2 };
	return (
		<View style={styles.row}>
			<Box
				sizes={sizes}
				style={styles.leftShrink}
				parts={[
					<View key="stack" style={styles.stack}>
						<Text style={{ color: theme.screen.text, fontSize: sizes.fontSize, fontFamily: 'Poppins_600SemiBold' }} numberOfLines={1}>
							{day.label}
						</Text>
						<View style={[styles.inline, { gap: 3 }]}>
							<IconText icon="clock-outline" text={day.hours} sizes={small} />
						</View>
					</View>,
				]}
			/>
			<Box
				sizes={sizes}
				style={styles.right}
				parts={[
					<IconText key="join" icon="silverware-fork-knife" sizes={sizes} />,
					<View key="stack" style={styles.stack}>
						<View style={[styles.inline, { gap: 3 }]}>
							<IconText icon="account-group" text={TOTAL} sizes={sizes} />
						</View>
						<View style={[styles.inline, { gap: 3 }]}>
							<IconText icon="account-heart" text={FRIENDS} sizes={small} />
						</View>
					</View>,
				]}
			/>
		</View>
	);
};

/** One bar over the whole width: day, hours, then the visits pushed to the right end. */
const BarRow: React.FC<{ day: (typeof DAYS)[number]; sizes: Sizes }> = ({ day, sizes }) => {
	const { theme } = useTheme();
	const separator = <View style={[styles.separator, { backgroundColor: theme.screen.text }]} />;
	const partStyle = { paddingHorizontal: sizes.paddingHorizontal, paddingVertical: sizes.paddingVertical, gap: sizes.gap };
	return (
		<View style={styles.row}>
			<View style={[styles.box, styles.bar, { backgroundColor: theme.screen.iconBg }]}>
				<View style={[styles.part, styles.barShrink, partStyle]}>
					<IconText text={day.label} sizes={sizes} shrink />
				</View>
				{separator}
				<View style={[styles.part, partStyle]}>
					<IconText icon="clock-outline" text={day.hours} sizes={sizes} />
				</View>
				<View style={styles.barSpacer} />
				{separator}
				<View style={[styles.part, partStyle]}>
					<IconText icon="silverware-fork-knife" sizes={sizes} />
				</View>
				{separator}
				<View style={[styles.part, partStyle]}>
					<Counts sizes={sizes} showFriends />
				</View>
			</View>
		</View>
	);
};

const DayHeaderDesignsPlaybook = () => {
	const { theme } = useTheme();
	const current = useDayHeaderSize();
	const currentSizes: Sizes = { ...current, paddingHorizontal: 10, paddingVertical: 6, gap: 4 };
	const compact: Sizes = { fontSize: 14, iconSize: 15, paddingHorizontal: 6, paddingVertical: 6, gap: 3 };
	const stacked: Sizes = { fontSize: 14, iconSize: 15, paddingHorizontal: 8, paddingVertical: 4, gap: 3 };

	const variants: { title: string; render: (day: (typeof DAYS)[number]) => React.ReactNode }[] = [
		{ title: 'A: Aktuell (Besucher rutschen in zweite Zeile)', render: day => <SplitRow day={day} sizes={currentSizes} /> },
		{ title: 'B: Kompakt (14 pt, weniger Innenabstand)', render: day => <SplitRow day={day} sizes={compact} wrap={false} /> },
		{ title: 'C: Kompakt, kurzer Tag, ohne Uhr Icon', render: day => <SplitRow day={day} sizes={compact} wrap={false} shortDay hideClock /> },
		{ title: 'D: Nur Gesamtzahl (ohne Freunde)', render: day => <SplitRow day={day} sizes={compact} wrap={false} showFriends={false} /> },
		{ title: 'E: Zweizeilig in den Boxen', render: day => <StackedRow day={day} sizes={stacked} /> },
		{ title: 'F: Eine Leiste über die ganze Breite', render: day => <BarRow day={day} sizes={compact} /> },
	];

	return (
		<View style={styles.container} nativeID="day-header-designs-playbook">
			{variants.map(variant => (
				<View key={variant.title} style={styles.variant}>
					<Text style={[styles.title, { color: theme.screen.text }]}>{variant.title}</Text>
					{DAYS.map(day => (
						<React.Fragment key={day.label}>{variant.render(day)}</React.Fragment>
					))}
				</View>
			))}
		</View>
	);
};

const styles = StyleSheet.create({
	// Cancels the 20 pt padding of the playbook page: the rows then have the same width as in the food offers list
	container: { alignSelf: 'stretch', paddingVertical: 8, gap: 20, marginHorizontal: -20 },
	variant: { gap: 8 },
	title: { fontSize: 13, fontWeight: '600', opacity: 0.7, paddingHorizontal: 10 },
	row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, gap: 6 },
	rowWrap: { flexWrap: 'wrap', rowGap: 8, gap: 0 },
	leftWrap: { flexShrink: 1, marginRight: 8 },
	leftShrink: { flexShrink: 1, minWidth: 0 },
	right: { marginLeft: 'auto', flexShrink: 0 },
	box: { flexDirection: 'row', alignItems: 'stretch', borderRadius: 8, overflow: 'hidden' },
	part: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, minWidth: 0 },
	separator: { width: 1, opacity: 0.2 },
	inline: { flexDirection: 'row', alignItems: 'center' },
	stack: { justifyContent: 'center', flexShrink: 1, minWidth: 0 },
	shrinkText: { flexShrink: 1 },
	bar: { flex: 1 },
	barShrink: { flexShrink: 1 },
	barSpacer: { flex: 1 },
});

export default DayHeaderDesignsPlaybook;
