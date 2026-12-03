/**
 * BuildingSuggestionModuleHelper.ts – reads and decisions of the module page "Gebäude-Vorschläge":
 * the open suggestions of app users (`action_recommendations` of `buildings`, see
 * `BuildingSuggestionHelper`), the buildings they point at, and accepting or rejecting one. Carrying
 * out the decision is the job of the `building-suggestions-hook`.
 *
 * Takes the Directus app's API client (`useApi()`) as parameter, so it has no Vue imports and runs in
 * the Node tests.
 */

import { BuildingSuggestionAction, BuildingSuggestionHelper, type BuildingSuggestionChanges, type BuildingSuggestionPoint } from 'repo-depkit-common/src/BuildingSuggestionHelper';
import { CollectionNames } from 'repo-depkit-common/src/databaseTypes/CollectionNames';
import { ActionRecommendationStatus } from '../action-recommendations/ActionRecommendationDefinitions';
import type { ActionRecommendationApiClient } from './ActionRecommendationModuleHelper';

export type ModuleBuildingSuggestion = {
  id: string;
  item?: string | null;
  action?: string | null;
  action_payload?: unknown;
  reason?: string | null;
  date_created?: string | null;
  recommended_by_profile?: string | { id?: string; nickname?: string | null } | null;
};

export type ModuleSuggestedBuilding = {
  id: string;
  alias?: string | null;
  url?: string | null;
  status?: string | null;
  image?: string | { id?: string } | null;
  coordinates?: unknown;
};

/** One field of a building as the page compares it: what it is now and what is suggested. */
export type BuildingSuggestionRow = {
  field: keyof BuildingSuggestionChanges;
  current: string | null;
  suggested: string;
  /** Where the suggested value can be checked: the website itself, the position on a map. */
  href: string | null;
};

export class BuildingSuggestionModuleHelper {
  static readonly RECOMMENDATIONS_ENDPOINT = '/items/action_recommendations';
  static readonly BUILDINGS_ENDPOINT = '/items/buildings';

  static readonly FIELDS = ['id', 'item', 'action', 'action_payload', 'reason', 'date_created', 'recommended_by_profile.id', 'recommended_by_profile.nickname'];
  static readonly BUILDING_FIELDS = ['id', 'alias', 'url', 'status', 'image', 'coordinates'];

  /** Width of the photos on the page, asked from `/assets`. */
  static readonly IMAGE_WIDTH = 480;

  /** The open suggestions, oldest first: the one waiting longest comes first. */
  static buildOpenQuery(): Record<string, unknown> {
    return {
      fields: BuildingSuggestionModuleHelper.FIELDS.join(','),
      filter: JSON.stringify({
        _and: [{ collection: { _eq: CollectionNames.BUILDINGS } }, { action: { _in: Object.values(BuildingSuggestionAction) } }, { status: { _eq: ActionRecommendationStatus.DRAFT } }],
      }),
      sort: 'date_created',
      limit: -1,
    };
  }

  static buildBuildingsQuery(ids: readonly string[]): Record<string, unknown> {
    return {
      fields: BuildingSuggestionModuleHelper.BUILDING_FIELDS.join(','),
      filter: JSON.stringify({ id: { _in: [...ids] } }),
      limit: -1,
    };
  }

  /** The open suggestions and their buildings by id. Throws when a read fails. */
  static async load(api: ActionRecommendationApiClient): Promise<{ suggestions: ModuleBuildingSuggestion[]; buildings: Record<string, ModuleSuggestedBuilding> }> {
    const response = await api.get(BuildingSuggestionModuleHelper.RECOMMENDATIONS_ENDPOINT, { params: BuildingSuggestionModuleHelper.buildOpenQuery() });
    const suggestions: ModuleBuildingSuggestion[] = response.data?.data ?? [];
    const ids = [...new Set(suggestions.map(suggestion => (suggestion.item ? String(suggestion.item) : '')).filter(id => id.length > 0))];
    if (ids.length === 0) {
      return { suggestions, buildings: {} };
    }
    const buildingsResponse = await api.get(BuildingSuggestionModuleHelper.BUILDINGS_ENDPOINT, { params: BuildingSuggestionModuleHelper.buildBuildingsQuery(ids) });
    const buildings: Record<string, ModuleSuggestedBuilding> = {};
    for (const building of (buildingsResponse.data?.data ?? []) as ModuleSuggestedBuilding[]) {
      buildings[String(building.id)] = building;
    }
    return { suggestions, buildings };
  }

  /** Accepts or rejects a suggestion; the hook carries it out. */
  static async decide(api: ActionRecommendationApiClient, suggestionId: string, accept: boolean): Promise<void> {
    await api.patch(`${BuildingSuggestionModuleHelper.RECOMMENDATIONS_ENDPOINT}/${encodeURIComponent(suggestionId)}`, {
      status: accept ? ActionRecommendationStatus.ACCEPTED : ActionRecommendationStatus.REJECTED,
    });
  }

  static isNewBuilding(suggestion: ModuleBuildingSuggestion): boolean {
    return suggestion.action === BuildingSuggestionAction.PUBLISH_BUILDING;
  }

  static getImageId(value: string | { id?: string } | null | undefined): string | null {
    if (!value) {
      return null;
    }
    return typeof value === 'string' ? value : (value.id ?? null);
  }

  static getImageUrl(fileId: string | null | undefined): string | null {
    return fileId ? `/assets/${encodeURIComponent(fileId)}?width=${BuildingSuggestionModuleHelper.IMAGE_WIDTH}` : null;
  }

  /** `52.28000, 8.02000` for a GeoJSON point, null otherwise. */
  static formatPoint(value: unknown): string | null {
    const coordinates = (value as Partial<BuildingSuggestionPoint> | null | undefined)?.coordinates;
    if (!Array.isArray(coordinates) || coordinates.length !== 2) {
      return null;
    }
    const [longitude, latitude] = coordinates;
    if (typeof latitude !== 'number' || typeof longitude !== 'number') {
      return null;
    }
    return `${latitude.toFixed(5)}, ${longitude.toFixed(5)}`;
  }

  /** A link to the position on OpenStreetMap, to check it at a glance. */
  static getMapUrl(value: unknown): string | null {
    const point = BuildingSuggestionModuleHelper.formatPoint(value);
    if (!point) {
      return null;
    }
    const [latitude, longitude] = point.split(', ');
    return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=18/${latitude}/${longitude}`;
  }

  /** The suggested fields beside their current values. The photo is shown on its own and left out here. */
  static getRows(suggestion: ModuleBuildingSuggestion, building: ModuleSuggestedBuilding | null | undefined): BuildingSuggestionRow[] {
    const changes = BuildingSuggestionHelper.readChanges(suggestion.action_payload);
    const rows: BuildingSuggestionRow[] = [];
    if (changes.alias) {
      rows.push({ field: 'alias', current: building?.alias ?? null, suggested: changes.alias, href: null });
    }
    if (changes.url) {
      rows.push({ field: 'url', current: building?.url ?? null, suggested: changes.url, href: changes.url });
    }
    const suggestedPoint = BuildingSuggestionModuleHelper.formatPoint(changes.coordinates);
    if (suggestedPoint) {
      rows.push({ field: 'coordinates', current: BuildingSuggestionModuleHelper.formatPoint(building?.coordinates), suggested: suggestedPoint, href: BuildingSuggestionModuleHelper.getMapUrl(changes.coordinates) });
    }
    return rows;
  }

  /** The photo of the suggestion, if it brought one. */
  static getSuggestedImageId(suggestion: ModuleBuildingSuggestion): string | null {
    return BuildingSuggestionHelper.readChanges(suggestion.action_payload).image ?? null;
  }

  static getAuthorName(suggestion: ModuleBuildingSuggestion): string | null {
    const profile = suggestion.recommended_by_profile;
    if (profile && typeof profile === 'object') {
      return profile.nickname ?? profile.id ?? null;
    }
    return profile ?? null;
  }

  static getAuthorId(suggestion: ModuleBuildingSuggestion): string | null {
    const profile = suggestion.recommended_by_profile;
    if (profile && typeof profile === 'object') {
      return profile.id ?? null;
    }
    return profile ?? null;
  }

  /** The building in Directus' content module. */
  static getBuildingContentRoute(buildingId: string): string {
    return `/content/${CollectionNames.BUILDINGS}/${encodeURIComponent(buildingId)}`;
  }
}
