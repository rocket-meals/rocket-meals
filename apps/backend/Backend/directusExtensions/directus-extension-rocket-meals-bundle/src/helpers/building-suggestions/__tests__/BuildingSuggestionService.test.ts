import { describe, expect, it } from '@jest/globals';
import { BuildingSuggestionAction, BuildingSuggestionHelper, CollectionNames } from 'repo-depkit-common';
import { ActionRecommendationAction, ActionRecommendationStatus } from '../../action-recommendations/ActionRecommendationDefinitions';
import { BuildingSuggestionBuildingStatus, BuildingSuggestionService } from '../BuildingSuggestionService';
import { MyDatabaseHelper } from '../../MyDatabaseHelper';

type Store = Map<string, Record<string, unknown>>;

/** A fake of the database helper with buildings, recommendations and deleted files in memory. */
function createService(buildings: Record<string, unknown>[]) {
  const buildingStore: Store = new Map(buildings.map(building => [String(building.id), { ...building }]));
  const recommendationStore: Store = new Map();
  const deletedFiles: string[] = [];
  const counter = { next: 1 };
  const helperFor = (store: Store, prefix: string) => ({
    readByQuery: async (query: any) => {
      const id = query?.filter?.id?._eq;
      return [...store.values()].filter(row => id === undefined || row.id === id).map(row => ({ ...row }));
    },
    createOne: async (data: Record<string, unknown>) => {
      const id = `${prefix}${counter.next++}`;
      store.set(id, { ...data, id });
      return id;
    },
    updateOne: async (id: string, data: Record<string, unknown>) => {
      store.set(id, { ...store.get(id), ...data });
      return id;
    },
  });
  const myDatabaseHelper = {
    getBuildingsHelper: () => helperFor(buildingStore, 'b'),
    getItemsServiceHelper: () => helperFor(recommendationStore, 'r'),
    getFilesHelper: () => ({ deleteOne: async (id: string) => deletedFiles.push(id) }),
  } as unknown as MyDatabaseHelper;
  return { service: new BuildingSuggestionService(myDatabaseHelper), buildingStore, recommendationStore, deletedFiles };
}

function validInput(request: Parameters<typeof BuildingSuggestionHelper.validate>[0]) {
  const result = BuildingSuggestionHelper.validate(request);
  if (!result.ok) {
    throw new Error(result.error);
  }
  return result.input;
}

describe('BuildingSuggestionService', () => {
  it('uses the same action values as the action recommendations', () => {
    expect(String(ActionRecommendationAction.PUBLISH_BUILDING)).toBe(BuildingSuggestionAction.PUBLISH_BUILDING);
    expect(String(ActionRecommendationAction.APPLY_BUILDING_CHANGES)).toBe(BuildingSuggestionAction.APPLY_BUILDING_CHANGES);
  });

  it('creates a new building as draft and a recommendation that points at it', async () => {
    const { service, buildingStore, recommendationStore } = createService([]);
    const created = await service.create(validInput({ alias: 'Hörsaalzentrum', latitude: 52.28, longitude: 8.02, comment: 'fehlt im Plan' }), 'profile-1');
    expect(created.action).toBe(BuildingSuggestionAction.PUBLISH_BUILDING);
    expect(buildingStore.get(created.building)).toMatchObject({ alias: 'Hörsaalzentrum', status: BuildingSuggestionBuildingStatus.DRAFT, coordinates: { type: 'Point', coordinates: [8.02, 52.28] } });
    expect(recommendationStore.get(created.id)).toMatchObject({
      collection: CollectionNames.BUILDINGS,
      item: created.building,
      action: ActionRecommendationAction.PUBLISH_BUILDING,
      reason: 'fehlt im Plan',
      recommended_by_profile: 'profile-1',
      status: ActionRecommendationStatus.DRAFT,
    });
  });

  it('keeps an existing building as it is and stores the change in the payload', async () => {
    const { service, buildingStore, recommendationStore } = createService([{ id: 'b-old', alias: 'Mensa', status: 'published' }]);
    const created = await service.create(validInput({ building: 'b-old', url: 'mensa.de' }), 'profile-1');
    expect(buildingStore.get('b-old')).toEqual({ id: 'b-old', alias: 'Mensa', status: 'published' });
    expect(recommendationStore.get(created.id)).toMatchObject({ item: 'b-old', action: ActionRecommendationAction.APPLY_BUILDING_CHANGES, action_payload: { changes: { url: 'https://mensa.de' } } });
  });

  it('publishes an accepted draft and archives a rejected one', async () => {
    const { service, buildingStore } = createService([
      { id: 'b1', status: 'draft' },
      { id: 'b2', status: 'draft' },
    ]);
    await service.applyDecision({ id: 'r1', collection: CollectionNames.BUILDINGS, item: 'b1', action: ActionRecommendationAction.PUBLISH_BUILDING, status: ActionRecommendationStatus.ACCEPTED });
    await service.applyDecision({ id: 'r2', collection: CollectionNames.BUILDINGS, item: 'b2', action: ActionRecommendationAction.PUBLISH_BUILDING, status: ActionRecommendationStatus.REJECTED });
    expect(buildingStore.get('b1')?.status).toBe('published');
    expect(buildingStore.get('b2')?.status).toBe('archived');
  });

  it('leaves a building alone that was published or archived by hand', async () => {
    const { service, buildingStore } = createService([{ id: 'b1', status: 'archived' }]);
    await service.applyDecision({ id: 'r1', collection: CollectionNames.BUILDINGS, item: 'b1', action: ActionRecommendationAction.PUBLISH_BUILDING, status: ActionRecommendationStatus.ACCEPTED });
    expect(buildingStore.get('b1')?.status).toBe('archived');
  });

  it('writes accepted changes and deletes the photo of a rejected change', async () => {
    const { service, buildingStore, deletedFiles } = createService([
      { id: 'b1', status: 'published', image: null },
      { id: 'b2', status: 'published', image: 'old-file' },
    ]);
    await service.applyDecision({ id: 'r1', collection: CollectionNames.BUILDINGS, item: 'b1', action: ActionRecommendationAction.APPLY_BUILDING_CHANGES, status: ActionRecommendationStatus.ACCEPTED, action_payload: { changes: { image: 'new-file', status: 'draft' } } });
    expect(buildingStore.get('b1')).toEqual({ id: 'b1', status: 'published', image: 'new-file' });

    await service.applyDecision({ id: 'r2', collection: CollectionNames.BUILDINGS, item: 'b2', action: ActionRecommendationAction.APPLY_BUILDING_CHANGES, status: ActionRecommendationStatus.REJECTED, action_payload: { changes: { image: 'unused-file' } } });
    expect(buildingStore.get('b2')?.image).toBe('old-file');
    expect(deletedFiles).toEqual(['unused-file']);
  });

  it('ignores recommendations of other collections and actions', async () => {
    const { service, buildingStore } = createService([{ id: 'b1', status: 'draft' }]);
    await service.applyDecision({ id: 'r1', collection: CollectionNames.FOODS_FEEDBACKS, item: 'b1', action: ActionRecommendationAction.PUBLISH_BUILDING, status: ActionRecommendationStatus.ACCEPTED });
    await service.applyDecision({ id: 'r2', collection: CollectionNames.BUILDINGS, item: 'b1', action: ActionRecommendationAction.REPLY, status: ActionRecommendationStatus.ACCEPTED });
    expect(buildingStore.get('b1')?.status).toBe('draft');
  });
});
