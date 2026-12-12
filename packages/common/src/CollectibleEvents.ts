import * as DatabaseTypes from './databaseTypes/types';

type CollectibleAtKey = Extract<
    keyof DatabaseTypes.CollectibleEvents,
    `collectible_at_${string}`
>;

export const CollectibleAt = {
  collectible_at_campus: 'collectible_at_campus',
  collectible_at_canteen_selection: 'collectible_at_canteen_selection',
  collectible_at_card_balance: 'collectible_at_card_balance',
  collectible_at_course_timetable: 'collectible_at_course_timetable',
  collectible_at_data_access: 'collectible_at_data_access',
  collectible_at_drawer: 'collectible_at_drawer',
  collectible_at_faq: 'collectible_at_faq',
  collectible_at_foodoffers: 'collectible_at_foodoffers',
  collectible_at_foodoffers_details: 'collectible_at_foodoffers_details',
  collectible_at_foodoffers_details_markings: 'collectible_at_foodoffers_details_markings',
  collectible_at_foodoffers_details_nutritions: 'collectible_at_foodoffers_details_nutritions',
  collectible_at_foodoffers_select_date: 'collectible_at_foodoffers_select_date',
  collectible_at_foodoffers_sort: 'collectible_at_foodoffers_sort',
  collectible_at_housing: 'collectible_at_housing',
  collectible_at_license_information: 'collectible_at_license_information',
  collectible_at_markings: 'collectible_at_markings',
  collectible_at_markings_details: 'collectible_at_markings_details',
  collectible_at_news: 'collectible_at_news',
  collectible_at_notification: 'collectible_at_notification',
  collectible_at_price_group_selection: 'collectible_at_price_group_selection',
  collectible_at_settings: 'collectible_at_settings',
  collectible_at_settings_amount_column: 'collectible_at_settings_amount_column',
  collectible_at_settings_first_day_of_week: 'collectible_at_settings_first_day_of_week',
  collectible_at_settings_menuposition: 'collectible_at_settings_menuposition',
  collectible_at_settings_theme: 'collectible_at_settings_theme',
} as const satisfies Record<CollectibleAtKey, CollectibleAtKey>;

export type CollectibleAtType = (typeof CollectibleAt)[keyof typeof CollectibleAt];

export const COLLECTABLE_AT_FIELDS: CollectibleAtType[] = Object.values(CollectibleAt);

/**
 * Public numbers of one collectible event, answered by the backend endpoint
 * `GET /collectible-event-stats/<eventId>`: how many take part and how many items they found in
 * total. Nothing about single participants. The app shows them on the event screen and on the
 * event monitor, the numbers count up with `CountUpBuffer`.
 */
export type CollectibleEventPublicStats = {
  event: string;
  participants: number;
  collected_items: number;
};

export class CollectibleEventStatsHelper {
  public static readonly ENDPOINT_ID = 'collectible-event-stats';

  /** The app and the monitor ask again this often. */
  public static readonly POLL_INTERVAL_MS = 10_000;

  static getPath(eventId: string): string {
    return `/${CollectibleEventStatsHelper.ENDPOINT_ID}/${encodeURIComponent(eventId)}`;
  }

  /** Items of one participant as the app saves them in `points` (a string in the database). */
  static parsePoints(points: unknown): number {
    const value = typeof points === 'number' ? points : Number.parseFloat(String(points ?? ''));
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  }

  static sumPoints(pointsList: readonly unknown[]): number {
    return pointsList.reduce<number>((total, points) => total + CollectibleEventStatsHelper.parsePoints(points), 0);
  }

  /** Reads the answer of the endpoint, `undefined` when it is not one. */
  static parseResponse(body: unknown): CollectibleEventPublicStats | undefined {
    const data = (body && typeof body === 'object' && 'data' in body ? (body as { data: unknown }).data : body) as Partial<CollectibleEventPublicStats> | null | undefined;
    if (!data || typeof data !== 'object') {
      return undefined;
    }
    const participants = Number(data.participants);
    const collectedItems = Number(data.collected_items);
    if (!Number.isFinite(participants) || !Number.isFinite(collectedItems)) {
      return undefined;
    }
    return { event: String(data.event ?? ''), participants, collected_items: collectedItems };
  }
}
