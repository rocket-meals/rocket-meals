/**
 * building-suggestions-endpoint – app users suggest a building that is missing or a change to an
 * existing one (name, website, position, photo).
 *
 * `POST /building-suggestions` with `BuildingSuggestionRequest` (`repo-depkit-common`):
 * - without `building`: a new building. It is created as draft (`buildings.status = draft`, hidden in
 *   the app) together with an action recommendation `publish_building` that points at it.
 * - with `building`: a change. Only an action recommendation `apply_building_changes` is created, the
 *   proposed values wait in `action_payload.changes`, the building stays as it is.
 * The comment becomes `reason`, the author `recommended_by_profile`. Answers `{ data: { id, building, action } }`.
 *
 * Needs a logged-in user with a profile (guest accounts too), at most
 * `BuildingSuggestionHelper.MAX_SUGGESTIONS_PER_DAY` per day. App users have no permission on the
 * tables involved, so the endpoint writes as the system. Deciding happens in Directus by setting the
 * recommendation to `accepted` or `rejected`, see `building-suggestions-hook`.
 */

import { defineEndpoint } from '@directus/extensions-sdk';
import { Accountability } from '@directus/types';
import { BuildingSuggestionHelper } from 'repo-depkit-common';
import { ApiContext } from '../helpers/ApiContext';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { BuildingSuggestionService } from '../helpers/building-suggestions/BuildingSuggestionService';

const ENDPOINT_ID = 'building-suggestions';

/** Why a suggestion was refused, sent as `code` next to `error`. */
export enum BuildingSuggestionEndpointErrorCode {
  PROFILE_REQUIRED = 'profile_required',
  UNKNOWN_BUILDING = 'unknown_building',
  DAILY_LIMIT = 'daily_limit',
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default defineEndpoint({
  id: ENDPOINT_ID,
  handler: (router, apiContext: ApiContext) => {
    router.post('/', async (req: any, res: any) => {
      const accountability = req?.accountability as Accountability | undefined;
      if (!accountability?.user) {
        return res.status(401).json({ error: 'Authentication required.', code: BuildingSuggestionEndpointErrorCode.PROFILE_REQUIRED });
      }
      const validation = BuildingSuggestionHelper.validate(req.body);
      if (!validation.ok) {
        return res.status(400).json({ error: 'Invalid building suggestion.', code: validation.error });
      }
      try {
        const service = new BuildingSuggestionService(new MyDatabaseHelper(apiContext));
        const profileId = await service.getProfileIdOfUser(accountability.user);
        if (!profileId) {
          return res.status(403).json({ error: 'A profile is required.', code: BuildingSuggestionEndpointErrorCode.PROFILE_REQUIRED });
        }
        if (validation.input.building && !(await service.buildingExists(validation.input.building))) {
          return res.status(404).json({ error: 'The building does not exist.', code: BuildingSuggestionEndpointErrorCode.UNKNOWN_BUILDING });
        }
        if (!(await service.maySuggestAnother(profileId, new Date()))) {
          return res.status(429).json({ error: 'Too many building suggestions today.', code: BuildingSuggestionEndpointErrorCode.DAILY_LIMIT });
        }
        return res.json({ data: await service.create(validation.input, profileId) });
      } catch (error) {
        apiContext.logger.error(`${ENDPOINT_ID}: storing a building suggestion failed: ${getErrorMessage(error)}`);
        return res.status(500).json({ error: 'The building suggestion could not be stored.' });
      }
    });
  },
});
