import React, { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { SettingsListGroupTitle, useTheme } from 'repo-depkit-common-ui';
import { useRouter, useFocusEffect } from 'expo-router';
import { SavedRoute, loadRoutes, deleteAllRoutes } from '../../helpers/RouteStorage';
import { loadActivities } from '../../helpers/ActivityStorage';
import RouteCard from '../../components/RouteCard';
import RouteMapSnapshotRenderer from '../../components/RouteMapSnapshotRenderer';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import EmptyState from '../../components/EmptyState';
import { useTranslation } from '../../hooks/useTranslation';
import { useSyncRevision } from '../../helpers/SyncRevision';
import { GeonexiaTranslationKeys } from '../../locales/keys';

export default function RoutesScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const syncRevision = useSyncRevision();
	const { showAlert } = useGeonexiaAlert();
	const router = useRouter();
	const [routes, setRoutes] = useState<SavedRoute[]>([]);
	const [activityCountByRouteId, setActivityCountByRouteId] = useState<Record<string, number>>({});
	const [lastActivityByRouteId, setLastActivityByRouteId] = useState<Record<string, number>>({});

	const refreshRoutes = useCallback(async () => {
		try {
			const [loaded, activities] = await Promise.all([loadRoutes(), loadActivities()]);
			setRoutes(loaded);
			const counts: Record<string, number> = {};
			const lastStarted: Record<string, number> = {};
			for (const activity of activities) {
				if (activity.routeId) {
					counts[activity.routeId] = (counts[activity.routeId] ?? 0) + 1;
					lastStarted[activity.routeId] = Math.max(lastStarted[activity.routeId] ?? 0, activity.startedAt);
				}
			}
			setActivityCountByRouteId(counts);
			setLastActivityByRouteId(lastStarted);
		} catch (err) {
			console.error('[RoutesScreen] Failed to load routes or activities:', err);
			setRoutes([]);
			setActivityCountByRouteId({});
			setLastActivityByRouteId({});
		}
	}, []);

	// Reload routes from disk every time this screen comes into focus so that
	// activityIds (updated when activities are assigned in the activity screen)
	// are always up to date.
	useFocusEffect(
		useCallback(() => {
			refreshRoutes();
		}, [refreshRoutes, syncRevision]),
	);

	const handleDeleteAll = useCallback(() => {
		showAlert(translate(GeonexiaTranslationKeys.cards_delete_all_routes), translate(GeonexiaTranslationKeys.cards_delete_all_routes_message), [
			{ text: translate(GeonexiaTranslationKeys.cancel), style: 'cancel' },
			{
				text: translate(GeonexiaTranslationKeys.delete),
				style: 'destructive',
				onPress: () => {
					void deleteAllRoutes();
					refreshRoutes();
				},
			},
		]);
	}, [refreshRoutes, showAlert, translate]);

	const handlePlanRoute = useCallback(() => {
		router.navigate('/routes/plan');
	}, [router]);

	const planButton = <PlanRouteButton label={translate(GeonexiaTranslationKeys.route_plan_new)} onPress={handlePlanRoute} />;

	const handleSelectRoute = useCallback(
		(route: SavedRoute) => {
			router.navigate(`/routes/${route.id}`);
		},
		[router],
	);

	// Most recently used routes first, untouched routes by creation date.
	const sortedRoutes = [...routes].sort(
		(a, b) => (lastActivityByRouteId[b.id] ?? b.createdAt) - (lastActivityByRouteId[a.id] ?? a.createdAt),
	);

	if (routes.length === 0) {
		return (
			<View style={[styles.emptyContainer, { backgroundColor: theme.screen.background }]}>
				<EmptyState
					renderIcon={(color) => <MaterialIcons name="route" size={40} color={color} />}
					color="#4caf50"
					title={translate(GeonexiaTranslationKeys.empty_routes_title)}
					description={translate(GeonexiaTranslationKeys.empty_routes_description)}
				/>
				<View style={styles.emptyPlanButton}>{planButton}</View>
			</View>
		);
	}

	return (
		<View style={styles.screen}>
			<RouteMapSnapshotRenderer />
			<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.listContent}>
				{planButton}
				<SettingsListGroupTitle title={translate(GeonexiaTranslationKeys.cards_saved_routes)} />
				<View style={styles.cards}>
					{sortedRoutes.map((route, idx) => (
						<RouteCard
							key={route.id}
							route={route}
							index={idx}
							activityCount={activityCountByRouteId[route.id]}
							lastActivityAt={lastActivityByRouteId[route.id]}
							onPress={() => handleSelectRoute(route)}
						/>
					))}
				</View>
				<Pressable
					onPress={handleDeleteAll}
					accessibilityRole="button"
					style={({ pressed }) => [styles.deleteAllButton, { opacity: pressed ? 0.6 : 1 }]}
				>
					<MaterialIcons name="delete-outline" size={18} color={theme.screen.errorText} />
					<Text style={[styles.deleteAllText, { color: theme.screen.errorText }]}>{translate(GeonexiaTranslationKeys.cards_delete_all_routes)}</Text>
				</Pressable>
			</ScrollView>
		</View>
	);
}

function PlanRouteButton({ label, onPress }: Readonly<{ label: string; onPress: () => void }>) {
	return (
		<Pressable
			testID="routes-plan-new"
			onPress={onPress}
			accessibilityRole="button"
			accessibilityLabel={label}
			style={({ pressed }) => [styles.planButton, { opacity: pressed ? 0.8 : 1 }]}
		>
			<MaterialIcons name="add-road" size={20} color="#ffffff" />
			<Text style={styles.planButtonText}>{label}</Text>
		</Pressable>
	);
}

const styles = StyleSheet.create({
	planButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		gap: 8,
		marginTop: 8,
		paddingVertical: 12,
		paddingHorizontal: 20,
		borderRadius: 14,
		backgroundColor: '#4caf50',
	},
	planButtonText: {
		color: '#ffffff',
		fontSize: 15,
		fontWeight: '700',
	},
	emptyPlanButton: {
		marginTop: 20,
		alignSelf: 'center',
	},
	screen: {
		flex: 1,
	},
	container: {
		flex: 1,
	},
	listContent: {
		paddingTop: 8,
		paddingBottom: 32,
		paddingHorizontal: 16,
	},
	cards: {
		gap: 14,
	},
	deleteAllButton: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'center',
		alignSelf: 'center',
		gap: 6,
		marginTop: 24,
		paddingVertical: 10,
		paddingHorizontal: 16,
		borderRadius: 999,
	},
	deleteAllText: {
		fontSize: 15,
		fontWeight: '600',
	},
	emptyContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
