/**
 * registry.ts – the games of the collection.
 *
 * Every game lives in its own folder under `games/` and has its routes under `app/<id>/`.
 * The sidebar shows the collection while no game is open. Inside a game it shows "Back to
 * collection" on top and below the menu of that game, as declared here. A new game only
 * needs an entry here plus its routes (see README).
 */
import type { Ionicons } from '@expo/vector-icons';
import { GamesTranslationKeys } from '../locales/keys';

export type IoniconName = keyof typeof Ionicons.glyphMap;

export type GameMenuEntry = {
	/** expo-router route name, e.g. `lineup/index`. */
	route: string;
	labelKey: GamesTranslationKeys;
	icon: IoniconName;
	/** The screen draws edge to edge with its own buttons: no header and no swipe to open the sidebar. */
	fullscreen?: boolean;
};

export type GameDefinition = {
	/** Folder name of the game under `app/` and `games/`, English only. */
	id: string;
	titleKey: GamesTranslationKeys;
	descriptionKey: GamesTranslationKeys;
	icon: IoniconName;
	color: string;
	/** First entry is where the game starts. */
	menu: GameMenuEntry[];
};

export const COLLECTION_ROUTE = 'index';

export const GAMES: readonly GameDefinition[] = [
	{
		id: 'lineup',
		titleKey: GamesTranslationKeys.lineup_title,
		descriptionKey: GamesTranslationKeys.lineup_description,
		icon: 'finger-print',
		color: '#f2c94c',
		menu: [
			{ route: 'lineup/index', labelKey: GamesTranslationKeys.lineup_menu_case, icon: 'search-outline' },
			{ route: 'lineup/rules', labelKey: GamesTranslationKeys.lineup_menu_rules, icon: 'book-outline' },
			{ route: 'lineup/stats', labelKey: GamesTranslationKeys.lineup_menu_stats, icon: 'stats-chart-outline' },
		],
	},
	{
		id: 'lake',
		titleKey: GamesTranslationKeys.lake_title,
		descriptionKey: GamesTranslationKeys.lake_description,
		icon: 'boat',
		color: '#4fb3d9',
		menu: [{ route: 'lake/index', labelKey: GamesTranslationKeys.lake_menu_play, icon: 'boat-outline', fullscreen: true }],
	},
];

/** The game a route belongs to, or undefined for the collection itself. */
export function findGameForRoute(routeName: string): GameDefinition | undefined {
	return GAMES.find((game) => routeName.startsWith(`${game.id}/`));
}

export function getGameStartRoute(game: GameDefinition): string {
	return game.menu[0]?.route ?? COLLECTION_ROUTE;
}

const INDEX_SUFFIX = '/index';

/**
 * expo-router href of a route name, e.g. `lineup/index` becomes `/lineup`. `router.navigate`
 * needs an absolute href: a bare route name is resolved relative to the current URL and ends
 * on the "Unmatched Route" screen in the native app.
 */
export function getRouteHref(routeName: string): string {
	if (routeName === COLLECTION_ROUTE) {
		return '/';
	}
	const path = routeName.endsWith(INDEX_SUFFIX) ? routeName.slice(0, -INDEX_SUFFIX.length) : routeName;
	return `/${path}`;
}
