import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { useTheme } from 'repo-depkit-common-ui';

import ModalTextInput from '../ModalTextInput';
import RouteCard from '../RouteCard';
import RouteMapSnapshotRenderer from '../RouteMapSnapshotRenderer';
import { GEONEXIA_GREEN } from '../StartupLoader';
import type { SavedRoute } from '../../helpers/RouteStorage';
import type { SavedActivity } from '../../helpers/ActivityStorage';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

type RouteSelectionSheetProps = {
	routes: SavedRoute[];
	activities: SavedActivity[];
	selectedRouteId: string | null;
	/** null selects "Automatic": the route is recognised while running. */
	onSelect: (route: SavedRoute | null) => void;
};

type RouteUsage = { counts: Record<string, number>; lastStarted: Record<string, number> };

function computeRouteUsage(activities: SavedActivity[]): RouteUsage {
	return activities.reduce<RouteUsage>(
		(usage, activity) => {
			if (activity.routeId) {
				usage.counts[activity.routeId] = (usage.counts[activity.routeId] ?? 0) + 1;
				usage.lastStarted[activity.routeId] = Math.max(usage.lastStarted[activity.routeId] ?? 0, activity.startedAt);
			}
			return usage;
		},
		{ counts: {}, lastStarted: {} }
	);
}

/**
 * Content of the route picker on the record screen: a search field, the
 * "Automatic" option and the saved routes as cards (same cards as the routes
 * screen), most recently run route first.
 */
export default function RouteSelectionSheet({ routes, activities, selectedRouteId, onSelect }: Readonly<RouteSelectionSheetProps>) {
	const { theme, isDark } = useTheme();
	const { translate } = useTranslation();
	const [query, setQuery] = useState('');

	const usage = useMemo(() => computeRouteUsage(activities), [activities]);
	const sortedRoutes = useMemo(() => [...routes].sort((a, b) => (usage.lastStarted[b.id] ?? b.createdAt) - (usage.lastStarted[a.id] ?? a.createdAt)), [routes, usage]);
	const normalizedQuery = query.trim().toLocaleLowerCase();
	const visibleRoutes = normalizedQuery ? sortedRoutes.filter(route => route.name.toLocaleLowerCase().includes(normalizedQuery)) : sortedRoutes;
	const isAutomatic = selectedRouteId === null;
	const automaticLabel = translate(GeonexiaTranslationKeys.route_selection_automatic);

	return (
		<View style={styles.container}>
			<View style={[styles.searchBox, { backgroundColor: theme.screen.text + '12' }]}>
				<MaterialIcons name="search" size={20} color={theme.screen.icon} />
				<ModalTextInput testID="route-selection-search" value={query} onChangeText={setQuery} placeholder={translate(GeonexiaTranslationKeys.route_selection_search_placeholder)} placeholderTextColor={theme.screen.icon} accessibilityLabel={translate(GeonexiaTranslationKeys.search)} autoCorrect={false} returnKeyType="search" style={[styles.searchInput, { color: theme.screen.text }]} />
				{query.length > 0 ? (
					<Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel={translate(GeonexiaTranslationKeys.cancel)}>
						<MaterialIcons name="close" size={18} color={theme.screen.icon} />
					</Pressable>
				) : null}
			</View>

			<Pressable testID="route-selection-automatic" onPress={() => onSelect(null)} accessibilityRole="button" accessibilityLabel={automaticLabel} accessibilityState={{ selected: isAutomatic }} style={({ pressed }) => [styles.automaticCard, { backgroundColor: isDark ? '#242424' : '#ffffff', borderColor: isAutomatic ? GEONEXIA_GREEN : theme.screen.text + '1A' }, isAutomatic ? styles.automaticCardSelected : null, { opacity: pressed ? 0.8 : 1 }]}>
				<View style={[styles.automaticIcon, { backgroundColor: GEONEXIA_GREEN + '22' }]}>
					<MaterialCommunityIcons name="auto-fix" size={22} color={GEONEXIA_GREEN} />
				</View>
				<View style={styles.automaticTexts}>
					<Text style={[styles.automaticTitle, { color: theme.screen.text }]}>{automaticLabel}</Text>
					<Text style={[styles.automaticDescription, { color: theme.screen.icon }]}>{translate(GeonexiaTranslationKeys.route_selection_automatic_description)}</Text>
				</View>
				<MaterialIcons name={isAutomatic ? 'check-circle' : 'radio-button-unchecked'} size={22} color={isAutomatic ? GEONEXIA_GREEN : theme.screen.icon} />
			</Pressable>

			{visibleRoutes.length === 0 ? (
				<Text style={[styles.noResults, { color: theme.screen.icon }]}>{translate(GeonexiaTranslationKeys.route_selection_no_results)}</Text>
			) : (
				<View style={styles.cards}>
					{/* Renders the map pictures of the cards. The sheet is narrower than the routes
					    screen, so its pictures differ in size and need their own render. It sits
					    behind the first card's opaque picture and is never visible. */}
					<RouteMapSnapshotRenderer />
					{visibleRoutes.map((route, idx) => (
						<RouteCard key={route.id} route={route} index={idx} activityCount={usage.counts[route.id]} lastActivityAt={usage.lastStarted[route.id]} selectedColor={route.id === selectedRouteId ? GEONEXIA_GREEN : undefined} onPress={() => onSelect(route)} />
					))}
				</View>
			)}
		</View>
	);
}

const styles = StyleSheet.create({
	container: {
		gap: 14,
		paddingBottom: 24,
	},
	searchBox: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 8,
		borderRadius: 12,
		paddingHorizontal: 12,
		minHeight: 44,
	},
	searchInput: {
		flex: 1,
		fontSize: 16,
		paddingVertical: 10,
	},
	automaticCard: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		padding: 14,
		borderRadius: 18,
		borderWidth: StyleSheet.hairlineWidth,
	},
	automaticCardSelected: {
		borderWidth: 2,
	},
	automaticIcon: {
		width: 40,
		height: 40,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	automaticTexts: {
		flex: 1,
		gap: 2,
	},
	automaticTitle: {
		fontSize: 16,
		fontWeight: '700',
	},
	automaticDescription: {
		fontSize: 13,
	},
	cards: {
		gap: 14,
	},
	noResults: {
		textAlign: 'center',
		fontSize: 14,
		paddingVertical: 16,
	},
});
