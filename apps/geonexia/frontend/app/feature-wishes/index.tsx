import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getEmail, interpolateTranslation } from 'repo-depkit-common';
import { SettingsListGroupTitle, getStorageItem, setStorageItem, useTheme } from 'repo-depkit-common-ui';
import { GEONEXIA_BLUE, GEONEXIA_GREEN } from '../../components/StartupLoader';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

type IconName = React.ComponentProps<typeof MaterialCommunityIcons>['name'];
type Translate = ReturnType<typeof useTranslation>['translate'];
type AppTheme = ReturnType<typeof useTheme>['theme'];

type FeatureWish = {
	id: string;
	icon: IconName;
	color: string;
	title: GeonexiaTranslationKeys;
	text: GeonexiaTranslationKeys;
};

/** Ideas Geonexia might grow into. Users mark the ones they want and send them by email. */
const FEATURE_WISHES: FeatureWish[] = [
	{ id: 'friends', icon: 'account-group', color: GEONEXIA_BLUE, title: GeonexiaTranslationKeys.settings_wish_friends_title, text: GeonexiaTranslationKeys.settings_wish_friends_text },
	{ id: 'planning', icon: 'map-marker-path', color: '#7c3aed', title: GeonexiaTranslationKeys.settings_wish_planning_title, text: GeonexiaTranslationKeys.settings_wish_planning_text },
	{ id: 'offline', icon: 'cloud-off-outline', color: '#0891b2', title: GeonexiaTranslationKeys.settings_wish_offline_title, text: GeonexiaTranslationKeys.settings_wish_offline_text },
	{ id: 'watch', icon: 'watch-variant', color: '#e11d48', title: GeonexiaTranslationKeys.settings_wish_watch_title, text: GeonexiaTranslationKeys.settings_wish_watch_text },
	{ id: 'import', icon: 'file-import-outline', color: '#ea580c', title: GeonexiaTranslationKeys.settings_wish_import_title, text: GeonexiaTranslationKeys.settings_wish_import_text },
	{ id: 'heatmap', icon: 'fire', color: '#dc2626', title: GeonexiaTranslationKeys.settings_wish_heatmap_title, text: GeonexiaTranslationKeys.settings_wish_heatmap_text },
	{ id: 'widgets', icon: 'widgets-outline', color: GEONEXIA_GREEN, title: GeonexiaTranslationKeys.settings_wish_widgets_title, text: GeonexiaTranslationKeys.settings_wish_widgets_text },
];

const VOTES_STORAGE_KEY = 'geonexia-feature-wish-votes.json';

async function loadVotes(): Promise<string[]> {
	try {
		const raw = await getStorageItem(VOTES_STORAGE_KEY);
		if (raw === null) return [];
		const parsed = JSON.parse(raw) as { ids?: unknown };
		return Array.isArray(parsed.ids) ? parsed.ids.filter((id): id is string => typeof id === 'string') : [];
	} catch {
		return [];
	}
}

async function saveVotes(ids: string[]): Promise<void> {
	try {
		await setStorageItem(VOTES_STORAGE_KEY, JSON.stringify({ ids }));
	} catch (err) {
		console.warn('[FeatureWishes] Failed to save votes:', err);
	}
}

function buildMailUrl(email: string, votedIds: Set<string>, translate: Translate): string {
	const selected = FEATURE_WISHES.filter((wish) => votedIds.has(wish.id)).map((wish) => `• ${translate(wish.title)}`);
	const parts = [
		...(selected.length > 0 ? [translate(GeonexiaTranslationKeys.settings_wishes_mail_selected), ...selected, ''] : []),
		translate(GeonexiaTranslationKeys.settings_wishes_mail_own_idea),
		'',
	];
	const subject = encodeURIComponent(translate(GeonexiaTranslationKeys.settings_wishes_mail_subject));
	const body = encodeURIComponent(parts.join('\n'));
	return `mailto:${email}?subject=${subject}&body=${body}`;
}

// ─── Hero ─────────────────────────────────────────────────────────────────────

function WishesHero({ selectedCount, translate, theme, isDark }: Readonly<{ selectedCount: number; translate: Translate; theme: AppTheme; isDark: boolean }>) {
	const intro = useRef(new Animated.Value(0)).current;

	useEffect(() => {
		Animated.spring(intro, { toValue: 1, friction: 9, tension: 60, useNativeDriver: true }).start();
	}, [intro]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [14, 0] });
	const tint = isDark ? 'rgba(37,99,235,0.18)' : 'rgba(37,99,235,0.08)';

	return (
		<Animated.View style={[styles.hero, { backgroundColor: tint, borderColor: isDark ? 'rgba(96,165,250,0.25)' : 'rgba(37,99,235,0.15)', opacity: intro, transform: [{ translateY }] }]}>
			<View pointerEvents="none" style={StyleSheet.absoluteFill}>
				<MaterialCommunityIcons name="hexagon-outline" size={140} color={isDark ? 'rgba(96,165,250,0.10)' : 'rgba(37,99,235,0.07)'} style={styles.heroHexLarge} />
				<MaterialCommunityIcons name="hexagon" size={46} color={isDark ? 'rgba(96,165,250,0.10)' : 'rgba(37,99,235,0.06)'} style={styles.heroHexSmall} />
			</View>
			<View style={styles.heroBadge}>
				<MaterialCommunityIcons name="hexagon" size={60} color={GEONEXIA_BLUE} style={StyleSheet.absoluteFill} />
				<MaterialCommunityIcons name="lightbulb-on-outline" size={26} color="#ffffff" />
			</View>
			<Text style={[styles.heroTitle, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.settings_wishes_hero_title)}
			</Text>
			<Text style={[styles.heroText, { color: theme.screen.text }]}>
				{translate(GeonexiaTranslationKeys.settings_wishes_hero_text)}
			</Text>
			{selectedCount > 0 ? (
				<View style={styles.heroCountPill}>
					<MaterialCommunityIcons name="check-circle" size={14} color="#ffffff" />
					<Text style={styles.heroCountText}>
						{interpolateTranslation(translate(GeonexiaTranslationKeys.settings_wishes_selected_count), { count: selectedCount })}
					</Text>
				</View>
			) : null}
		</Animated.View>
	);
}

// ─── Wish card ────────────────────────────────────────────────────────────────

function WishCard({
	wish,
	voted,
	onToggle,
	index,
	translate,
	theme,
}: Readonly<{
	wish: FeatureWish;
	voted: boolean;
	onToggle: (id: string) => void;
	index: number;
	translate: Translate;
	theme: AppTheme;
}>) {
	const intro = useRef(new Animated.Value(0)).current;
	const pop = useRef(new Animated.Value(1)).current;

	useEffect(() => {
		Animated.timing(intro, { toValue: 1, duration: 320, delay: 80 + index * 55, useNativeDriver: true }).start();
	}, [intro, index]);

	const handlePress = useCallback(() => {
		pop.setValue(0.9);
		Animated.spring(pop, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }).start();
		onToggle(wish.id);
	}, [onToggle, pop, wish.id]);

	const translateY = intro.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
	const voteLabel = translate(voted ? GeonexiaTranslationKeys.settings_wishes_voted : GeonexiaTranslationKeys.settings_wishes_vote);

	return (
		<Animated.View
			style={[
				styles.card,
				{
					backgroundColor: theme.screen.iconBg,
					borderColor: voted ? wish.color : 'transparent',
					opacity: intro,
					transform: [{ translateY }],
				},
			]}
		>
			<View style={styles.cardHeader}>
				<View style={styles.cardBadge}>
					<MaterialCommunityIcons name="hexagon" size={46} color={wish.color} style={StyleSheet.absoluteFill} />
					<MaterialCommunityIcons name={wish.icon} size={22} color="#ffffff" />
				</View>
				<View style={styles.cardTextColumn}>
					<Text style={[styles.cardTitle, { color: theme.screen.text }]} numberOfLines={2}>
						{translate(wish.title)}
					</Text>
					<Text style={[styles.cardText, { color: theme.screen.placeholder }]}>
						{translate(wish.text)}
					</Text>
				</View>
			</View>
			<Animated.View style={[styles.voteRow, { transform: [{ scale: pop }] }]}>
				<Pressable
					onPress={handlePress}
					style={({ pressed }) => [
						styles.voteButton,
						voted
							? { backgroundColor: wish.color, borderColor: wish.color }
							: { backgroundColor: `${wish.color}1f`, borderColor: 'transparent' },
						pressed && styles.votePressed,
					]}
					accessibilityRole="button"
					accessibilityState={{ selected: voted }}
					accessibilityLabel={`${translate(wish.title)}: ${voteLabel}`}
				>
					<MaterialCommunityIcons name={voted ? 'thumb-up' : 'thumb-up-outline'} size={16} color={voted ? '#ffffff' : wish.color} />
					<Text style={[styles.voteText, { color: voted ? '#ffffff' : wish.color }]}>{voteLabel}</Text>
				</Pressable>
			</Animated.View>
		</Animated.View>
	);
}

// ─── Screen ───────────────────────────────────────────────────────────────────

const FeatureWishesRoute = () => {
	const { theme, isDark } = useTheme();
	const { translate } = useTranslation();
	const { showAlert } = useGeonexiaAlert();
	const [votedIds, setVotedIds] = useState<Set<string>>(new Set());

	useEffect(() => {
		void loadVotes().then((ids) => setVotedIds(new Set(ids)));
	}, []);

	const handleToggle = useCallback((id: string) => {
		setVotedIds((prev) => {
			const next = new Set(prev);
			if (next.has(id)) {
				next.delete(id);
			} else {
				next.add(id);
			}
			void saveVotes([...next]);
			return next;
		});
	}, []);

	const email = useMemo(() => getEmail(), []);

	const handleSend = useCallback(async () => {
		const url = buildMailUrl(email, votedIds, translate);
		try {
			await Linking.openURL(url);
		} catch {
			showAlert(
				translate(GeonexiaTranslationKeys.settings_wishes_mail_error_title),
				interpolateTranslation(translate(GeonexiaTranslationKeys.settings_wishes_mail_error_message), { email }),
			);
		}
	}, [email, votedIds, translate, showAlert]);

	return (
		<View style={[styles.container, { backgroundColor: theme.screen.background }]}>
			<ScrollView contentContainerStyle={styles.content}>
				<View style={styles.column}>
					<WishesHero selectedCount={votedIds.size} translate={translate} theme={theme} isDark={isDark} />

					<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.settings_wishes_section_title)} />
					<View style={styles.cardList}>
						{FEATURE_WISHES.map((wish, index) => (
							<WishCard
								key={wish.id}
								wish={wish}
								voted={votedIds.has(wish.id)}
								onToggle={handleToggle}
								index={index}
								translate={translate}
								theme={theme}
							/>
						))}
					</View>

					<View style={[styles.ctaCard, { backgroundColor: theme.screen.iconBg }]}>
						<View style={styles.ctaHeader}>
							<MaterialCommunityIcons name="message-draw" size={22} color={GEONEXIA_GREEN} />
							<Text style={[styles.ctaTitle, { color: theme.screen.text }]}>
								{translate(GeonexiaTranslationKeys.settings_wishes_own_title)}
							</Text>
						</View>
						<Text style={[styles.ctaText, { color: theme.screen.placeholder }]}>
							{translate(GeonexiaTranslationKeys.settings_wishes_own_text)}
						</Text>
						<Pressable
							onPress={() => void handleSend()}
							style={({ pressed }) => [styles.ctaButton, pressed && styles.votePressed]}
							accessibilityRole="button"
						>
							<MaterialCommunityIcons name="email-fast-outline" size={18} color="#ffffff" />
							<Text style={styles.ctaButtonText}>{translate(GeonexiaTranslationKeys.settings_wishes_send)}</Text>
						</Pressable>
					</View>
				</View>
			</ScrollView>
		</View>
	);
};

export default FeatureWishesRoute;

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	content: {
		paddingHorizontal: 16,
		paddingTop: 16,
		paddingBottom: 40,
	},
	column: {
		width: '100%',
		maxWidth: 720,
		alignSelf: 'center',
	},
	hero: {
		borderRadius: 20,
		borderWidth: 1,
		padding: 20,
		overflow: 'hidden',
		gap: 8,
	},
	heroHexLarge: {
		position: 'absolute',
		right: -36,
		top: -30,
	},
	heroHexSmall: {
		position: 'absolute',
		right: 84,
		bottom: -14,
	},
	heroBadge: {
		width: 60,
		height: 60,
		alignItems: 'center',
		justifyContent: 'center',
		marginBottom: 4,
	},
	heroTitle: {
		fontSize: 22,
		fontWeight: '800',
	},
	heroText: {
		fontSize: 15,
		lineHeight: 22,
		opacity: 0.85,
	},
	heroCountPill: {
		flexDirection: 'row',
		alignItems: 'center',
		alignSelf: 'flex-start',
		gap: 5,
		marginTop: 4,
		paddingHorizontal: 10,
		paddingVertical: 4,
		borderRadius: 999,
		backgroundColor: GEONEXIA_BLUE,
	},
	heroCountText: {
		color: '#ffffff',
		fontSize: 12,
		fontWeight: '700',
	},
	cardList: {
		gap: 10,
	},
	card: {
		borderRadius: 16,
		borderWidth: 1.5,
		padding: 14,
		gap: 10,
	},
	cardHeader: {
		flexDirection: 'row',
		gap: 12,
	},
	cardBadge: {
		width: 46,
		height: 46,
		alignItems: 'center',
		justifyContent: 'center',
	},
	cardTextColumn: {
		flex: 1,
		minWidth: 0,
		gap: 3,
	},
	cardTitle: {
		fontSize: 16,
		fontWeight: '700',
	},
	cardText: {
		fontSize: 14,
		lineHeight: 20,
	},
	voteRow: {
		alignSelf: 'flex-end',
	},
	voteButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingHorizontal: 14,
		paddingVertical: 8,
		borderRadius: 999,
		borderWidth: 1,
	},
	votePressed: {
		opacity: 0.75,
	},
	voteText: {
		fontSize: 13,
		fontWeight: '700',
	},
	ctaCard: {
		marginTop: 24,
		borderRadius: 16,
		padding: 18,
		gap: 8,
	},
	ctaHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
	},
	ctaTitle: {
		fontSize: 17,
		fontWeight: '700',
	},
	ctaText: {
		fontSize: 14,
		lineHeight: 20,
	},
	ctaButton: {
		marginTop: 8,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
		paddingVertical: 13,
		borderRadius: 12,
		backgroundColor: GEONEXIA_GREEN,
	},
	ctaButtonText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '700',
	},
});
