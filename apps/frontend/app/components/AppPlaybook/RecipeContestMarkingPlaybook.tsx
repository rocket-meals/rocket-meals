import React from 'react';
import { StyleSheet, View } from 'react-native';
import { DatabaseTypes } from 'repo-depkit-common';

import FoodItem from '@/components/FoodItem/FoodItem';

/**
 * Playbook page of a marking with a wide image on the food card: the crown of the recipe contest of
 * Studentenwerk Hannover (TL1 marking 95). The image is wider than high and is fitted into the square
 * marking spot of the card instead of being cut off. Left without, right with a white background color. Sample foods with sample photos from picsum.photos.
 * Developer page, its sample texts are not translated, like the rest of the playbook.
 */
const RECIPE_CONTEST_ICON_URL = 'https://raw.githubusercontent.com/rocket-meals/rocket-meals/master/docs/images/marking-recipe-contest-icon.png';

const RECIPE_CONTEST_MARKING_TRANSPARENT = {
	id: 'playbook-marking-95',
	alias: 'Rezeptwettbewerb',
	external_identifier: '95',
	short_code: '95',
	image_remote_url: RECIPE_CONTEST_ICON_URL,
	show_on_card: true,
	show_on_label_list: true,
	hide_border: true,
	translations: [{ languages_code: 'de-DE', name: 'Rezeptwettbewerb' }],
} as unknown as DatabaseTypes.Markings;

// The same marking with a white background_color set in Directus: a white tile with rounded corners.
const RECIPE_CONTEST_MARKING_WHITE = {
	...RECIPE_CONTEST_MARKING_TRANSPARENT,
	id: 'playbook-marking-95-white',
	background_color: '#FFFFFF',
} as DatabaseTypes.Markings;

const createSampleOffer = (id: string, name: string, seed: string, marking: DatabaseTypes.Markings) =>
	({
		id,
		price_student: 3.2,
		price_employee: 4.9,
		price_guest: 6.4,
		markings: [{ id: `${id}-95`, markings_id: marking.id }],
		translations: [{ languages_code: 'de-DE', name }],
		food: {
			id: `${id}-food`,
			alias: name,
			image_remote_url: `https://picsum.photos/seed/${seed}/400`,
			translations: [{ languages_code: 'de-DE', name }],
		},
	}) as unknown as DatabaseTypes.Foodoffers;

const SAMPLE_OFFERS = [
	createSampleOffer('playbook-offer-1', 'Wirsing-Hackfleisch-Pfanne, Karotten, Salzkartoffeln', 'rocket-meals-wirsing', RECIPE_CONTEST_MARKING_TRANSPARENT),
	createSampleOffer('playbook-offer-2', 'Hausgemachte Pasta, pflanzliche Carbonara', 'rocket-meals-pasta', RECIPE_CONTEST_MARKING_WHITE),
];

const SAMPLE_MARKINGS = [RECIPE_CONTEST_MARKING_TRANSPARENT, RECIPE_CONTEST_MARKING_WHITE];

const SAMPLE_CANTEEN = { id: 'playbook-canteen', alias: 'Hauptmensa' } as unknown as DatabaseTypes.Canteens;

const RecipeContestMarkingPlaybook = () => (
	<View style={styles.container} nativeID="recipe-contest-marking-playbook">
		{SAMPLE_OFFERS.map(offer => (
			<FoodItem
				key={offer.id}
				item={offer}
				canteen={SAMPLE_CANTEEN}
				markings={SAMPLE_MARKINGS}
				handleMenuSheet={() => undefined}
				handleImageSheet={() => undefined}
			/>
		))}
	</View>
);

const styles = StyleSheet.create({
	container: {
		width: '100%',
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 10,
		padding: 10,
	},
});

export default RecipeContestMarkingPlaybook;
