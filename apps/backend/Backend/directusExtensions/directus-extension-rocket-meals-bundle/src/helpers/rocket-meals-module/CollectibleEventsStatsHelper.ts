/**
 * CollectibleEventsStatsHelper.ts – data side of the page "Sammel Events" (`collectible-events-page.vue`):
 * how many took part, how many items they collected, how the items are spread over the participants
 * (box plot and histogram), where the items were found and how long the event still runs.
 *
 * Sources, read with the permissions of the person looking at the page:
 * - `collectible_events` – the events with their time range and the places an item hides (`collectible_at_*`).
 * - `collectible_event_participants` – one row per profile and event: `points` (the number of found
 *   items, saved by the app) and `data` (`{ collectible_at_faq: true, … }`, which items were found).
 *
 * No Vue in here, so the rules are testable in Node.
 */

import { computeBoxplotStats } from 'repo-depkit-common/src/BoxplotHelper';
import { COLLECTABLE_AT_FIELDS, type CollectibleAtType } from 'repo-depkit-common/src/CollectibleEvents';
import { CollectionNames } from 'repo-depkit-common/src/databaseTypes/CollectionNames';
import { isSameBaseLanguage, isSameLanguageCode } from 'repo-depkit-common/src/translations/TranslationLanguage';
import { BackendTranslationKeys } from '../translations/BackendTranslationKeys';
import type { DirectusRestQuery } from '../DirectusRestQuery';
import { RocketMealsModulePages } from './RocketMealsModulePages';

export type CollectibleStatsEventTranslation = {
  languages_code?: string | { code?: string | null } | null;
  title?: string | null;
};

export type CollectibleStatsEvent = {
  id: string;
  alias?: string | null;
  status?: string | null;
  date_start?: string | null;
  date_end?: string | null;
  points_maximum?: number | string | null;
  ask_for_contact_details?: boolean | null;
  repeat_every_year?: boolean | null;
  translations?: CollectibleStatsEventTranslation[] | null;
} & Partial<Record<CollectibleAtType, boolean | null>>;

export type CollectibleStatsParticipant = {
  id?: string | number;
  points?: number | string | null;
  data?: unknown;
  date_created?: string | null;
};

export enum CollectibleEventPhase {
  UPCOMING = 'upcoming',
  RUNNING = 'running',
  ENDED = 'ended',
}

export type CollectibleEventCountdown = {
  phase: CollectibleEventPhase;
  /** Time until the start (upcoming) or the end (running), split up. Zero once ended. */
  days: number;
  hours: number;
  minutes: number;
  /** Share of the event time that has passed, 0 to 1. */
  progress: number;
  /** Day of the event we are in (1 based) and how many days it has. */
  currentDay: number;
  totalDays: number;
};

export type CollectibleBoxPlot = {
  count: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
  mean: number;
  /** Ends of the whiskers: the most extreme values within 1.5 × IQR of the box. */
  lowerWhisker: number;
  upperWhisker: number;
  /** Values outside the whiskers, each value once with how often it occurs. */
  outliers: { value: number; count: number }[];
};

export type CollectibleHistogramBar = { items: number; count: number };

export type CollectibleDayBar = { day: string; date: Date; count: number; total: number };

export type CollectibleSpotStat = { spot: CollectibleAtType; count: number; share: number };

export type CollectibleEventParticipantCount = { eventId: string; count: number };

export class CollectibleEventsStatsHelper {
  public static readonly EVENTS_ENDPOINT = `/items/${CollectionNames.COLLECTIBLE_EVENTS}`;
  public static readonly PARTICIPANTS_ENDPOINT = `/items/${CollectionNames.COLLECTIBLE_EVENT_PARTICIPANTS}`;

  /** The page reloads its numbers once a minute, the countdown ticks every few seconds. */
  public static readonly REFRESH_INTERVAL_MS = 60_000;
  public static readonly CLOCK_INTERVAL_MS = 5_000;

  private static readonly MS_PER_MINUTE = 60_000;
  private static readonly MS_PER_HOUR = 60 * CollectibleEventsStatsHelper.MS_PER_MINUTE;
  private static readonly MS_PER_DAY = 24 * CollectibleEventsStatsHelper.MS_PER_HOUR;

  /** Label of every place an item can hide. The texts are the ones the app shows as hint. */
  public static readonly SPOT_LABEL_KEYS: Record<CollectibleAtType, BackendTranslationKeys> = {
    collectible_at_campus: BackendTranslationKeys.collectible_event_hint_at_campus,
    collectible_at_canteen_selection: BackendTranslationKeys.collectible_event_hint_at_canteen_selection,
    collectible_at_card_balance: BackendTranslationKeys.collectible_event_hint_at_card_balance,
    collectible_at_course_timetable: BackendTranslationKeys.collectible_event_hint_at_course_timetable,
    collectible_at_data_access: BackendTranslationKeys.collectible_event_hint_at_data_access,
    collectible_at_drawer: BackendTranslationKeys.collectible_event_hint_at_drawer,
    collectible_at_faq: BackendTranslationKeys.collectible_event_hint_at_faq,
    collectible_at_foodoffers: BackendTranslationKeys.collectible_event_hint_at_foodoffers,
    collectible_at_foodoffers_details: BackendTranslationKeys.collectible_event_hint_at_foodoffers_details,
    collectible_at_foodoffers_details_markings: BackendTranslationKeys.collectible_event_hint_at_foodoffers_details_markings,
    collectible_at_foodoffers_details_nutritions: BackendTranslationKeys.collectible_event_hint_at_foodoffers_details_nutritions,
    collectible_at_foodoffers_select_date: BackendTranslationKeys.collectible_event_hint_at_foodoffers_select_date,
    collectible_at_foodoffers_sort: BackendTranslationKeys.collectible_event_hint_at_foodoffers_sort,
    collectible_at_housing: BackendTranslationKeys.collectible_event_hint_at_housing,
    collectible_at_license_information: BackendTranslationKeys.collectible_event_hint_at_license_information,
    collectible_at_markings: BackendTranslationKeys.collectible_event_hint_at_markings,
    collectible_at_markings_details: BackendTranslationKeys.collectible_event_hint_at_markings_details,
    collectible_at_news: BackendTranslationKeys.collectible_event_hint_at_news,
    collectible_at_notification: BackendTranslationKeys.collectible_event_hint_at_notification,
    collectible_at_price_group_selection: BackendTranslationKeys.collectible_event_hint_at_price_group_selection,
    collectible_at_settings: BackendTranslationKeys.collectible_event_hint_at_settings,
    collectible_at_settings_amount_column: BackendTranslationKeys.collectible_event_hint_at_settings_amount_column,
    collectible_at_settings_first_day_of_week: BackendTranslationKeys.collectible_event_hint_at_settings_first_day_of_week,
    collectible_at_settings_menuposition: BackendTranslationKeys.collectible_event_hint_at_settings_menuposition,
    collectible_at_settings_theme: BackendTranslationKeys.collectible_event_hint_at_settings_theme,
  };

  // ---------------------------------------------------------------------------------------------
  // Queries
  // ---------------------------------------------------------------------------------------------

  static buildEventsQuery(): DirectusRestQuery {
    const fields = ['id', 'alias', 'status', 'date_start', 'date_end', 'points_maximum', 'ask_for_contact_details', 'repeat_every_year', 'translations.languages_code', 'translations.title', ...COLLECTABLE_AT_FIELDS];
    return { fields: fields.join(','), sort: '-date_start', limit: -1 };
  }

  /** Only what the numbers need: no profile, no mail address, no phone number. */
  static buildParticipantsQuery(eventId: string): DirectusRestQuery {
    return {
      fields: 'id,points,data,date_created',
      filter: JSON.stringify({ collectible_event: { _eq: eventId } }),
      limit: -1,
    };
  }

  /** How many participants left a mail address or phone number, counted by the server. */
  static buildContactDetailsCountQuery(eventId: string): DirectusRestQuery {
    return {
      aggregate: JSON.stringify({ count: ['id'] }),
      filter: JSON.stringify({ _and: [{ collectible_event: { _eq: eventId } }, { _or: [{ email: { _nempty: true } }, { phone_number: { _nempty: true } }] }] }),
    };
  }

  /** Participants of every event in one request, for the list of all events. */
  static buildParticipantsPerEventQuery(): DirectusRestQuery {
    return {
      aggregate: JSON.stringify({ count: ['id'] }),
      groupBy: 'collectible_event',
      limit: -1,
    };
  }

  static readParticipantsPerEvent(data: unknown): Record<string, number> {
    const rows = Array.isArray(data) ? data : [];
    return rows.reduce<Record<string, number>>((acc, row) => {
      const entry = row as { collectible_event?: unknown; count?: unknown };
      const eventId = entry?.collectible_event;
      if (eventId === null || eventId === undefined || eventId === '') {
        return acc;
      }
      const countValue = typeof entry.count === 'object' && entry.count !== null ? (entry.count as Record<string, unknown>).id : entry.count;
      const count = Number(countValue ?? 0);
      acc[String(eventId)] = Number.isFinite(count) ? count : 0;
      return acc;
    }, {});
  }

  static readAggregateCount(data: unknown): number {
    const row = Array.isArray(data) ? (data[0] as Record<string, unknown> | undefined) : undefined;
    const value = (row?.count as Record<string, unknown> | undefined)?.id ?? row?.count;
    const number = Number(value ?? 0);
    return Number.isFinite(number) ? number : 0;
  }

  // ---------------------------------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------------------------------

  /** The places an item hides in this event, in the order of `COLLECTABLE_AT_FIELDS`. */
  static getEnabledSpots(event: CollectibleStatsEvent | undefined): CollectibleAtType[] {
    return event ? COLLECTABLE_AT_FIELDS.filter(field => event[field] === true) : [];
  }

  /** How many items there are: the stored maximum, else the number of enabled places. */
  static getMaxItems(event: CollectibleStatsEvent | undefined): number {
    const stored = Number(event?.points_maximum ?? Number.NaN);
    if (Number.isFinite(stored) && stored > 0) {
      return stored;
    }
    return CollectibleEventsStatsHelper.getEnabledSpots(event).length;
  }

  static getPhase(event: CollectibleStatsEvent, now: Date): CollectibleEventPhase {
    const start = CollectibleEventsStatsHelper.toTime(event.date_start);
    const end = CollectibleEventsStatsHelper.toTime(event.date_end);
    if (start !== undefined && now.getTime() < start) {
      return CollectibleEventPhase.UPCOMING;
    }
    if (end !== undefined && now.getTime() >= end) {
      return CollectibleEventPhase.ENDED;
    }
    return CollectibleEventPhase.RUNNING;
  }

  /**
   * The event the page opens with: a running one (published first), else the next one to start,
   * else the one that ended last.
   */
  static chooseDefaultEvent<T extends CollectibleStatsEvent>(events: readonly T[], now: Date): T | undefined {
    const byPublished = (a: T, b: T) => Number(b.status === 'published') - Number(a.status === 'published');
    const running = events.filter(event => CollectibleEventsStatsHelper.getPhase(event, now) === CollectibleEventPhase.RUNNING).sort(byPublished);
    if (running[0]) {
      return running[0];
    }
    const upcoming = events.filter(event => CollectibleEventsStatsHelper.getPhase(event, now) === CollectibleEventPhase.UPCOMING).sort((a, b) => (CollectibleEventsStatsHelper.toTime(a.date_start) ?? 0) - (CollectibleEventsStatsHelper.toTime(b.date_start) ?? 0));
    if (upcoming[0]) {
      return upcoming[0];
    }
    return [...events].sort((a, b) => (CollectibleEventsStatsHelper.toTime(b.date_end) ?? 0) - (CollectibleEventsStatsHelper.toTime(a.date_end) ?? 0))[0];
  }

  /** Title in the UI language, else in another language, else the alias. Undefined if there is none. */
  static getEventTitle(event: CollectibleStatsEvent, language?: string | null): string | undefined {
    const translations = (event.translations ?? []).filter(translation => Boolean(translation?.title?.trim()));
    const codeOf = (translation: CollectibleStatsEventTranslation) => (typeof translation.languages_code === 'object' ? translation.languages_code?.code : translation.languages_code) ?? '';
    const exact = language ? translations.find(translation => isSameLanguageCode(codeOf(translation), language)) : undefined;
    const base = language ? translations.find(translation => isSameBaseLanguage(codeOf(translation), language)) : undefined;
    const german = translations.find(translation => isSameBaseLanguage(codeOf(translation), 'de'));
    const title = (exact ?? base ?? german ?? translations[0])?.title?.trim();
    return title || event.alias?.trim() || undefined;
  }

  static getCountdown(event: CollectibleStatsEvent, now: Date): CollectibleEventCountdown {
    const phase = CollectibleEventsStatsHelper.getPhase(event, now);
    const start = CollectibleEventsStatsHelper.toTime(event.date_start);
    const end = CollectibleEventsStatsHelper.toTime(event.date_end);
    const target = phase === CollectibleEventPhase.UPCOMING ? start : phase === CollectibleEventPhase.RUNNING ? end : undefined;
    const remaining = target === undefined ? 0 : Math.max(0, target - now.getTime());
    const days = Math.floor(remaining / CollectibleEventsStatsHelper.MS_PER_DAY);
    const hours = Math.floor((remaining % CollectibleEventsStatsHelper.MS_PER_DAY) / CollectibleEventsStatsHelper.MS_PER_HOUR);
    const minutes = Math.floor((remaining % CollectibleEventsStatsHelper.MS_PER_HOUR) / CollectibleEventsStatsHelper.MS_PER_MINUTE);

    const duration = start !== undefined && end !== undefined ? Math.max(0, end - start) : 0;
    const passed = start !== undefined ? Math.min(duration, Math.max(0, now.getTime() - start)) : 0;
    const progress = phase === CollectibleEventPhase.ENDED ? 1 : duration > 0 ? passed / duration : 0;
    const totalDays = Math.max(1, Math.ceil(duration / CollectibleEventsStatsHelper.MS_PER_DAY));
    const currentDay = phase === CollectibleEventPhase.UPCOMING ? 0 : Math.min(totalDays, Math.floor(passed / CollectibleEventsStatsHelper.MS_PER_DAY) + 1);

    return { phase, days, hours, minutes, progress, currentDay, totalDays };
  }

  // ---------------------------------------------------------------------------------------------
  // Participants
  // ---------------------------------------------------------------------------------------------

  /** The keys of `data` that are `true`. `data` may come as JSON string from older app versions. */
  static getFoundSpots(participant: CollectibleStatsParticipant): string[] {
    const parsed = CollectibleEventsStatsHelper.parseData(participant.data);
    return Object.entries(parsed)
      .filter(([, value]) => value === true)
      .map(([key]) => key);
  }

  /** Items of one participant: the saved `points`, else what `data` says was found. */
  static getCollectedCount(participant: CollectibleStatsParticipant): number {
    const points = Number(participant.points ?? Number.NaN);
    if (participant.points !== null && participant.points !== undefined && participant.points !== '' && Number.isFinite(points)) {
      return Math.max(0, points);
    }
    return CollectibleEventsStatsHelper.getFoundSpots(participant).length;
  }

  static getCollectedCounts(participants: readonly CollectibleStatsParticipant[]): number[] {
    return participants.map(participant => CollectibleEventsStatsHelper.getCollectedCount(participant));
  }

  static sum(values: readonly number[]): number {
    return values.reduce((total, value) => total + value, 0);
  }

  static buildBoxPlot(values: readonly number[]): CollectibleBoxPlot | undefined {
    if (values.length === 0) {
      return undefined;
    }
    // Same quartiles as the boxplots of the apps (`computeBoxplotStats`, linear interpolation).
    const { min, q1, median, q3, max } = computeBoxplotStats([...values]);
    const sorted = [...values].sort((a, b) => a - b);
    const iqr = q3 - q1;
    const lowerFence = q1 - 1.5 * iqr;
    const upperFence = q3 + 1.5 * iqr;
    const inside = sorted.filter(value => value >= lowerFence && value <= upperFence);
    const outlierCounts = sorted.filter(value => value < lowerFence || value > upperFence).reduce<Map<number, number>>((acc, value) => acc.set(value, (acc.get(value) ?? 0) + 1), new Map());

    return {
      count: sorted.length,
      min,
      q1,
      median,
      q3,
      max,
      mean: CollectibleEventsStatsHelper.sum(sorted) / sorted.length,
      lowerWhisker: inside[0] ?? q1,
      upperWhisker: inside[inside.length - 1] ?? q3,
      outliers: [...outlierCounts.entries()].map(([value, count]) => ({ value, count })),
    };
  }

  /** How many participants have 0, 1, 2, … `maxItems` items. A higher count than the maximum gets its own bar. */
  static buildHistogram(values: readonly number[], maxItems: number): CollectibleHistogramBar[] {
    const highest = Math.max(maxItems, ...values, 0);
    return Array.from({ length: Math.floor(highest) + 1 }, (_, items) => ({
      items,
      count: values.filter(value => Math.floor(value) === items).length,
    }));
  }

  static countCompleted(values: readonly number[], maxItems: number): number {
    return maxItems > 0 ? values.filter(value => value >= maxItems).length : 0;
  }

  /**
   * New participants per local calendar day, from the first day of the event (or of the first
   * participant, if earlier) to today or the last day, with the running total.
   */
  static buildParticipantsPerDay(participants: readonly CollectibleStatsParticipant[], event: CollectibleStatsEvent, now: Date): CollectibleDayBar[] {
    const created = participants.map(participant => CollectibleEventsStatsHelper.toTime(participant.date_created)).filter((time): time is number => time !== undefined);
    const start = CollectibleEventsStatsHelper.toTime(event.date_start);
    const end = CollectibleEventsStatsHelper.toTime(event.date_end);
    const firstTime = Math.min(...[start, ...created].filter((time): time is number => time !== undefined));
    if (!Number.isFinite(firstTime)) {
      return [];
    }
    const lastTime = Math.max(Math.min(end ?? now.getTime(), now.getTime()), ...created);
    const firstDay = CollectibleEventsStatsHelper.startOfLocalDay(new Date(firstTime));
    const lastDay = CollectibleEventsStatsHelper.startOfLocalDay(new Date(Math.max(firstTime, lastTime)));

    const countsByDay = created.reduce<Map<string, number>>((acc, time) => {
      const key = CollectibleEventsStatsHelper.getLocalDayKey(new Date(time));
      return acc.set(key, (acc.get(key) ?? 0) + 1);
    }, new Map());

    const days: Date[] = [];
    for (const day = new Date(firstDay); day.getTime() <= lastDay.getTime(); day.setDate(day.getDate() + 1)) {
      days.push(new Date(day));
    }

    const state = { total: 0 };
    return days.map(date => {
      const day = CollectibleEventsStatsHelper.getLocalDayKey(date);
      const count = countsByDay.get(day) ?? 0;
      state.total += count;
      return { day, date, count, total: state.total };
    });
  }

  /**
   * For every place of the event: how many participants found the item there. Sorted from the most
   * found to the least found – the end of the list are the hardest hiding places.
   */
  static buildSpotStats(participants: readonly CollectibleStatsParticipant[], spots: readonly CollectibleAtType[]): CollectibleSpotStat[] {
    const found = participants.map(participant => new Set(CollectibleEventsStatsHelper.getFoundSpots(participant)));
    const total = participants.length;
    return spots
      .map(spot => {
        const count = found.filter(set => set.has(spot)).length;
        return { spot, count, share: total > 0 ? count / total : 0 };
      })
      .sort((a, b) => b.count - a.count || COLLECTABLE_AT_FIELDS.indexOf(a.spot) - COLLECTABLE_AT_FIELDS.indexOf(b.spot));
  }

  /** Values for an axis from 0 to `max`, at most about `maxTicks` of them, in whole steps. */
  static getAxisTicks(max: number, maxTicks = 6): number[] {
    const top = Math.max(1, Math.ceil(max));
    const step = Math.max(1, Math.ceil(top / maxTicks));
    const ticks = Array.from({ length: Math.floor(top / step) + 1 }, (_, index) => index * step);
    return ticks[ticks.length - 1] === top ? ticks : [...ticks, top];
  }

  static formatNumber(value: number, language?: string | null, maximumFractionDigits = 1): string {
    return new Intl.NumberFormat(language ?? undefined, { maximumFractionDigits }).format(value);
  }

  static formatPercent(share: number, language?: string | null): string {
    return new Intl.NumberFormat(language ?? undefined, { style: 'percent', maximumFractionDigits: 0 }).format(share);
  }

  /** The event in the content module, for editing. */
  static getContentRoute(eventId: string): string {
    return `/content/${CollectionNames.COLLECTIBLE_EVENTS}/${encodeURIComponent(eventId)}`;
  }

  static getPageRoute(eventId?: string): string {
    return eventId ? RocketMealsModulePages.getRoute(RocketMealsModulePages.COLLECTIBLE_EVENTS, eventId) : RocketMealsModulePages.getRoute(RocketMealsModulePages.COLLECTIBLE_EVENTS);
  }

  // ---------------------------------------------------------------------------------------------
  // Small helpers
  // ---------------------------------------------------------------------------------------------

  static toTime(value: string | null | undefined): number | undefined {
    if (!value) {
      return undefined;
    }
    const time = new Date(value).getTime();
    return Number.isNaN(time) ? undefined : time;
  }

  static startOfLocalDay(date: Date): Date {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  static getLocalDayKey(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${month}-${day}`;
  }

  private static parseData(data: unknown): Record<string, unknown> {
    if (typeof data === 'string') {
      try {
        const parsed: unknown = JSON.parse(data);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
      } catch {
        return {};
      }
    }
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  }
}
