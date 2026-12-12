import { describe, expect, it } from '@jest/globals';
import { COLLECTABLE_AT_FIELDS } from 'repo-depkit-common';
import { CollectibleEventPhase, CollectibleEventsStatsHelper, type CollectibleStatsEvent } from '../CollectibleEventsStatsHelper';
import { RocketMealsModulePages } from '../RocketMealsModulePages';
import { ALL_BACKEND_TRANSLATION_KEYS } from '../../translations/BackendTranslationKeys';

const Helper = CollectibleEventsStatsHelper;

function event(overrides: Partial<CollectibleStatsEvent> = {}): CollectibleStatsEvent {
  return { id: 'e1', status: 'published', date_start: '2026-12-01T00:00:00.000Z', date_end: '2026-12-21T00:00:00.000Z', ...overrides };
}

describe('CollectibleEventsStatsHelper', () => {
  it('is a page of the module', () => {
    expect(RocketMealsModulePages.PAGES).toContain(RocketMealsModulePages.COLLECTIBLE_EVENTS);
    expect(Helper.getPageRoute('a')).toBe('/rocket-meals/collectible-events/a');
  });

  it('has a label for every hiding place', () => {
    COLLECTABLE_AT_FIELDS.forEach(field => {
      expect(ALL_BACKEND_TRANSLATION_KEYS).toContain(Helper.SPOT_LABEL_KEYS[field]);
    });
  });

  it('asks only for the numbers, never for contact details', () => {
    expect(Helper.buildParticipantsQuery('e1').fields).toBe('id,points,data,date_created');
    expect(JSON.parse(Helper.buildParticipantsQuery('e1').filter!)).toEqual({ collectible_event: { _eq: 'e1' } });
  });

  describe('phase and countdown', () => {
    it('counts down to the end while running', () => {
      const countdown = Helper.getCountdown(event(), new Date('2026-12-11T00:00:00.000Z'));
      expect(countdown.phase).toBe(CollectibleEventPhase.RUNNING);
      expect(countdown.days).toBe(10);
      expect(countdown.hours).toBe(0);
      expect(countdown.progress).toBeCloseTo(0.5);
      expect(countdown.currentDay).toBe(11);
      expect(countdown.totalDays).toBe(20);
    });

    it('splits the rest into days, hours and minutes', () => {
      const countdown = Helper.getCountdown(event(), new Date('2026-12-18T20:15:00.000Z'));
      expect([countdown.days, countdown.hours, countdown.minutes]).toEqual([2, 3, 45]);
    });

    it('counts down to the start when upcoming and is full once ended', () => {
      const upcoming = Helper.getCountdown(event(), new Date('2026-11-30T12:00:00.000Z'));
      expect(upcoming.phase).toBe(CollectibleEventPhase.UPCOMING);
      expect([upcoming.days, upcoming.hours]).toEqual([0, 12]);
      expect(upcoming.currentDay).toBe(0);
      const ended = Helper.getCountdown(event(), new Date('2027-01-01T00:00:00.000Z'));
      expect(ended.phase).toBe(CollectibleEventPhase.ENDED);
      expect(ended.progress).toBe(1);
      expect(ended.days).toBe(0);
    });

    it('opens with the running event, else the next one, else the last one', () => {
      const old = event({ id: 'old', date_start: '2025-12-01T00:00:00Z', date_end: '2025-12-31T00:00:00Z' });
      const next = event({ id: 'next', date_start: '2027-12-01T00:00:00Z', date_end: '2027-12-31T00:00:00Z' });
      const running = event({ id: 'running', status: 'draft' });
      const runningPublished = event({ id: 'running-published' });
      const now = new Date('2026-12-10T00:00:00Z');
      expect(Helper.chooseDefaultEvent([old, next, running, runningPublished], now)?.id).toBe('running-published');
      expect(Helper.chooseDefaultEvent([old, next], now)?.id).toBe('next');
      expect(Helper.chooseDefaultEvent([old], now)?.id).toBe('old');
      expect(Helper.chooseDefaultEvent([], now)).toBeUndefined();
    });
  });

  describe('participants', () => {
    it('takes the saved points, else counts the found places', () => {
      expect(Helper.getCollectedCount({ points: '7' })).toBe(7);
      expect(Helper.getCollectedCount({ points: null, data: { collectible_at_faq: true, collectible_at_news: false, collectible_at_drawer: true } })).toBe(2);
      expect(Helper.getCollectedCount({ data: '{"collectible_at_faq":true}' })).toBe(1);
      expect(Helper.getCollectedCount({ data: 'not json' })).toBe(0);
    });

    it('builds a box plot with whiskers and outliers', () => {
      const box = Helper.buildBoxPlot([1, 2, 2, 3, 3, 3, 4, 20]);
      expect(box).toBeDefined();
      expect(box!.median).toBe(3);
      expect(box!.q1).toBe(2);
      expect(box!.q3).toBeCloseTo(3.25);
      expect(box!.upperWhisker).toBe(4);
      expect(box!.lowerWhisker).toBe(1);
      expect(box!.outliers).toEqual([{ value: 20, count: 1 }]);
      expect(box!.mean).toBe(4.75);
      expect(Helper.buildBoxPlot([])).toBeUndefined();
    });

    it('counts participants per number of items, up to the maximum', () => {
      expect(Helper.buildHistogram([0, 2, 2, 3], 4)).toEqual([
        { items: 0, count: 1 },
        { items: 1, count: 0 },
        { items: 2, count: 2 },
        { items: 3, count: 1 },
        { items: 4, count: 0 },
      ]);
      expect(Helper.countCompleted([4, 5, 3], 4)).toBe(2);
      expect(Helper.countCompleted([4], 0)).toBe(0);
    });

    it('sorts the hiding places from most to least found', () => {
      const participants = [{ data: { collectible_at_faq: true, collectible_at_news: true } }, { data: { collectible_at_news: true } }];
      expect(Helper.buildSpotStats(participants, ['collectible_at_faq', 'collectible_at_news', 'collectible_at_drawer'])).toEqual([
        { spot: 'collectible_at_news', count: 2, share: 1 },
        { spot: 'collectible_at_faq', count: 1, share: 0.5 },
        { spot: 'collectible_at_drawer', count: 0, share: 0 },
      ]);
    });

    it('lists new participants per day with a running total', () => {
      const days = Helper.buildParticipantsPerDay([{ date_created: '2026-12-02T10:00:00' }, { date_created: '2026-12-02T11:00:00' }, { date_created: '2026-12-04T09:00:00' }], event({ date_start: '2026-12-01T08:00:00', date_end: '2026-12-21T00:00:00' }), new Date('2026-12-04T12:00:00'));
      expect(days.map(day => [day.day, day.count, day.total])).toEqual([
        ['2026-12-01', 0, 0],
        ['2026-12-02', 2, 2],
        ['2026-12-03', 0, 2],
        ['2026-12-04', 1, 3],
      ]);
    });
  });

  it('enables the places of the event and takes the stored maximum', () => {
    const withSpots = event({ collectible_at_faq: true, collectible_at_news: true, collectible_at_drawer: false });
    expect(Helper.getEnabledSpots(withSpots)).toEqual(['collectible_at_faq', 'collectible_at_news']);
    expect(Helper.getMaxItems(withSpots)).toBe(2);
    expect(Helper.getMaxItems({ ...withSpots, points_maximum: '20' })).toBe(20);
  });

  it('picks the title in the UI language, then German, then the alias', () => {
    const translations = [
      { languages_code: 'de-DE', title: 'Schneeflocken' },
      { languages_code: { code: 'en-US' }, title: 'Snowflakes' },
    ];
    expect(Helper.getEventTitle(event({ translations }), 'en')).toBe('Snowflakes');
    expect(Helper.getEventTitle(event({ translations }), 'fr-FR')).toBe('Schneeflocken');
    expect(Helper.getEventTitle(event({ alias: 'Winter' }), 'de')).toBe('Winter');
    expect(Helper.getEventTitle(event(), 'de')).toBeUndefined();
  });

  it('reads the participants per event', () => {
    expect(
      Helper.readParticipantsPerEvent([
        { collectible_event: 'a', count: { id: '3' } },
        { collectible_event: 'b', count: 5 },
        { collectible_event: null, count: 1 },
      ])
    ).toEqual({ a: 3, b: 5 });
    expect(Helper.readAggregateCount([{ count: { id: '4' } }])).toBe(4);
  });

  it('makes axis ticks in whole steps up to the maximum', () => {
    expect(Helper.getAxisTicks(20, 10)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20]);
    expect(Helper.getAxisTicks(7, 6)).toEqual([0, 2, 4, 6, 7]);
  });
});
