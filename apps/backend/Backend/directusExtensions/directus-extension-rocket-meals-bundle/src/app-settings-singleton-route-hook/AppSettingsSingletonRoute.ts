/**
 * app_settings used to be a singleton. Since tenants it is a normal collection: the row without
 * tenant holds the settings of the server, every tenant can have one row of its own.
 *
 * Apps and scripts written for the singleton still call the collection route without id:
 *   GET   /items/app_settings?fields=...   expects one object, not a list
 *   PATCH /items/app_settings  { ... }     updates "the" settings
 * These requests are answered here like before, with the row of the server. A request with list
 * parameters (limit, filter, sort, ...) is a list request and goes on to Directus unchanged, as do
 * all requests with an id (/items/app_settings/2) and batch updates ({ keys, data }).
 */
export const APP_SETTINGS_COLLECTION = 'app_settings';

export const LIST_QUERY_PARAMETERS = ['limit', 'offset', 'page', 'sort', 'meta', 'filter', 'search', 'aggregate', 'groupBy'] as const;

/** Filter for the row of the server. */
export const SERVER_ROW_FILTER = { tenant: { _null: true } };

export class AppSettingsSingletonRoute {
  /** True when the GET request is meant for the former singleton (no list parameters). */
  static isSingletonRead(query: Record<string, unknown> | undefined | null): boolean {
    return !LIST_QUERY_PARAMETERS.some(parameter => query?.[parameter] !== undefined);
  }

  /** True when the PATCH body updates the former singleton: one object, no batch ({ keys, data } or { query, data }). */
  static isSingletonUpdate(query: Record<string, unknown> | undefined | null, body: unknown): boolean {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return false;
    }
    const isBatch = 'keys' in body || ('query' in body && 'data' in body);
    return !isBatch && AppSettingsSingletonRoute.isSingletonRead(query);
  }

  /** Only when app_settings is already a collection with the tenant field (schema migrated). */
  static isTenantCollection(schema: any): boolean {
    const collection = schema?.collections?.[APP_SETTINGS_COLLECTION];
    return !!collection && collection.singleton !== true && !!collection.fields?.tenant;
  }

  /** The query of the request without list parameters, limited to the row of the server. */
  static buildServerRowQuery(sanitizedQuery: Record<string, any> | undefined | null): Record<string, any> {
    const query: Record<string, any> = { ...(sanitizedQuery ?? {}) };
    for (const parameter of LIST_QUERY_PARAMETERS) {
      delete query[parameter];
    }
    return { ...query, filter: SERVER_ROW_FILTER, limit: 1 };
  }
}
