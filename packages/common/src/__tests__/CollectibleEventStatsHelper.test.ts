import { CollectibleEventStatsHelper } from '../CollectibleEvents';

describe('CollectibleEventStatsHelper', () => {
  it('builds the endpoint path', () => {
    expect(CollectibleEventStatsHelper.getPath('a b')).toBe('/collectible-event-stats/a%20b');
  });

  it('sums the points, which the database keeps as text', () => {
    expect(CollectibleEventStatsHelper.sumPoints(['3', 2, null, undefined, '', 'x', '-4', '1.9'])).toBe(6);
  });

  it('reads the answer with and without data wrapper', () => {
    expect(CollectibleEventStatsHelper.parseResponse({ data: { event: 'e', participants: 4, collected_items: '17' } })).toEqual({ event: 'e', participants: 4, collected_items: 17 });
    expect(CollectibleEventStatsHelper.parseResponse({ event: 'e', participants: 1, collected_items: 2 })).toEqual({ event: 'e', participants: 1, collected_items: 2 });
    expect(CollectibleEventStatsHelper.parseResponse({ data: { participants: 'x' } })).toBeUndefined();
    expect(CollectibleEventStatsHelper.parseResponse(null)).toBeUndefined();
  });
});
