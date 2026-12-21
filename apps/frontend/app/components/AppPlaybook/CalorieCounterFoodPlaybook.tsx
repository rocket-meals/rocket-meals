import React from 'react';
import { StyleSheet, View } from 'react-native';
import Details from '@/components/Details';

/**
 * Playbook page of the nutrients of a food with the share of the daily intake, and the rows of the calorie
 * counter below. The real component with sample data, "add as eaten" really adds the food. Developer
 * page, its sample texts are not translated, like the rest of the playbook.
 */
const SAMPLE_NUTRIENTS = [
	{ id: 'calories_kcal', name: 'Energie', suffix: 'kcal', icon: 'MaterialCommunityIcons:fire', value: 701 },
	{ id: 'fat_g', name: 'Fett', suffix: 'g', icon: 'MaterialCommunityIcons:water', value: 8.6 },
	{ id: 'saturated_fat_g', name: 'Gesättigte Fettsäuren', suffix: 'g', icon: 'MaterialCommunityIcons:water-circle', value: 0.8 },
	{ id: 'carbohydrate_g', name: 'Kohlenhydrate', suffix: 'g', icon: 'FontAwesome6:wheat-awn', value: 121.8 },
	{ id: 'sugar_g', name: 'Zucker', suffix: 'g', icon: 'MaterialCommunityIcons:cupcake', value: 18.7 },
	{ id: 'protein_g', name: 'Protein', suffix: 'g', icon: 'MaterialCommunityIcons:fish', value: 25.3 },
	{ id: 'salt_g', name: 'Salz', suffix: 'g', icon: 'MaterialCommunityIcons:grain', value: 3.7 },
];

const GROUPED_ATTRIBUTES = [
	{
		id: 'playbook-nutrients',
		translations: [{ languages_code: 'de-DE', name: 'Durchschnittliche Nährwerte pro Portion' }],
		attributes: SAMPLE_NUTRIENTS.map(({ id, name, suffix, icon, value }) => ({
			id,
			number_value: value,
			food_attribute: { external_identifier: id, status: 'published', suffix, icon_expo: icon, translations: [{ languages_code: 'de-DE', name }] },
		})),
	},
];

const FOOD = { id: 'playbook-food', name: 'Mediterrane Tortellini, Tomatensauce' };

const CalorieCounterFoodPlaybook = () => (
	<View style={styles.container} nativeID="calorie-counter-food-playbook">
		<Details groupedAttributes={GROUPED_ATTRIBUTES} loading={false} food={FOOD} />
	</View>
);

const styles = StyleSheet.create({
	container: { width: '100%' },
});

export default CalorieCounterFoodPlaybook;
