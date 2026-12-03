/**
 * BuildingSuggestionService.ts – stores the building suggestions of app users and carries them out
 * once someone in Directus decided about them. Rules and limits: `BuildingSuggestionHelper` in
 * `repo-depkit-common`.
 *
 * A suggestion is a row of `action_recommendations` (`collection = buildings`):
 * - new building: the building is created as `draft` right away and the row points at it
 *   (`publish_building`). Accepted, the draft is published. Rejected, it is archived.
 * - change: the row points at the existing building, the proposed values wait in
 *   `action_payload.changes` (`apply_building_changes`). Accepted, they are written to the building.
 *   Rejected, a photo uploaded only for the suggestion is deleted again.
 *
 * Everything runs as the system (no accountability): app users have no permission on `buildings`,
 * `action_recommendations` or `directus_files`, the endpoint checks who may suggest.
 */

import { BuildingSuggestionHelper, BuildingSuggestionAction, type BuildingSuggestionInput, type BuildingSuggestionPayload, CollectionNames, DatabaseTypes } from 'repo-depkit-common';
import { MyDatabaseHelper } from '../MyDatabaseHelper';
import { processBase64FileField } from '../../base64-file-upload-hook/Base64FileUploadHelper';
import { ActionRecommendationAction, ActionRecommendationStatus } from '../action-recommendations/ActionRecommendationDefinitions';

/** The values of `buildings.status` the suggestions use. */
export enum BuildingSuggestionBuildingStatus {
  DRAFT = 'draft',
  PUBLISHED = 'published',
  ARCHIVED = 'archived',
}

export type BuildingSuggestionCreated = {
  id: string;
  building: string;
  action: BuildingSuggestionAction;
};

/** What the hook needs of a decided recommendation. */
export type DecidedBuildingSuggestion = Pick<DatabaseTypes.ActionRecommendations, 'id' | 'collection' | 'item' | 'action' | 'action_payload' | 'status'>;

export class BuildingSuggestionService {
  private readonly myDatabaseHelper: MyDatabaseHelper;

  constructor(myDatabaseHelper: MyDatabaseHelper) {
    this.myDatabaseHelper = myDatabaseHelper;
  }

  async getProfileIdOfUser(userId: string | null | undefined): Promise<string | null> {
    if (!userId) {
      return null;
    }
    const user = await this.myDatabaseHelper.getUsersHelper().readOne(userId, { fields: ['profile'] });
    const profile = (user as { profile?: string | { id: string } | null } | undefined)?.profile;
    if (!profile) {
      return null;
    }
    return typeof profile === 'string' ? profile : profile.id;
  }

  /** Whether the profile stays below the daily limit of suggestions. */
  async maySuggestAnother(profileId: string, now: Date): Promise<boolean> {
    const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const recent = (await this.getRecommendationsHelper().readByQuery({
      filter: {
        _and: [{ recommended_by_profile: { _eq: profileId } }, { action: { _in: Object.values(BuildingSuggestionAction) } }, { date_created: { _gt: dayAgo } }],
      },
      fields: ['date_created'],
      limit: BuildingSuggestionHelper.MAX_SUGGESTIONS_PER_DAY,
    } as any)) as Pick<DatabaseTypes.ActionRecommendations, 'date_created'>[];
    return BuildingSuggestionHelper.maySuggestAnother(
      recent.map(row => row.date_created),
      now
    );
  }

  async buildingExists(buildingId: string): Promise<boolean> {
    const buildings = await this.myDatabaseHelper.getBuildingsHelper().readByQuery({ filter: { id: { _eq: buildingId } }, fields: ['id'], limit: 1 } as any);
    return buildings.length > 0;
  }

  /** Stores a validated suggestion of the profile. */
  async create(input: BuildingSuggestionInput, profileId: string): Promise<BuildingSuggestionCreated> {
    const imageFileId = input.image ? await this.uploadImage(input.image) : null;
    const changes = BuildingSuggestionHelper.toChanges(input, imageFileId);

    if (input.building) {
      const id = await this.getRecommendationsHelper().createOne({
        collection: CollectionNames.BUILDINGS,
        item: input.building,
        action: ActionRecommendationAction.APPLY_BUILDING_CHANGES,
        action_payload: { changes } satisfies BuildingSuggestionPayload,
        reason: input.comment,
        recommended_by_profile: profileId,
        status: ActionRecommendationStatus.DRAFT,
      });
      return { id: String(id), building: input.building, action: BuildingSuggestionAction.APPLY_BUILDING_CHANGES };
    }

    const building = String(
      await this.myDatabaseHelper.getBuildingsHelper().createOne({
        ...(changes as Partial<DatabaseTypes.Buildings>),
        status: BuildingSuggestionBuildingStatus.DRAFT,
      })
    );
    const id = await this.getRecommendationsHelper().createOne({
      collection: CollectionNames.BUILDINGS,
      item: building,
      action: ActionRecommendationAction.PUBLISH_BUILDING,
      action_payload: { changes } satisfies BuildingSuggestionPayload,
      reason: input.comment,
      recommended_by_profile: profileId,
      status: ActionRecommendationStatus.DRAFT,
    });
    return { id: String(id), building, action: BuildingSuggestionAction.PUBLISH_BUILDING };
  }

  /**
   * Carries out a decided suggestion: `accepted` publishes the draft or writes the changes, `rejected`
   * archives the draft or deletes the photo of the change. Other rows are left alone.
   */
  async applyDecision(recommendation: DecidedBuildingSuggestion): Promise<void> {
    if (recommendation.collection !== CollectionNames.BUILDINGS || !recommendation.item || !BuildingSuggestionHelper.isAction(recommendation.action)) {
      return;
    }
    const buildingId = String(recommendation.item);
    const buildingsHelper = this.myDatabaseHelper.getBuildingsHelper();
    const [building] = (await buildingsHelper.readByQuery({ filter: { id: { _eq: buildingId } }, fields: ['id', 'status', 'image'], limit: 1 } as any)) as Pick<DatabaseTypes.Buildings, 'id' | 'status' | 'image'>[];
    if (!building) {
      return;
    }
    const accepted = recommendation.status === ActionRecommendationStatus.ACCEPTED;
    const rejected = recommendation.status === ActionRecommendationStatus.REJECTED;

    if (recommendation.action === BuildingSuggestionAction.PUBLISH_BUILDING) {
      // Only a building that is still a draft: someone may have published or archived it by hand.
      if (building.status !== BuildingSuggestionBuildingStatus.DRAFT || (!accepted && !rejected)) {
        return;
      }
      await buildingsHelper.updateOne(buildingId, { status: accepted ? BuildingSuggestionBuildingStatus.PUBLISHED : BuildingSuggestionBuildingStatus.ARCHIVED });
      return;
    }

    const changes = BuildingSuggestionHelper.readChanges(recommendation.action_payload);
    if (accepted && Object.keys(changes).length > 0) {
      await buildingsHelper.updateOne(buildingId, changes as Partial<DatabaseTypes.Buildings>);
      return;
    }
    const currentImage = typeof building.image === 'object' ? building.image?.id : building.image;
    if (rejected && changes.image && changes.image !== currentImage) {
      await this.myDatabaseHelper.getFilesHelper().deleteOne(changes.image);
    }
  }

  /** Uploads the photo into the folder of `buildings.image`, as the base64 upload of the app does. */
  private async uploadImage(dataUri: string): Promise<string> {
    const holder: Record<string, unknown> = { image: dataUri };
    await processBase64FileField(holder, 'image', CollectionNames.BUILDINGS, this.myDatabaseHelper);
    if (typeof holder.image !== 'string' || holder.image === dataUri) {
      throw new Error('The photo could not be uploaded.');
    }
    return holder.image;
  }

  private getRecommendationsHelper() {
    return this.myDatabaseHelper.getItemsServiceHelper<DatabaseTypes.ActionRecommendations>(CollectionNames.ACTION_RECOMMENDATIONS);
  }
}
