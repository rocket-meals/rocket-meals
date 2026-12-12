import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import {
	SettingsList,
	SettingsListGroupTitle,
	useTheme,
} from 'repo-depkit-common-ui';
import { useRouter, useFocusEffect } from 'expo-router';
import { SavedRoute, loadRoutes, deleteAllRoutes } from '../../helpers/RouteStorage';
import { loadActivities } from '../../helpers/ActivityStorage';
import SettingsListRoute from '../../components/SettingsListRoute';
import useGeonexiaAlert from '../../hooks/useGeonexiaAlert';
import EmptyState from '../../components/EmptyState';
import { useTranslation } from '../../hooks/useTranslation';
import { GeonexiaTranslationKeys } from '../../locales/keys';

export default function RoutesScreen() {
	const { theme } = useTheme();
	const { translate } = useTranslation();
	const { showAlert } = useGeonexiaAlert();
	const router = useRouter();
	const [routes, setRoutes] = useState<SavedRoute[]>([]);
	const [activityCountByRouteId, setActivityCountByRouteId] = useState<Record<string, number>>({});

	const refreshRoutes = useCallback(async () => {
		try {
			const [loaded, activities] = await Promise.all([loadRoutes(), loadActivities()]);
			setRoutes(loaded);
			const counts: Record<string, number> = {};
			for (const activity of activities) {
				if (activity.routeId) {
					counts[activity.routeId] = (counts[activity.routeId] ?? 0) + 1;
				}
			}
			setActivityCountByRouteId(counts);
		} catch (err) {
			console.error('[RoutesScreen] Failed to load routes or activities:', err);
			setRoutes([]);
			setActivityCountByRouteId({});
		}
	}, []);

	// Reload routes from disk every time this screen comes into focus so that
	// activityIds (updated when activities are assigned in the activity screen)
	// are always up to date.
	useFocusEffect(
		useCallback(() => {
			refreshRoutes();
		}, [refreshRoutes]),
	);

	const handleDeleteAll = useCallback(() => {
		showAlert('Delete All Routes', 'Are you sure you want to delete all saved routes? This cannot be undone.', [
			{ text: 'Cancel', style: 'cancel' },
			{
				text: 'Delete All',
				style: 'destructive',
				onPress: () => {
					void deleteAllRoutes();
					refreshRoutes();
				},
			},
		]);
	}, [refreshRoutes]);

	const handleSelectRoute = useCallback(
		(route: SavedRoute) => {
			router.navigate(`/routes/${route.id}`);
		},
		[router],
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
			</View>
		);
	}

	return (
		<ScrollView style={[styles.container, { backgroundColor: theme.screen.background }]} contentContainerStyle={styles.listContent}>
			<SettingsListGroupTitle title="Gespeicherte Routen" />
			{routes.map((route, idx) => {
				let groupPosition: 'single' | 'top' | 'bottom' | 'middle';
				if (routes.length === 1) groupPosition = 'single';
				else if (idx === 0) groupPosition = 'top';
				else if (idx === routes.length - 1) groupPosition = 'bottom';
				else groupPosition = 'middle';
				return (
					<SettingsListRoute
						key={route.id}
						route={route}
						activityCount={activityCountByRouteId[route.id]}
						groupPosition={groupPosition}
						showSeparator={idx < routes.length - 1}
						onPress={() => handleSelectRoute(route)}
					/>
				);
			})}
			<SettingsListGroupTitle title="Aktionen" />
			<SettingsList
				leftIcon={<MaterialIcons name="delete-sweep" size={20} color="#ffffff" />}
				iconBackgroundColor="#e53935"
				title="Alle Routen löschen"
				groupPosition="single"
				onPress={handleDeleteAll}
			/>
		</ScrollView>
	);
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	listContent: {
		paddingVertical: 16,
		paddingHorizontal: 16,
	},
	emptyContainer: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
	},
});
