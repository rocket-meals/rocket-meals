import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Dimensions, FlatList, RefreshControl, Text, View } from 'react-native';
import LoadingIndicator from '@/components/LoadingIndicator/LoadingIndicator';
import { addDays, format } from 'date-fns';
import { useTheme } from '@/hooks/useTheme';
import { fetchFoodOffersByCanteen, fetchNextFoodOffersDateByCanteen, fetchPreviousFoodOffersDateByCanteen } from '@/redux/actions/FoodOffers/FoodOffers';
import { CollectibleAt, CollectionNames, DatabaseTypes, interpolateTranslation, NewsFoodoffersPositions, sortBySortField } from 'repo-depkit-common';
import FoodItem from '@/components/FoodItem/FoodItem';
import CanteenFeedbackLabels from '@/components/CanteenFeedbackLabels/CanteenFeedbackLabels';
import { useLanguage } from '@/hooks/useLanguage';
import { TranslationKeys } from '@/locales/keys';
import useFoodOffersSorter from '@/hooks/useFoodOffersSorter';
import styles from './styles';
import { useMyScrollViewModal } from '@/components/GlobalModal/useMyScrollViewModal';
import { useFocusEffect } from 'expo-router';

import { SHEET_COMPONENTS } from '@/app/(app)/foodoffers';
import useMyScrollviewDirectusImageEditModal from '@/hooks/useMyScrollviewDirectusImageEditModal';
import { useAppSelector } from '@/redux/hooks';
import { useDispatch } from 'react-redux';
import { CanteenFeedbackLabelHelper } from '@/redux/actions/CanteenFeedbacksLabel/CanteenFeedbacksLabel';
import { SET_CANTEEN_FEEDBACK_LABELS } from '@/redux/Types/types';
import { useMyContrastColor } from '@/helper/ColorHelper';
import { useShortSmartReadableDateMethod, useSmartReadableDateMethod } from '@/helper/DateHelper';
import { useDayHeaderSize } from '@/hooks/useDayHeaderSize';
import MyMarkdownProjectColored from '@/components/MyMarkdownProjectColored';
import { getAppElementTranslation } from '@/helper/resourceHelper';
import CollectibleSpot from '@/components/CollectibleItem/CollectibleSpot';
import FoodOfferInfoItem from '@/components/FoodOfferInfoItem/FoodOfferInfoItem';
import FeatureWishesTile from '@/components/FeatureWishesTile';
import FoodFeedbackResponsesHint from '@/components/FoodFeedbackResponsesHint';
import NewsFoodoffersHint from '@/components/NewsFoodoffersHint';
import CardDimensionHelper from '@/helper/CardDimensionHelper';
import { CanteenVisitsDateRow } from '@/components/CanteenVisitsDateRow';
import BusinessHoursDayChip from '@/components/BusinessHoursDayChip';
import FoodOffersLoadingBar from '@/components/FoodOffersLoadingBar';
import FoodOffersPullHeader from '@/components/FoodOffersPullHeader';
import useHiddenListHeader from '@/hooks/useHiddenListHeader';
import { cacheFoodOffers, getCachedFoodOffers, computeFoodOffersHash, foodOffersMemoryCache, FoodOffersDay } from '@/helper/FoodOffersCacheHelper';
import { FoodOffersEntryLoaders, getDateAfterEntry, hasSameDays, isSkippedRun, loadFoodOffersEntries, loadFoodOffersEntry } from '@/helper/FoodOffersGapHelper';
import { subscribeFoodOffersInvalidation } from '@/helper/foodOffersInvalidation';

interface FoodOffersScrollListProps {
	canteenId: string;
	startDate: string;
}

type DayData = FoodOffersDay;

interface DayItem {
	foodoffer: DatabaseTypes.Foodoffers | null;
	foodofferInfoItem: DatabaseTypes.FoodoffersInfoItems | null;
}

/** Entries (days or skipped runs of days without offers) the list starts with. */
const INITIAL_ENTRY_COUNT = 3;

// Lives in FoodOffersCacheHelper, so logout can clear it (clearFoodOffersCache)
const daysCache = foodOffersMemoryCache;
const canteenFeedbackLabelHelper = new CanteenFeedbackLabelHelper();

interface RefreshFoodOffersInBackgroundOptions {
	startDate: string;
	/** The cached days on screen; the server is asked for the same span again. */
	shownDays: DayData[];
	loaders: FoodOffersEntryLoaders;
	dayHashesRef: React.MutableRefObject<Record<string, string>>;
	serverLoadingTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
	setDays: React.Dispatch<React.SetStateAction<DayData[]>>;
	updateCache: (newDays: DayData[]) => void;
	setServerLoading: React.Dispatch<React.SetStateAction<boolean>>;
	setIsOffline: React.Dispatch<React.SetStateAction<boolean>>;
}

/**
 * Re-fetches the shown days from the server while cached data is already
 * shown, updating state only if the server data actually changed (via hash
 * comparison), and manages the "offline hint" timer/flag around the request.
 */
async function refreshFoodOffersInBackground({
	startDate,
	shownDays,
	loaders,
	dayHashesRef,
	serverLoadingTimerRef,
	setDays,
	updateCache,
	setServerLoading,
	setIsOffline,
}: RefreshFoodOffersInBackgroundOptions): Promise<void> {
	setServerLoading(true);
	setIsOffline(false);
	// Start a 5-second timer; if server fetch hasn't finished, show offline hint
	serverLoadingTimerRef.current = setTimeout(() => {
		setIsOffline(true);
	}, 5000);
	try {
		const lastShownDate = shownDays[shownDays.length - 1]?.date ?? startDate;
		const serverDays = await loadFoodOffersEntries(startDate, INITIAL_ENTRY_COUNT, lastShownDate, loaders);
		const serverHashes = serverDays.map(day => computeFoodOffersHash(day.offers));
		const anyOffersChanged = serverDays.some((day, index) => serverHashes[index] !== (dayHashesRef.current[day.date] || ''));
		serverDays.forEach((day, index) => {
			dayHashesRef.current[day.date] = serverHashes[index];
		});

		if (anyOffersChanged || !hasSameDays(serverDays, shownDays)) {
			setDays(serverDays);
			updateCache(serverDays);
		}
		// Server responded successfully – clear offline hint
		setIsOffline(false);
	} catch (e) {
		// Network error / offline – keep showing cached data
		console.error('Error fetching food offers from server, keeping cached data', e);
		setIsOffline(true);
	} finally {
		if (serverLoadingTimerRef.current) {
			clearTimeout(serverLoadingTimerRef.current);
			serverLoadingTimerRef.current = null;
		}
		setServerLoading(false);
	}
}

/**
 * Loads the first days fully from the server (no cache available yet),
 * showing the main loading spinner for the duration of the request.
 */
async function loadFoodOffersFullyFresh(
	startDate: string,
	loaders: FoodOffersEntryLoaders,
	setDays: React.Dispatch<React.SetStateAction<DayData[]>>,
	updateCache: (newDays: DayData[]) => void,
	setLoading: React.Dispatch<React.SetStateAction<boolean>>,
	setIsOffline: React.Dispatch<React.SetStateAction<boolean>>,
): Promise<void> {
	setLoading(true);
	try {
		const loaded = await loadFoodOffersEntries(startDate, INITIAL_ENTRY_COUNT, startDate, loaders);
		setDays(loaded);
		updateCache(loaded);
	} catch (e) {
		// Network error / offline with no cache – show empty state
		console.error('Error fetching food offers (no cache available)', e);
		setIsOffline(true);
	} finally {
		setLoading(false);
	}
}

const FoodOffersScrollList: React.FC<FoodOffersScrollListProps> = ({ canteenId, startDate }) => {
	const { theme } = useTheme();
	const { translate } = useLanguage();
	const dispatch = useDispatch();
	const { canteenFeedbackLabels, canteens } = useAppSelector((state) => state.canteenReducer);
	const { language, amountColumnsForcard, appSettings, primaryColor, selectedTheme: mode } = useAppSelector((state) => state.settings);
	const { foodOffersInfoItems } = useAppSelector((state) => state.food);
	const { user } = useAppSelector((state) => state.authReducer);
	const { appElements } = useAppSelector((state) => state.appElements);
	
	const selectedCanteen = canteens?.find(c => c.id === canteenId) as DatabaseTypes.Canteens | undefined;
	const flatListRef = useRef<FlatList<DayData>>(null);
	const [days, setDays] = useState<DayData[]>([]);
	const [loading, setLoading] = useState(false);
	const [refreshing, setRefreshing] = useState(false);
	const { hideHeader, resetHeader, onHeaderLayout, contentMinHeight, isContentFilledUp, listProps } = useHiddenListHeader(flatListRef, loading);
	const [serverLoading, setServerLoading] = useState(false);
	const [isOffline, setIsOffline] = useState(false);
	const serverLoadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const dayHashesRef = useRef<Record<string, string>>({});
	const [listWidth, setListWidth] = useState<number | null>(null);
	const [screenWidth, setScreenWidth] = useState(Dimensions.get('window').width);
	const { show: showScrollViewModal, close: closeScrollViewModal } = useMyScrollViewModal();
	const { openDirectusImageEditModal } = useMyScrollviewDirectusImageEditModal();
	const foods_area_color = appSettings?.foods_area_color || primaryColor;
	const contrastColor = useMyContrastColor(theme.screen.background, theme, mode === 'dark');
	const fullSmartReadableDate = useSmartReadableDateMethod();
	const shortSmartReadableDate = useShortSmartReadableDateMethod();
	const { compact: compactDayHeader } = useDayHeaderSize();
	// Narrow phones: short weekday, so the day box and the visits box fit in one line (design C)
	const smartReadableDate = compactDayHeader ? shortSmartReadableDate : fullSmartReadableDate;
	const languageCode = language;

	useEffect(() => {
		const fetchLabels = async () => {
			try {
				const labels = (await canteenFeedbackLabelHelper.fetchCanteenFeedbackLabels()) as DatabaseTypes.CanteensFeedbacksLabels[];
				dispatch({ type: SET_CANTEEN_FEEDBACK_LABELS, payload: labels });
			} catch (e) {
				console.error('Error fetching canteen feedback labels', e);
			}
		};
		void fetchLabels();
	}, [dispatch]);

	// Cleanup server loading timer on unmount
	useEffect(() => {
		return () => {
			if (serverLoadingTimerRef.current) {
				clearTimeout(serverLoadingTimerRef.current);
			}
		};
	}, []);

	const cacheKey = useMemo(
		() => `${canteenId}_${startDate}`,
		[canteenId, startDate]
	);

	const updateCache = useCallback(
		(newDays: DayData[]) => {
			daysCache[cacheKey] = newDays;
		},
		[cacheKey]
	);

	const appElementsMap = useMemo(() => {
		if (!appElements) return new Map();
		const map = new Map(appElements.map((el: any) => [el.id, el]));
		return map;
	}, [appElements]);

	const [beforeElement, setBeforeElement] = useState<any>(null);
	const [afterElement, setAfterElement] = useState<any>(null);

	useEffect(() => {
		if (!appElementsMap || !appSettings) return;
		const getElement = (id: string) => {
			const element = appElementsMap.get(id);
			if (!element?.translations) return null;
			const { content, popup_button_text, popup_content } = getAppElementTranslation(element.translations, languageCode);
			return { content, popup_button_text, popup_content };
		};
		const before = getElement(String(appSettings.foodoffers_list_before_element));
		const after = getElement(String(appSettings.foodoffers_list_after_element));

		setBeforeElement((prev: any) => {
			if (JSON.stringify(prev) === JSON.stringify(before)) return prev;
			return before;
		});
		setAfterElement((prev: any) => {
			if (JSON.stringify(prev) === JSON.stringify(after)) return prev;
			return after;
		});
	}, [appElementsMap, appSettings, languageCode]);

	const parseDateOnly = useCallback((date: string) => {
		const [year, month, day] = date.split('-').map(Number);
		if (!year || !month || !day) {
			return new Date(date);
		}
		return new Date(year, month - 1, day);
	}, []);

	const buildDayItems = useCallback((offers: DatabaseTypes.Foodoffers[], date: string) => {
		const hasOffers = offers.length > 0;
		const dayOfWeek = parseDateOnly(date).getDay();
		// Index matches getDay() return values: 0=Sunday, 1=Monday, ..., 6=Saturday
		const weekdayFields: string[] = [
			'show_on_sundays',
			'show_on_mondays',
			'show_on_tuesdays',
			'show_on_wednesdays',
			'show_on_thursdays',
			'show_on_fridays',
			'show_on_saturdays',
		];
		const infoItemsFiltered = (foodOffersInfoItems || []).filter(info => {
			if (info.canteen && selectedCanteen && info.canteen !== selectedCanteen.id) {
				return false;
			}
			// Weekday filter: null/undefined and true are both treated as "show on this day" (default true).
			// Only an explicit false value excludes the item on this day.
			const weekdayField = weekdayFields[dayOfWeek];
			const fieldValue = (info as DatabaseTypes.FoodoffersInfoItems & Record<string, boolean | null | undefined>)[weekdayField];
			if (fieldValue != null && !fieldValue) {
				return false;
			}
			if (info.show_only_when_no_foodoffers_found) {
				return !hasOffers;
			}
			return hasOffers;
		});

		const startInfos = sortBySortField(infoItemsFiltered.filter(i => i.placement === 'start'));
		const endInfos = sortBySortField(infoItemsFiltered.filter(i => i.placement === 'end'));

		const startItems = startInfos.map(i => ({ foodoffer: null, foodofferInfoItem: i }));
		const main = offers.map(o => ({ foodoffer: o, foodofferInfoItem: null }));
		const endItems = endInfos.map(i => ({ foodoffer: null, foodofferInfoItem: i }));

		return [...startItems, ...main, ...endItems] as DayItem[];
	}, [foodOffersInfoItems, selectedCanteen, parseDateOnly]);

	const getInfoItemContent = useCallback(
		(item: DatabaseTypes.FoodoffersInfoItems) => {
			if (!item || !appElementsMap) return null;
			const elementId = typeof item.name === 'string' ? item.name : item.name?.id;
			const element = appElementsMap.get(elementId);
			if (!element) {
				if (item.alias) {
					return { content: item.alias, popup_button_text: null, popup_content: null };
				}
				return null;
			}
			const { content, popup_button_text, popup_content } = getAppElementTranslation(element.translations, languageCode);
			return { content, popup_button_text, popup_content };
		},
		[appElementsMap, languageCode]
	);

	const openSheet = useCallback(
			(sheet: keyof typeof SHEET_COMPONENTS, props = {}) => {
				const SheetComp = SHEET_COMPONENTS[sheet];
				if (SheetComp) {
					showScrollViewModal({
						children: <SheetComp closeSheet={closeScrollViewModal} {...props} />,
					});
				}
			},
			[showScrollViewModal, closeScrollViewModal]
	);

	useEffect(() => {
		if (!listWidth && screenWidth) {
			setListWidth(screenWidth);
		}
	}, [listWidth, screenWidth]);

	const numColumns = useMemo(() => {
		return CardDimensionHelper.getGridNumColumns(listWidth || 0, amountColumnsForcard);
	}, [amountColumnsForcard, listWidth]);

	// Half of the gap of other card grids: the food cards sit closer together (10 instead of 20 on phones)
	const itemGap = useMemo(() => {
		return Math.max(4, Math.round(CardDimensionHelper.getItemGap(screenWidth) / 2));
	}, [screenWidth]);

	const cardWidth = useMemo(() => {
		if (!listWidth || !numColumns) return undefined;
		return CardDimensionHelper.getGridCardWidth(listWidth, numColumns, itemGap);
	}, [itemGap, listWidth, numColumns]);

	const sortOffers = useFoodOffersSorter();

	// Sorting is applied at render time (see `displayDays` below) instead of mutating
	// `days`/`daysCache` here. Re-sorting used to run as an effect that raced with the
	// focus-triggered `init()` (below), which reads `daysCache` synchronously and could
	// overwrite the freshly sorted state with the stale, previously-cached order.
	// Keeping `days`/`daysCache` sort-agnostic avoids that race entirely and makes the
	// on-screen order update immediately whenever the sort option changes.
	const displayDays = useMemo(
		() => days.map(d => ({ ...d, offers: sortOffers(d.offers) })),
		[days, sortOffers]
	);

	const loadDay = useCallback(
		async (date: string): Promise<DayData> => {
			const res = await fetchFoodOffersByCanteen(canteenId, date, language);
			const offers = res?.data || [];
			// Persist to AsyncStorage cache
			await cacheFoodOffers(canteenId, date, offers);
			return { date, offers } as DayData;
		},
		[canteenId, language]
	);

	const loaders = useMemo<FoodOffersEntryLoaders>(
		() => ({
			loadDay,
			findNextOffersDate: afterDate => fetchNextFoodOffersDateByCanteen(canteenId, afterDate),
			findPreviousOffersDate: beforeDate => fetchPreviousFoodOffersDateByCanteen(canteenId, beforeDate),
		}),
		[canteenId, loadDay]
	);

	const loadCachedDay = useCallback(
		async (date: string): Promise<DayData | null> => {
			const cached = await getCachedFoodOffers(canteenId, date);
			if (!cached || cached.offers.length === 0) return null;
			dayHashesRef.current[date] = cached.hash;
			return { date, offers: cached.offers };
		},
		[canteenId]
	);

	const init = useCallback(
		async (forceReload = false) => {
			const memoryCachedDays = daysCache[cacheKey];
			if (!forceReload && memoryCachedDays) {
				setDays(memoryCachedDays);
				setLoading(false);
				// Show the in-memory days right away, but ask the server too: the food import
				// replaces changed offers by new ones with new ids, and an app kept alive in the
				// background for days would otherwise keep showing - and opening - the old ids.
				await refreshFoodOffersInBackground({
					startDate,
					shownDays: memoryCachedDays,
					loaders,
					dayHashesRef,
					serverLoadingTimerRef,
					setDays,
					updateCache,
					setServerLoading,
					setIsOffline,
				});
				return;
			}

			const baseDate = parseDateOnly(startDate);
			const datesToLoad = [0, 1, 2].map(offset =>
				format(addDays(baseDate, offset), 'yyyy-MM-dd')
			);

			// Step 1: Try loading from persistent cache first
			const cachedDays: (DayData | null)[] = await Promise.all(
				datesToLoad.map(d => loadCachedDay(d))
			);
			const hasCachedData = cachedDays.some(d => d !== null);

			if (hasCachedData) {
				// Show cached data immediately (fill missing days with empty)
				const initialDays = datesToLoad.map((d, i) =>
					cachedDays[i] || { date: d, offers: [] }
				);
				setDays(initialDays);
				updateCache(initialDays);
				setLoading(false);

				// Step 2: Fetch from server in background and update if data changed
				await refreshFoodOffersInBackground({
					startDate,
					shownDays: initialDays,
					loaders,
					dayHashesRef,
					serverLoadingTimerRef,
					setDays,
					updateCache,
					setServerLoading,
					setIsOffline,
				});
			} else {
				// No cached data, do a full load with loading spinner
				await loadFoodOffersFullyFresh(startDate, loaders, setDays, updateCache, setLoading, setIsOffline);
			}
		},
		[startDate, loaders, loadCachedDay, cacheKey, updateCache]
	);

	const openManagementSheet = useCallback(
		(food: DatabaseTypes.Foods) => {
			if (!food?.id) return;
			openDirectusImageEditModal({
				itemId: food.id,
				field: 'image',
				collection: CollectionNames.FOODS,
				onUpdated: init,
			});
		},
		[init, openDirectusImageEditModal]
	);

	// Re-run init whenever this screen gains focus (e.g. navigating back from wiki).
	// This ensures that the correct canteen's data is always displayed after navigation.
	useFocusEffect(
		useCallback(() => {
			init();
		}, [init])
	);

	// The details view reports an offer that no longer exists (the food import replaced
	// it by a new one): the shown days are outdated, so reload them from the server.
	const initRef = useRef(init);
	useEffect(() => {
		initRef.current = init;
	}, [init]);
	useEffect(() => subscribeFoodOffersInvalidation(() => {
		initRef.current(true);
	}), []);

	// The app coming back from the background does not focus the screen again - refresh here
	useEffect(() => {
		const subscription = AppState.addEventListener('change', (state) => {
			if (state === 'active') {
				initRef.current();
			}
		});
		return () => subscription.remove();
	}, []);

	// Scroll to top when the selected date changes so that cached dates (e.g. today)
	// behave the same as freshly loaded dates which reset scroll via the loading indicator.
	// The top is the first day: the pull header above it stays hidden until the user scrolls up.
	useEffect(() => {
		hideHeader();
	}, [startDate, hideHeader]);

	// The loading indicator replaces the list, so the header has to be hidden again afterwards
	useEffect(() => {
		if (loading) resetHeader();
	}, [loading, resetHeader]);

	useEffect(() => {
		const handleResize = () => setScreenWidth(Dimensions.get('window').width);
		const subscription = Dimensions.addEventListener('change', handleResize);
		return () => subscription?.remove();
	}, []);

	const loadingNextDateRef = useRef<string | null>(null);
	const loadNext = async () => {
		if (!days.length) return;
		const lastDate = days[days.length - 1].date;
		const nextDate = getDateAfterEntry(days[days.length - 1]);
		// No more offers known: the list ends here instead of adding empty days forever
		if (nextDate === null || loadingNextDateRef.current === nextDate) return;
		loadingNextDateRef.current = nextDate;
		try {
			const nextDay = await loadFoodOffersEntry(nextDate, loaders);
			setDays(prev => {
				// The list changed in the meantime (other start date, reload): the day no longer follows
				if (prev[prev.length - 1]?.date !== lastDate) return prev;
				const updated = [...prev, nextDay];
				updateCache(updated);
				return updated;
			});
		} catch (e) {
			console.error('Error loading next day food offers', e);
		} finally {
			if (loadingNextDateRef.current === nextDate) loadingNextDateRef.current = null;
		}
	};

	// Days without offers are short: keep loading until the list fills the screen by itself
	useEffect(() => {
		if (isContentFilledUp()) void loadNext();
	}, [days, isContentFilledUp]);

	const onEndReached = () => {
		void loadNext();
	};

	const onRefresh = async () => {
		setRefreshing(true);
		await init(true);
		setRefreshing(false);
	};

	const getNoOffersText = (day: DayData): string => {
		if (day.nextOffersDate === undefined) return translate(TranslationKeys.no_foodoffers_found_for_selection);
		if (day.nextOffersDate === null) return translate(TranslationKeys.foodoffers_no_upcoming);
		const date = parseDateOnly(day.nextOffersDate).toLocaleDateString(language, { day: 'numeric', month: 'long' });
		return interpolateTranslation(translate(TranslationKeys.foodoffers_next_offers_on), { date });
	};

	const renderDay = ({ item, index }: { item: DayData; index: number }) => {
		const feedbacks = canteenFeedbackLabels?.map((label, idx) => {
			const total = canteenFeedbackLabels.length;
			let groupPosition: 'single' | 'top' | 'bottom' | 'middle' = 'middle';
			if (total === 1) {
				groupPosition = 'single';
			} else if (idx === 0) {
				groupPosition = 'top';
			} else if (idx === total - 1) {
				groupPosition = 'bottom';
			}
			return <CanteenFeedbackLabels key={`fl-${label.id}`} label={label} date={item.date} groupPosition={groupPosition} isAccountRequired={!user?.id} />;
		});
		const dayItems = buildDayItems(item.offers, item.date);
		// Many days without offers in a row: one short text instead of each day
		const skippedRun = isSkippedRun(item);
		const hasInfoItems = dayItems.some(dayItem => dayItem.foodofferInfoItem);

		return (
			<View style={styles.dayContainer}>
				{!skippedRun && (
					<View style={styles.dateHeaderRow}>
						<View style={styles.dateHeaderLeft}>
							<BusinessHoursDayChip date={item.date} label={smartReadableDate(parseDateOnly(item.date))} showHours={item.offers.length > 0} />
						</View>
						{item.offers.length > 0 && <CanteenVisitsDateRow canteenId={canteenId} date={item.date} />}
					</View>
				)}
				{!skippedRun && beforeElement && (
					<View style={styles.elementContainer}>
						<MyMarkdownProjectColored content={beforeElement?.content || ''} accentColor={foods_area_color} imageWidth={440} imageHeight={293} collapsibleSections />
					</View>
				)}
				<View
					style={[
						styles.foodContainer,
						{
							justifyContent: 'center',
						},
					]}
					onLayout={event => {
						// The measured width counts, also when it is smaller than the
						// window: on the iPhone Duo the upright status bar takes 84 pt
						// away, and cards sized for the full window no longer fit two
						// to a row.
						const width = Math.round(event.nativeEvent.layout.width);
						if (width > 0 && width !== listWidth) {
							setListWidth(width);
						}
					}}
				>
					{dayItems.map((dayItem, index) => {
						if (dayItem.foodoffer) {
							return (
								<View
									key={`offer-${dayItem.foodoffer.id}`}
									style={{
										width: cardWidth || '100%',
										marginHorizontal: itemGap,
										marginVertical: itemGap,
										alignItems: 'center',
									}}
								>
									<FoodItem
										item={dayItem.foodoffer}
										canteen={selectedCanteen as DatabaseTypes.Canteens}
										handleMenuSheet={openSheet}
										handleImageSheet={openManagementSheet}
										cardWidth={cardWidth}
									/>
								</View>
							);
						}
						if (dayItem.foodofferInfoItem) {
							const infoContent = getInfoItemContent(dayItem.foodofferInfoItem);
							if (!infoContent) return null;
							return (
								<View
									key={`info-${dayItem.foodofferInfoItem.id}`}
									style={{
										width: cardWidth || '100%',
										marginHorizontal: itemGap,
										marginVertical: itemGap,
										alignItems: 'center',
									}}
								>
									<FoodOfferInfoItem
										item={dayItem.foodofferInfoItem}
										content={infoContent.content}
										cardWidth={cardWidth}
										screenWidth={screenWidth}
									/>
								</View>
							);
						}
						return null;
					})}
					{item.offers.length === 0 && (skippedRun || !hasInfoItems) && (
						<Text style={[skippedRun && styles.skippedRunText, { color: theme.screen.text }]}>{getNoOffersText(item)}</Text>
					)}
				</View>
				{!skippedRun && afterElement && (
					<View style={styles.elementContainer}>
						<MyMarkdownProjectColored content={afterElement?.content || ''} accentColor={foods_area_color} imageWidth={440} imageHeight={293} collapsibleSections />
					</View>
				)}
				{index === 0 && <NewsFoodoffersHint canteenId={canteenId} position={NewsFoodoffersPositions.bottom} />}
				{!skippedRun && feedbacks && feedbacks.length > 0 && (
					<View style={[styles.feebackContainer, { paddingHorizontal: itemGap }]}>
						<Text style={[styles.feedbackLabelsTitle, { color: theme.screen.text }]}>
							{translate(TranslationKeys.feedback_labels)}
						</Text>
						{feedbacks}
					</View>
				)}
				<CollectibleSpot collectibleKey={CollectibleAt.collectible_at_foodoffers} />
				<View style={[styles.dayDivider, { backgroundColor: contrastColor }]} />
			</View>
		);
	};

	if (loading) {
		return (
			<View style={[styles.loader, { backgroundColor: theme.screen.background }]}>
				<LoadingIndicator />
			</View>
		);
	}

	return (
		<>
			<FoodOffersLoadingBar color={foods_area_color} loading={serverLoading} isOffline={isOffline} textColor={theme.screen.text} />
			<FlatList
				ref={flatListRef}
				data={displayDays}
				keyExtractor={item => item.date}
				renderItem={renderDay}
				ListHeaderComponent={
					<>
						<FoodOffersPullHeader startDate={startDate} onLayout={onHeaderLayout} />
						<NewsFoodoffersHint canteenId={canteenId} position={NewsFoodoffersPositions.top} />
						<FeatureWishesTile />
						<FoodFeedbackResponsesHint />
					</>
				}
				onEndReached={onEndReached}
				onEndReachedThreshold={0.5}
				refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
				scrollEventThrottle={16}
				style={{ flex: 1 }}
				contentContainerStyle={{ backgroundColor: theme.screen.background, minHeight: contentMinHeight }}
				{...listProps}
			/>
		</>
	);
};

export default FoodOffersScrollList;
