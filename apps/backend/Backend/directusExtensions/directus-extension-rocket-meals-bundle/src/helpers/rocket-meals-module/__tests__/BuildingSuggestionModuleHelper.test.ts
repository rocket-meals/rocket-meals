import { describe, expect, it } from '@jest/globals';
import { BuildingSuggestionModuleHelper } from '../BuildingSuggestionModuleHelper';
import { RocketMealsModulePages } from '../RocketMealsModulePages';

const change = {
  id: 'r1',
  item: 'b1',
  action: 'apply_building_changes',
  action_payload: { changes: { alias: 'Neue Mensa', url: 'https://mensa.de', coordinates: { type: 'Point', coordinates: [8.02, 52.28] }, image: 'file-1' } },
  recommended_by_profile: { id: 'p1', nickname: 'Rakete' },
};

describe('BuildingSuggestionModuleHelper', () => {
  it('is a page of the module', () => {
    expect(RocketMealsModulePages.PAGES).toContain(RocketMealsModulePages.BUILDING_SUGGESTIONS);
  });

  it('asks only for open suggestions of buildings', () => {
    const filter = JSON.parse(String(BuildingSuggestionModuleHelper.buildOpenQuery().filter));
    expect(filter._and).toEqual([{ collection: { _eq: 'buildings' } }, { action: { _in: ['publish_building', 'apply_building_changes'] } }, { status: { _eq: 'draft' } }]);
  });

  it('compares the suggested values with the building, the photo is shown on its own', () => {
    const rows = BuildingSuggestionModuleHelper.getRows(change, { id: 'b1', alias: 'Mensa', url: null, coordinates: null });
    expect(rows).toEqual([
      { field: 'alias', current: 'Mensa', suggested: 'Neue Mensa', href: null },
      { field: 'url', current: null, suggested: 'https://mensa.de', href: 'https://mensa.de' },
      { field: 'coordinates', current: null, suggested: '52.28000, 8.02000', href: 'https://www.openstreetmap.org/?mlat=52.28000&mlon=8.02000#map=18/52.28000/8.02000' },
    ]);
    expect(BuildingSuggestionModuleHelper.getSuggestedImageId(change)).toBe('file-1');
    expect(BuildingSuggestionModuleHelper.getImageUrl('file-1')).toBe('/assets/file-1?width=480');
  });

  it('accepts and rejects by setting the status of the recommendation', async () => {
    const calls: { url: string; data: unknown }[] = [];
    const api = { get: async () => ({}), patch: async (url: string, data?: unknown) => (calls.push({ url, data }), {}) };
    await BuildingSuggestionModuleHelper.decide(api, 'r1', true);
    await BuildingSuggestionModuleHelper.decide(api, 'r2', false);
    expect(calls).toEqual([
      { url: '/items/action_recommendations/r1', data: { status: 'accepted' } },
      { url: '/items/action_recommendations/r2', data: { status: 'rejected' } },
    ]);
  });

  it('names the author and links the building', () => {
    expect(BuildingSuggestionModuleHelper.getAuthorName(change)).toBe('Rakete');
    expect(BuildingSuggestionModuleHelper.getAuthorId(change)).toBe('p1');
    expect(BuildingSuggestionModuleHelper.getBuildingContentRoute('b1')).toBe('/content/buildings/b1');
  });
});
