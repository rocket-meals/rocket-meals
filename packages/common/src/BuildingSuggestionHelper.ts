/**
 * Shared rules for building suggestions: app users propose a building that is missing or a change to
 * an existing one (another name, the website, the position or a photo).
 *
 * Nothing changes in `buildings` until someone in Directus accepts the suggestion. It is stored as a
 * row of `action_recommendations` (`recommended_by_profile` = the author, `reason` = the comment):
 * - a new building is created as `buildings` row with `status = draft`, the recommendation
 *   (`publish_building`) points at it. Accepted, the building is published, rejected, it is archived.
 * - a change to an existing building keeps the building as it is, the proposed values wait in
 *   `action_payload.changes` (`apply_building_changes`). Accepted, they are written to the building.
 *
 * Used by the app (form) and the backend (endpoint and hook), so both check the same limits.
 */

/** The recommendation actions of a building suggestion, stored in `action_recommendations.action`. */
export enum BuildingSuggestionAction {
  PUBLISH_BUILDING = 'publish_building',
  APPLY_BUILDING_CHANGES = 'apply_building_changes',
}

/** A position as Directus stores it in `buildings.coordinates` (GeoJSON, longitude first). */
export type BuildingSuggestionPoint = {
  type: 'Point';
  coordinates: [number, number];
};

/** The fields of a building a suggestion may set. `image` is the id of an uploaded file. */
export type BuildingSuggestionChanges = {
  alias?: string;
  url?: string;
  coordinates?: BuildingSuggestionPoint;
  image?: string;
};

/** What `action_recommendations.action_payload` holds for a building suggestion. */
export type BuildingSuggestionPayload = {
  changes: BuildingSuggestionChanges;
};

/** The body of `POST /building-suggestions`. Without `building` it proposes a new building. */
export type BuildingSuggestionRequest = {
  building?: unknown;
  alias?: unknown;
  url?: unknown;
  latitude?: unknown;
  longitude?: unknown;
  /** A photo as data URI (`data:image/jpeg;base64,...`). */
  image?: unknown;
  comment?: unknown;
};

/** A request that passed the checks: trimmed texts, a point instead of two numbers. */
export type BuildingSuggestionInput = {
  building: string | null;
  alias: string | null;
  url: string | null;
  coordinates: BuildingSuggestionPoint | null;
  image: string | null;
  comment: string | null;
};

export enum BuildingSuggestionError {
  NAME_MISSING = 'name_missing',
  NOTHING_SUGGESTED = 'nothing_suggested',
  INVALID_URL = 'invalid_url',
  INVALID_COORDINATES = 'invalid_coordinates',
  INVALID_IMAGE = 'invalid_image',
  TEXT_TOO_LONG = 'text_too_long',
}

export type BuildingSuggestionValidation = { ok: true; input: BuildingSuggestionInput } | { ok: false; error: BuildingSuggestionError };

export class BuildingSuggestionHelper {
  static readonly ENDPOINT_PATH = '/building-suggestions';

  static readonly NAME_MAX_LENGTH = 200;
  static readonly URL_MAX_LENGTH = 500;
  static readonly COMMENT_MAX_LENGTH = 2000;
  /** Longest side of a photo; the app scales it down before it is sent. */
  static readonly IMAGE_MAX_DIMENSION = 1600;
  /** Length of the data URI of a photo, about 7.5 MB of image data. */
  static readonly IMAGE_MAX_DATA_URI_LENGTH = 10_000_000;
  /** How many suggestions one profile may send per day. */
  static readonly MAX_SUGGESTIONS_PER_DAY = 10;

  static readonly IMAGE_MIME_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

  static isAction(value: unknown): value is BuildingSuggestionAction {
    return Object.values(BuildingSuggestionAction).includes(value as BuildingSuggestionAction);
  }

  /** Trims a text; empty texts and other values become null. */
  static toText(value: unknown): string | null {
    if (typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  /** Accepts `https://…` and `http://…` only, `www.example.de` gets `https://` in front. */
  static normalizeUrl(value: string): string | null {
    const withProtocol = /^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`;
    if (!/^https?:\/\/[^\s/?#]+\.[^\s/?#]+(?:[/?#]\S*)?$/i.test(withProtocol)) {
      return null;
    }
    return withProtocol;
  }

  /** A GeoJSON point from latitude and longitude, null when one is missing or out of range. */
  static toPoint(latitude: unknown, longitude: unknown): BuildingSuggestionPoint | null {
    const lat = typeof latitude === 'string' ? Number.parseFloat(latitude) : latitude;
    const lng = typeof longitude === 'string' ? Number.parseFloat(longitude) : longitude;
    if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      return null;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return null;
    }
    return { type: 'Point', coordinates: [lng, lat] };
  }

  /** Whether a value is a photo as data URI of an allowed type and size. */
  static isImageDataUri(value: unknown): value is string {
    if (typeof value !== 'string' || value.length > BuildingSuggestionHelper.IMAGE_MAX_DATA_URI_LENGTH) {
      return false;
    }
    const match = /^data:([a-z/+.-]+);base64,[A-Za-z0-9+/=\s]+$/i.exec(value);
    return !!match?.[1] && BuildingSuggestionHelper.IMAGE_MIME_TYPES.includes(match[1].toLowerCase());
  }

  static validate(request: BuildingSuggestionRequest | null | undefined): BuildingSuggestionValidation {
    const building = typeof request?.building === 'string' || typeof request?.building === 'number' ? BuildingSuggestionHelper.toText(String(request.building)) : null;
    const alias = BuildingSuggestionHelper.toText(request?.alias);
    const rawUrl = BuildingSuggestionHelper.toText(request?.url);
    const comment = BuildingSuggestionHelper.toText(request?.comment);
    const hasPosition = request?.latitude !== undefined && request?.latitude !== null && request?.longitude !== undefined && request?.longitude !== null;
    const image = request?.image === undefined || request?.image === null || request?.image === '' ? null : request.image;

    if ((alias?.length ?? 0) > BuildingSuggestionHelper.NAME_MAX_LENGTH || (rawUrl?.length ?? 0) > BuildingSuggestionHelper.URL_MAX_LENGTH || (comment?.length ?? 0) > BuildingSuggestionHelper.COMMENT_MAX_LENGTH) {
      return { ok: false, error: BuildingSuggestionError.TEXT_TOO_LONG };
    }
    const url = rawUrl ? BuildingSuggestionHelper.normalizeUrl(rawUrl) : null;
    if (rawUrl && !url) {
      return { ok: false, error: BuildingSuggestionError.INVALID_URL };
    }
    const coordinates = hasPosition ? BuildingSuggestionHelper.toPoint(request?.latitude, request?.longitude) : null;
    if (hasPosition && !coordinates) {
      return { ok: false, error: BuildingSuggestionError.INVALID_COORDINATES };
    }
    if (image !== null && !BuildingSuggestionHelper.isImageDataUri(image)) {
      return { ok: false, error: BuildingSuggestionError.INVALID_IMAGE };
    }
    if (!building && !alias) {
      return { ok: false, error: BuildingSuggestionError.NAME_MISSING };
    }
    if (building && !alias && !url && !coordinates && image === null && !comment) {
      return { ok: false, error: BuildingSuggestionError.NOTHING_SUGGESTED };
    }
    return { ok: true, input: { building, alias, url, coordinates, image: image as string | null, comment } };
  }

  /** The changes of a validated request, with the id of the uploaded photo instead of its data. */
  static toChanges(input: Pick<BuildingSuggestionInput, 'alias' | 'url' | 'coordinates'>, imageFileId: string | null): BuildingSuggestionChanges {
    return {
      ...(input.alias ? { alias: input.alias } : {}),
      ...(input.url ? { url: input.url } : {}),
      ...(input.coordinates ? { coordinates: input.coordinates } : {}),
      ...(imageFileId ? { image: imageFileId } : {}),
    };
  }

  /** The changes stored in `action_payload`; unknown or broken values are left out. */
  static readChanges(payload: unknown): BuildingSuggestionChanges {
    const changes = (payload as { changes?: unknown } | null | undefined)?.changes;
    if (!changes || typeof changes !== 'object') {
      return {};
    }
    const raw = changes as Record<string, unknown>;
    const point = raw.coordinates as { type?: unknown; coordinates?: unknown } | null | undefined;
    const position = Array.isArray(point?.coordinates) && point.coordinates.length === 2 ? BuildingSuggestionHelper.toPoint(point.coordinates[1], point.coordinates[0]) : null;
    const alias = BuildingSuggestionHelper.toText(raw.alias);
    const url = BuildingSuggestionHelper.toText(raw.url);
    const image = BuildingSuggestionHelper.toText(raw.image);
    return {
      ...(alias ? { alias } : {}),
      ...(url ? { url } : {}),
      ...(position ? { coordinates: position } : {}),
      ...(image ? { image } : {}),
    };
  }

  /** Whether the profile may send another suggestion, given the times of its suggestions so far. */
  static maySuggestAnother(sentAt: readonly (string | null | undefined)[], now: Date): boolean {
    const dayAgo = now.getTime() - 24 * 60 * 60 * 1000;
    const recent = sentAt.filter(date => {
      const time = date ? new Date(date).getTime() : Number.NaN;
      return Number.isFinite(time) && time > dayAgo;
    });
    return recent.length < BuildingSuggestionHelper.MAX_SUGGESTIONS_PER_DAY;
  }
}
