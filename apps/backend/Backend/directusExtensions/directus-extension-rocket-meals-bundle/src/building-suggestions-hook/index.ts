/**
 * building-suggestions-hook – carries out a building suggestion of an app user once someone in
 * Directus decided about it, by setting its action recommendation to `accepted` or `rejected`
 * (in the data studio or in the module).
 *
 * - `publish_building` accepted: the draft building is published. Rejected: it is archived.
 * - `apply_building_changes` accepted: the values in `action_payload.changes` are written to the
 *   building. Rejected: a photo uploaded only for the suggestion is deleted.
 *
 * See `BuildingSuggestionService`. A failure is logged and never blocks the update of the recommendation.
 */

import { CollectionNames, DatabaseTypes } from 'repo-depkit-common';
import { MyDefineHook } from '../helpers/MyDefineHook';
import { HookKeysHelper } from '../helpers/HookKeysHelper';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { ActionRecommendationStatus } from '../helpers/action-recommendations/ActionRecommendationDefinitions';
import { BuildingSuggestionService, type DecidedBuildingSuggestion } from '../helpers/building-suggestions/BuildingSuggestionService';

const HOOK_NAME = 'building-suggestions-hook';

const DECIDED_STATUSES: readonly string[] = [ActionRecommendationStatus.ACCEPTED, ActionRecommendationStatus.REJECTED];

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME, ({ action }, apiContext) => {
  action(CollectionNames.ACTION_RECOMMENDATIONS + '.items.update', async meta => {
    const status = (meta.payload as { status?: unknown } | null | undefined)?.status;
    if (typeof status !== 'string' || !DECIDED_STATUSES.includes(status)) {
      return;
    }
    try {
      const myDatabaseHelper = new MyDatabaseHelper(apiContext);
      const recommendations = (await myDatabaseHelper.getItemsServiceHelper<DatabaseTypes.ActionRecommendations>(CollectionNames.ACTION_RECOMMENDATIONS).readMany(HookKeysHelper.getKeysFromMeta(meta), {
        fields: ['id', 'collection', 'item', 'action', 'action_payload', 'status'],
      })) as DecidedBuildingSuggestion[];
      const service = new BuildingSuggestionService(myDatabaseHelper);
      for (const recommendation of recommendations) {
        await service.applyDecision(recommendation); // NOSONAR S9382 - sequential on purpose: usually one row, each writes its own building
      }
    } catch (error) {
      apiContext.logger.error(`${HOOK_NAME}: carrying out a building suggestion failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
});
