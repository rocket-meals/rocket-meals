import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';
import { DatabaseTypes } from 'repo-depkit-common';
import { format } from 'date-fns';
import ModalTextInput from '@/components/ModalTextInput';
import SettingsListBoolean from '@/components/SettingsListBoolean/SettingsListBoolean';
import FoodItem from '@/components/FoodItem/FoodItem';
import { useMyScrollViewModalScroll } from '@/components/MyScrollViewModal/MyScrollViewModal';
import { useTheme } from '@/hooks/useTheme';
import { useLanguage } from '@/hooks/useLanguage';
import { useAppSelector } from '@/redux/hooks';
import { TranslationKeys } from '@/locales/keys';
import { useMyContrastColor } from '@/helper/ColorHelper';
import { useSmartReadableDateMethod } from '@/helper/DateHelper';
import CardDimensionHelper from '@/helper/CardDimensionHelper';
import { FoodSearchHelper, FoodSearchDateGroup } from '@/helper/FoodSearchHelper';
import { FoodSearchMatchMode, searchFoodOffers, searchFoods } from '@/redux/actions/FoodOffers/FoodOffers';

export enum FoodSearchTab {
	FOODS = 'foods',
	OFFERS = 'offers',
}

interface FoodSearchState {
	searchText: string;
	tab: FoodSearchTab;
	matchMode: FoodSearchMatchMode;
	includeOtherCanteens: boolean;
}

/**
 * State shared by the sticky search header and the results below it. The modal renders the two
 * as separate elements, so they cannot share React state. One store per opened search.
 */
export class FoodSearchStore {
	private state: FoodSearchState = { searchText: '', tab: FoodSearchTab.OFFERS, matchMode: 'starts_with', includeOtherCanteens: false };
	private readonly listeners = new Set<() => void>();

	readonly subscribe = (listener: () => void) => {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	};

	readonly getState = () => this.state;

	update(changes: Partial<FoodSearchState>) {
		this.state = { ...this.state, ...changes };
		this.listeners.forEach(listener => listener());
	}
}

const useFoodSearchState = (store: FoodSearchStore) => useSyncExternalStore(store.subscribe, store.getState, store.getState);

const SEARCH_DEBOUNCE_MS = 350;
const OFFERS_PAGE_SIZE = 30;
const FOODS_LIMIT = 40;

interface FoodSearchHeaderProps {
	store: FoodSearchStore;
}

/** Search field, the tabs Speisen / Angebote and, for offers, the switch for other canteens. */
export const FoodSearchHeader: React.FC<FoodSearchHeaderProps> = ({ store }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const { searchText, tab, matchMode, includeOtherCanteens } = useFoodSearchState(store);
	const primaryColor = useAppSelector(state => state.settings.primaryColor);
	const appSettings = useAppSelector(state => state.settings.appSettings);
	const mode = useAppSelector(state => state.settings.selectedTheme);
	const accentColor = appSettings?.foods_area_color || primaryColor;
	const accentTextColor = useMyContrastColor(accentColor, theme as any, mode === 'dark');

	const chips: { key: string; label: string; icon?: React.ComponentProps<typeof MaterialCommunityIcons>['name']; isActive: boolean; onPress: () => void }[] = [
		{ key: FoodSearchTab.FOODS, label: translate(TranslationKeys.food_search_tab_foods), isActive: tab === FoodSearchTab.FOODS, onPress: () => store.update({ tab: FoodSearchTab.FOODS }) },
		{ key: FoodSearchTab.OFFERS, label: translate(TranslationKeys.food_search_tab_offers), isActive: tab === FoodSearchTab.OFFERS, onPress: () => store.update({ tab: FoodSearchTab.OFFERS }) },
		{ key: 'starts_with', label: translate(TranslationKeys.food_search_starts_with), icon: 'format-letter-starts-with', isActive: matchMode === 'starts_with', onPress: () => store.update({ matchMode: 'starts_with' }) },
		{ key: 'contains', label: translate(TranslationKeys.food_search_contains), icon: 'format-letter-matches', isActive: matchMode === 'contains', onPress: () => store.update({ matchMode: 'contains' }) },
	];

	const renderChip = (chip: (typeof chips)[number]) => {
		const color = chip.isActive ? accentTextColor : theme.screen.text;
		return (
			<TouchableOpacity
				key={chip.key}
				style={[styles.tab, { backgroundColor: chip.isActive ? accentColor : theme.screen.iconBg }]}
				onPress={chip.onPress}
				accessibilityRole="tab"
				accessibilityState={{ selected: chip.isActive }}
			>
				{chip.icon ? <MaterialCommunityIcons name={chip.icon} size={20} color={color} /> : null}
				<Text style={[styles.tabText, { color }]}>{chip.label}</Text>
			</TouchableOpacity>
		);
	};

	return (
		<View style={styles.header}>
			<View style={[styles.searchRow, { backgroundColor: theme.screen.iconBg }]}>
				<MaterialIcons name="search" size={22} color={theme.screen.icon} />
				<ModalTextInput
					style={[styles.searchInput, { color: theme.screen.text }]}
					value={searchText}
					onChangeText={(text: string) => store.update({ searchText: text })}
					placeholder={translate(TranslationKeys.food_search_placeholder)}
					placeholderTextColor={theme.screen.placeholder}
					accessibilityLabel={translate(TranslationKeys.food_search_title)}
					autoFocus
					autoCorrect={false}
					returnKeyType="search"
				/>
				{searchText.length > 0 && (
					<TouchableOpacity
						onPress={() => store.update({ searchText: '' })}
						accessibilityRole="button"
						accessibilityLabel={translate(TranslationKeys.clear)}
						hitSlop={8}
					>
						<MaterialIcons name="cancel" size={20} color={theme.screen.icon} />
					</TouchableOpacity>
				)}
			</View>
			{/* Tabs and match mode in one row that scrolls sideways on narrow screens */}
			<ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.tabRow}>
				<View style={styles.chipGroup} accessibilityRole="tablist">
					{chips.slice(0, 2).map(renderChip)}
				</View>
				<View style={[styles.chipDivider, { backgroundColor: theme.screen.text }]} />
				<View style={styles.chipGroup} accessibilityRole="tablist">
					{chips.slice(2).map(renderChip)}
				</View>
			</ScrollView>
			{tab === FoodSearchTab.OFFERS && (
				<SettingsListBoolean
					iconBgColor={accentColor}
					leftIcon={<MaterialIcons name="store" size={24} color={theme.screen.icon} />}
					label={translate(TranslationKeys.food_search_other_canteens)}
					isEnabled={includeOtherCanteens}
					valueActive={translate(TranslationKeys.active)}
					valueInactive={translate(TranslationKeys.inactive)}
					onToggle={() => store.update({ includeOtherCanteens: !includeOtherCanteens })}
					groupPosition="single"
				/>
			)}
		</View>
	);
};

interface OffersResult {
	past: DatabaseTypes.Foodoffers[];
	upcoming: DatabaseTypes.Foodoffers[];
	hasMorePast: boolean;
	hasMoreUpcoming: boolean;
}

const EMPTY_OFFERS: OffersResult = { past: [], upcoming: [], hasMorePast: false, hasMoreUpcoming: false };

interface FoodSearchResultsProps {
	store: FoodSearchStore;
	/** The canteen of the food offers screen, searched first. */
	canteenId: string | undefined;
}

/**
 * Results of the food search.
 *
 * Offers start at the next date the food is offered: the list is scrolled there once loaded.
 * Scrolling up shows when it was offered before, scrolling down when it comes next.
 * Foods are shown as the same cards without a date.
 */
export const FoodSearchResults: React.FC<FoodSearchResultsProps> = ({ store, canteenId }) => {
	const { theme } = useTheme();
	const { translate, language } = useLanguage();
	const smartReadableDate = useSmartReadableDateMethod();
	const { scrollToContentY } = useMyScrollViewModalScroll();
	const { searchText, tab, matchMode, includeOtherCanteens } = useFoodSearchState(store);
	const canteens = useAppSelector(state => state.canteenReducer.canteens) as DatabaseTypes.Canteens[] | undefined;
	const amountColumnsForcard = useAppSelector(state => state.settings.amountColumnsForcard);

	const [debouncedText, setDebouncedText] = useState('');
	const [offers, setOffers] = useState<OffersResult>(EMPTY_OFFERS);
	const [foods, setFoods] = useState<DatabaseTypes.Foods[]>([]);
	const [loading, setLoading] = useState(false);
	const [loadingMore, setLoadingMore] = useState(false);
	const [width, setWidth] = useState(0);
	const requestCounter = useRef(0);
	const layout = useRef({ rootY: 0, anchorY: 0, scrollPending: false });

	const today = useMemo(() => format(new Date(), 'yyyy-MM-dd'), []);
	const canteenIds = useMemo(() => {
		if (includeOtherCanteens) {
			const allIds = (canteens ?? []).map(canteen => String(canteen.id));
			return allIds.length > 0 ? allIds : [canteenId].filter((id): id is string => !!id);
		}
		return [canteenId].filter((id): id is string => !!id);
	}, [includeOtherCanteens, canteens, canteenId]);
	const canteensById = useMemo(() => new Map((canteens ?? []).map(canteen => [String(canteen.id), canteen])), [canteens]);
	const selectedCanteen = canteenId ? canteensById.get(canteenId) : undefined;

	useEffect(() => {
		const timeout = setTimeout(() => setDebouncedText(FoodSearchHelper.normalizeSearchText(searchText)), SEARCH_DEBOUNCE_MS);
		return () => clearTimeout(timeout);
	}, [searchText]);

	const isSearchable = FoodSearchHelper.isSearchable(debouncedText);

	useEffect(() => {
		requestCounter.current += 1;
		const requestId = requestCounter.current;
		if (!isSearchable) {
			setOffers(EMPTY_OFFERS);
			setFoods([]);
			setLoading(false);
			return;
		}
		setLoading(true);
		const load = async () => {
			try {
				if (tab === FoodSearchTab.FOODS) {
					const foundFoods = await searchFoods(debouncedText, FOODS_LIMIT, matchMode);
					if (requestId === requestCounter.current) setFoods(foundFoods);
					return;
				}
				if (canteenIds.length === 0) {
					if (requestId === requestCounter.current) setOffers(EMPTY_OFFERS);
					return;
				}
				const base = { searchText: debouncedText, canteenIds, today, limit: OFFERS_PAGE_SIZE, languageCode: language, matchMode };
				const [past, upcoming] = await Promise.all([
					searchFoodOffers({ ...base, direction: 'past' }),
					searchFoodOffers({ ...base, direction: 'upcoming' }),
				]);
				if (requestId !== requestCounter.current) return;
				layout.current.scrollPending = true;
				setOffers({
					past,
					upcoming,
					hasMorePast: past.length >= OFFERS_PAGE_SIZE,
					hasMoreUpcoming: upcoming.length >= OFFERS_PAGE_SIZE,
				});
			} catch (e) {
				console.error('Food search failed', e);
				if (requestId === requestCounter.current) {
					setOffers(EMPTY_OFFERS);
					setFoods([]);
				}
			} finally {
				if (requestId === requestCounter.current) setLoading(false);
			}
		};
		void load();
	}, [debouncedText, isSearchable, tab, matchMode, canteenIds, today, language]);

	const loadMore = useCallback(
		async (direction: 'past' | 'upcoming') => {
			if (loadingMore) return;
			setLoadingMore(true);
			const requestId = requestCounter.current;
			try {
				const loaded = direction === 'past' ? offers.past : offers.upcoming;
				const more = await searchFoodOffers({
					searchText: debouncedText,
					canteenIds,
					today,
					limit: OFFERS_PAGE_SIZE,
					offset: loaded.length,
					languageCode: language,
					direction,
					matchMode,
				});
				if (requestId !== requestCounter.current) return;
				const hasMore = more.length >= OFFERS_PAGE_SIZE;
				setOffers(prev =>
					direction === 'past'
						? { ...prev, past: [...prev.past, ...more], hasMorePast: hasMore }
						: { ...prev, upcoming: [...prev.upcoming, ...more], hasMoreUpcoming: hasMore }
				);
			} catch (e) {
				console.error('Loading more food search results failed', e);
			} finally {
				setLoadingMore(false);
			}
		},
		[loadingMore, offers.past, offers.upcoming, debouncedText, canteenIds, today, language, matchMode]
	);

	const numColumns = CardDimensionHelper.getGridNumColumns(width, amountColumnsForcard);
	const itemGap = 5;
	const cardWidth = width > 0 ? CardDimensionHelper.getGridCardWidth(width, numColumns, itemGap) : undefined;

	const parseDate = useCallback((date: string) => {
		const [year, month, day] = date.split('-').map(Number);
		return new Date(year ?? 1970, (month ?? 1) - 1, day ?? 1);
	}, []);

	const scrollToUpcomingIfPending = useCallback(() => {
		if (!layout.current.scrollPending) return;
		layout.current.scrollPending = false;
		scrollToContentY(layout.current.rootY + layout.current.anchorY);
	}, [scrollToContentY]);

	const renderCard = (offer: DatabaseTypes.Foodoffers, key: string, options: { hidePrice?: boolean; showCanteen?: boolean }) => {
		const offerCanteenId = typeof offer.canteen === 'object' && offer.canteen ? String(offer.canteen.id) : String(offer.canteen ?? '');
		const offerCanteen = canteensById.get(offerCanteenId) ?? selectedCanteen;
		return (
			<View key={key} style={{ width: cardWidth ?? '100%', margin: itemGap, alignItems: 'center' }}>
				<FoodItem
					item={offer}
					canteen={offerCanteen as DatabaseTypes.Canteens}
					handleMenuSheet={() => undefined}
					handleImageSheet={() => undefined}
					cardWidth={cardWidth}
					showNotifyAction
					hidePrice={options.hidePrice}
				/>
				{options.showCanteen && offerCanteen?.alias ? (
					<Text style={[styles.canteenName, { color: theme.screen.text }]} numberOfLines={1}>
						{offerCanteen.alias}
					</Text>
				) : null}
			</View>
		);
	};

	const renderDateGroups = (groups: FoodSearchDateGroup[]) =>
		groups.map(group => (
			<View key={group.date}>
				<Text style={[styles.dateHeader, { color: theme.screen.text }]}>{smartReadableDate(parseDate(group.date))}</Text>
				<View style={styles.grid}>
					{group.offers.map(offer => renderCard(offer, `offer-${offer.id}`, { showCanteen: includeOtherCanteens }))}
				</View>
			</View>
		));

	const renderLoadMoreButton = (label: string, onPress: () => void) => (
		<TouchableOpacity style={[styles.loadMoreButton, { backgroundColor: theme.screen.iconBg }]} onPress={onPress} disabled={loadingMore} accessibilityRole="button">
			{loadingMore ? <ActivityIndicator color={theme.screen.icon} /> : <Text style={{ color: theme.screen.text }}>{label}</Text>}
		</TouchableOpacity>
	);

	const renderHint = (text: string) => <Text style={[styles.hint, { color: theme.screen.text }]}>{text}</Text>;

	const renderOffers = () => {
		if (offers.past.length === 0 && offers.upcoming.length === 0) {
			return renderHint(translate(TranslationKeys.food_search_no_results));
		}
		// Past offers come latest first: shown oldest first, so the latest sits right above the upcoming ones
		const pastGroups = FoodSearchHelper.groupByDate(offers.past).reverse();
		const upcomingGroups = FoodSearchHelper.groupByDate(offers.upcoming);
		return (
			<>
				{offers.hasMorePast && renderLoadMoreButton(translate(TranslationKeys.food_search_load_earlier), () => void loadMore('past'))}
				{pastGroups.length > 0 && (
					<>
						<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>{translate(TranslationKeys.food_search_past)}</Text>
						{renderDateGroups(pastGroups)}
					</>
				)}
				<View
					onLayout={event => {
						layout.current.anchorY = event.nativeEvent.layout.y;
						scrollToUpcomingIfPending();
					}}
				>
					<Text style={[styles.sectionTitle, { color: theme.screen.text }]}>{translate(TranslationKeys.food_search_upcoming)}</Text>
					{upcomingGroups.length === 0 && renderHint(translate(TranslationKeys.food_search_no_upcoming))}
				</View>
				{renderDateGroups(upcomingGroups)}
				{offers.hasMoreUpcoming && renderLoadMoreButton(translate(TranslationKeys.food_search_load_later), () => void loadMore('upcoming'))}
			</>
		);
	};

	const renderFoods = () => {
		if (foods.length === 0) {
			return renderHint(translate(TranslationKeys.food_search_no_results));
		}
		return <View style={styles.grid}>{foods.map(food => renderCard(FoodSearchHelper.toFoodPreviewOffer(food), `food-${food.id}`, { hidePrice: true }))}</View>;
	};

	const renderContent = () => {
		if (!isSearchable) {
			return renderHint(translate(TranslationKeys.food_search_min_length_hint));
		}
		if (loading) {
			return <ActivityIndicator style={styles.loader} color={theme.screen.icon} />;
		}
		return tab === FoodSearchTab.FOODS ? renderFoods() : renderOffers();
	};

	return (
		<View
			style={styles.results}
			onLayout={event => {
				layout.current.rootY = event.nativeEvent.layout.y;
				const measuredWidth = Math.round(event.nativeEvent.layout.width);
				if (measuredWidth > 0 && measuredWidth !== width) setWidth(measuredWidth);
			}}
		>
			{renderContent()}
		</View>
	);
};

const styles = StyleSheet.create({
	header: {
		gap: 10,
		paddingBottom: 10,
	},
	searchRow: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: 24,
		paddingHorizontal: 14,
		gap: 8,
	},
	searchInput: {
		flex: 1,
		fontSize: 16,
		paddingVertical: 10,
	},
	tabRow: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
	},
	chipGroup: {
		flexDirection: 'row',
		gap: 8,
	},
	chipDivider: {
		width: 1,
		height: 24,
		opacity: 0.2,
	},
	tab: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		borderRadius: 20,
		paddingHorizontal: 16,
		paddingVertical: 8,
	},
	tabText: {
		fontSize: 15,
		fontFamily: 'Poppins_600SemiBold',
	},
	results: {
		minHeight: 200,
	},
	sectionTitle: {
		fontSize: 18,
		fontFamily: 'Poppins_700Bold',
		marginTop: 12,
		marginBottom: 4,
	},
	dateHeader: {
		fontSize: 16,
		fontFamily: 'Poppins_600SemiBold',
		marginTop: 8,
	},
	grid: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'center',
	},
	canteenName: {
		fontSize: 13,
		marginTop: 2,
	},
	hint: {
		marginVertical: 16,
		textAlign: 'center',
	},
	loader: {
		marginVertical: 24,
	},
	loadMoreButton: {
		alignItems: 'center',
		borderRadius: 20,
		paddingVertical: 10,
		marginVertical: 10,
	},
});
