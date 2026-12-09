import { AiConnectTool, AiConnectToolError } from './AiConnectTools';

/**
 * Die allgemeinen Werkzeuge von `ai-connect`: Der Assistent kann alles, was der Nutzer in der App kann.
 *
 * Jeder Aufruf läuft über die Services von Directus mit der Accountability des Nutzers (seine Rolle,
 * seine Policies). Directus prüft also genau dieselben Rechte wie bei einer Anfrage der App. Was der
 * Nutzer nicht darf, darf der Assistent auch nicht.
 *
 * Darüber liegt nur {@link AiConnectWriteGuard}: Zugangsdaten (Passwort, E-Mail, Tokens, …) und das
 * Löschen des Kontos bleiben in der App. Ein Assistent liest fremde Webseiten und Mails, eine
 * manipulierte Seite soll ihn nicht dazu bringen können, das Konto zu übernehmen oder zu löschen.
 */

export type AiConnectItemQuery = {
  fields?: string[];
  filter?: Record<string, unknown>;
  search?: string;
  sort?: string[];
  limit?: number;
  offset?: number;
  deep?: Record<string, unknown>;
};

export type AiConnectCollectionInfo = { collection: string; note: string | null; singleton: boolean; actions: string[] };

export type AiConnectFieldInfo = {
  field: string;
  type: string | null;
  nullable: boolean;
  primary_key: boolean;
  writable: boolean;
  note: string | null;
  related_collection: string | null;
};

/** Zugriff auf Directus im Namen des Nutzers. Jede Methode prüft die Rechte des Nutzers. */
export interface AiConnectAccountDataSource {
  readonly userId: string;
  listCollections(): Promise<AiConnectCollectionInfo[]>;
  describeCollection(collection: string): Promise<AiConnectFieldInfo[]>;
  readItems(collection: string, query: AiConnectItemQuery): Promise<unknown[]>;
  readSingleton(collection: string, query: AiConnectItemQuery): Promise<unknown>;
  createItems(collection: string, items: Record<string, unknown>[]): Promise<unknown[]>;
  updateItems(collection: string, keys: (string | number)[], data: Record<string, unknown>): Promise<unknown[]>;
  updateSingleton(collection: string, data: Record<string, unknown>): Promise<unknown>;
  deleteItems(collection: string, keys: (string | number)[]): Promise<unknown[]>;
}

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 200;
const MAX_ITEMS_PER_WRITE = 100;

/**
 * Was der Assistent nicht schreiben darf, auch wenn die Rechte des Nutzers es erlauben.
 */
export class AiConnectWriteGuard {
  static readonly USERS_COLLECTION = 'directus_users';
  /** Felder des eigenen Kontos, die nur in der App geändert werden. */
  static readonly PROTECTED_USER_FIELDS: readonly string[] = ['password', 'email', 'token', 'tfa_secret', 'auth_data', 'provider', 'external_identifier', 'role', 'policies', 'status'];
  /** Collections, die der Assistent gar nicht schreiben darf. */
  static readonly PROTECTED_COLLECTIONS: readonly string[] = ['ai_connections', 'directus_sessions', 'directus_access', 'directus_policies', 'directus_permissions', 'directus_roles', 'directus_settings', 'directus_shares'];

  static assertWritable(collection: string, action: 'create' | 'update' | 'delete', data?: Record<string, unknown>[]): void {
    if (AiConnectWriteGuard.PROTECTED_COLLECTIONS.includes(collection)) {
      throw new AiConnectToolError(collection + ' can only be changed in the Rocket Meals app.');
    }
    if (collection !== AiConnectWriteGuard.USERS_COLLECTION) {
      return;
    }
    if (action !== 'update') {
      throw new AiConnectToolError('Accounts can only be created or deleted in the Rocket Meals app.');
    }
    const protectedFields = (data ?? []).flatMap(entry => Object.keys(entry)).filter(field => AiConnectWriteGuard.PROTECTED_USER_FIELDS.includes(field));
    if (protectedFields.length > 0) {
      throw new AiConnectToolError('These account fields can only be changed in the Rocket Meals app: ' + [...new Set(protectedFields)].join(', ') + '.');
    }
  }
}

function requireCollection(args: Record<string, unknown>): string {
  const collection = args['collection'];
  if (typeof collection !== 'string' || collection.length === 0) {
    throw new AiConnectToolError('collection is required. Use list_collections.');
  }
  return collection;
}

function requireObject(value: unknown, name: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new AiConnectToolError(name + ' must be an object.');
  }
  return value as Record<string, unknown>;
}

function requireKeys(args: Record<string, unknown>): (string | number)[] {
  const keys = args['keys'];
  if (!Array.isArray(keys) || keys.length === 0 || !keys.every(key => typeof key === 'string' || typeof key === 'number')) {
    throw new AiConnectToolError('keys must be a non empty list of primary keys.');
  }
  if (keys.length > MAX_ITEMS_PER_WRITE) {
    throw new AiConnectToolError('At most ' + MAX_ITEMS_PER_WRITE + ' keys per call.');
  }
  return keys as (string | number)[];
}

function toStringList(value: unknown, name: string): string[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value === 'string') {
    return value
      .split(',')
      .map(entry => entry.trim())
      .filter(entry => entry.length > 0);
  }
  if (Array.isArray(value) && value.every(entry => typeof entry === 'string')) {
    return value as string[];
  }
  throw new AiConnectToolError(name + ' must be a list of strings.');
}

function toNonNegativeInteger(value: unknown, name: string): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new AiConnectToolError(name + ' must be a non negative integer.');
  }
  return value;
}

/** Baut die Directus Query aus den Argumenten des Werkzeugs, mit Obergrenze für `limit`. */
export function buildItemQuery(args: Record<string, unknown>): AiConnectItemQuery {
  const limit = toNonNegativeInteger(args['limit'], 'limit') ?? DEFAULT_LIMIT;
  const query: AiConnectItemQuery = {
    fields: toStringList(args['fields'], 'fields') ?? ['*'],
    sort: toStringList(args['sort'], 'sort'),
    limit: Math.min(Math.max(limit, 1), MAX_LIMIT),
    offset: toNonNegativeInteger(args['offset'], 'offset'),
  };
  if (args['filter'] !== undefined) {
    query.filter = requireObject(args['filter'], 'filter');
  }
  if (args['deep'] !== undefined) {
    query.deep = requireObject(args['deep'], 'deep');
  }
  if (typeof args['search'] === 'string' && args['search'].length > 0) {
    query.search = args['search'];
  }
  return query;
}

/** `$CURRENT_USER` wie in Directus: In Filtern und Daten durch die Id des Nutzers ersetzen. */
export function replaceCurrentUser<T>(value: T, userId: string): T {
  if (value === '$CURRENT_USER') {
    return userId as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map(entry => replaceCurrentUser(entry, userId)) as unknown as T;
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, replaceCurrentUser(entry, userId)])) as T;
  }
  return value;
}

const QUERY_PROPERTIES = {
  fields: { type: 'array', items: { type: 'string' }, description: 'Fields to return, dot notation for relations, e.g. ["id","alias","translations.*"]. Default ["*"].' },
  filter: { type: 'object', description: 'Directus filter, e.g. {"date":{"_eq":"2026-12-09"}}. $CURRENT_USER is the id of the user.' },
  search: { type: 'string', description: 'Full text search over the string fields.' },
  sort: { type: 'array', items: { type: 'string' }, description: 'Fields to sort by, prefix with - for descending.' },
  limit: { type: 'integer', minimum: 1, maximum: MAX_LIMIT, description: 'Default ' + DEFAULT_LIMIT + ', at most ' + MAX_LIMIT + '.' },
  offset: { type: 'integer', minimum: 0 },
  deep: { type: 'object', description: 'Directus deep query for nested relations.' },
};

const COLLECTION_PROPERTY = { type: 'string', description: 'Collection name from list_collections.' };
const KEYS_PROPERTY = { type: 'array', items: { type: ['string', 'integer'] }, minItems: 1, maxItems: MAX_ITEMS_PER_WRITE, description: 'Primary keys of the items.' };

type AccountTool = AiConnectTool;

const getMyAccount: AccountTool = {
  name: 'get_my_account',
  title: 'My account',
  description: 'Returns the account of the connected user (directus_users) including the id of the profile. Profile, settings and most personal data live in the collection profiles.',
  inputSchema: { type: 'object', properties: { fields: QUERY_PROPERTIES.fields }, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: async (args, context) => {
    const fields = toStringList(args['fields'], 'fields') ?? ['*'];
    const items = await context.account.readItems(AiConnectWriteGuard.USERS_COLLECTION, { fields, filter: { id: { _eq: context.account.userId } }, limit: 1 });
    return { account: items[0] ?? null };
  },
};

const listCollections: AccountTool = {
  name: 'list_collections',
  title: 'Collections',
  description: 'Lists the collections (tables) the user may access with the allowed actions (create, read, update, delete), the same data the Rocket Meals app works with. Use describe_collection to see the fields. Rows can still be limited, e.g. to the own profile.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: async (_args, context) => ({ collections: await context.account.listCollections() }),
};

const describeCollection: AccountTool = {
  name: 'describe_collection',
  title: 'Fields of a collection',
  description: 'Lists the fields of a collection the user may read: type, whether it may be empty, whether the user may write it, note and the related collection of relations.',
  inputSchema: { type: 'object', properties: { collection: COLLECTION_PROPERTY }, required: ['collection'], additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: async (args, context) => {
    const collection = requireCollection(args);
    return { collection, fields: await context.account.describeCollection(collection) };
  },
};

const readItems: AccountTool = {
  name: 'read_items',
  title: 'Read items',
  description: 'Reads items of a collection with the rights of the user, using a Directus query. For singletons (e.g. app_settings) it returns the single item.',
  inputSchema: { type: 'object', properties: { collection: COLLECTION_PROPERTY, ...QUERY_PROPERTIES }, required: ['collection'], additionalProperties: false },
  annotations: { readOnlyHint: true, openWorldHint: false },
  run: async (args, context) => {
    const collection = requireCollection(args);
    const query = replaceCurrentUser(buildItemQuery(args), context.account.userId);
    const singletons = await context.account.listCollections();
    if (singletons.some(entry => entry.collection === collection && entry.singleton)) {
      return { collection, item: await context.account.readSingleton(collection, query) };
    }
    const items = await context.account.readItems(collection, query);
    return { collection, items, count: items.length, limit: query.limit, offset: query.offset ?? 0 };
  },
};

const createItems: AccountTool = {
  name: 'create_items',
  title: 'Create items',
  description: 'Creates one or more items in a collection with the rights of the user, e.g. a food rating (foods_feedbacks) or a chat message. Returns the created items.',
  inputSchema: {
    type: 'object',
    properties: { collection: COLLECTION_PROPERTY, items: { type: 'array', items: { type: 'object' }, minItems: 1, maxItems: MAX_ITEMS_PER_WRITE } },
    required: ['collection', 'items'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  run: async (args, context) => {
    const collection = requireCollection(args);
    const rawItems = args['items'];
    if (!Array.isArray(rawItems) || rawItems.length === 0 || rawItems.length > MAX_ITEMS_PER_WRITE) {
      throw new AiConnectToolError('items must be a list of 1 to ' + MAX_ITEMS_PER_WRITE + ' objects.');
    }
    const items = rawItems.map((item, index) => replaceCurrentUser(requireObject(item, 'items[' + index + ']'), context.account.userId));
    AiConnectWriteGuard.assertWritable(collection, 'create', items);
    return { collection, created: await context.account.createItems(collection, items) };
  },
};

const updateItems: AccountTool = {
  name: 'update_items',
  title: 'Update items',
  description: 'Updates items of a collection with the rights of the user, e.g. the profile (preferred canteen, price group, markings). All given keys get the same data. For singletons leave keys out.',
  inputSchema: {
    type: 'object',
    properties: { collection: COLLECTION_PROPERTY, keys: KEYS_PROPERTY, data: { type: 'object', description: 'Fields to change.' } },
    required: ['collection', 'data'],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (args, context) => {
    const collection = requireCollection(args);
    const data = replaceCurrentUser(requireObject(args['data'], 'data'), context.account.userId);
    AiConnectWriteGuard.assertWritable(collection, 'update', [data]);
    if (args['keys'] === undefined) {
      const singletons = await context.account.listCollections();
      if (!singletons.some(entry => entry.collection === collection && entry.singleton)) {
        throw new AiConnectToolError('keys are required for ' + collection + '.');
      }
      return { collection, updated: await context.account.updateSingleton(collection, data) };
    }
    return { collection, updated: await context.account.updateItems(collection, requireKeys(args), data) };
  },
};

const deleteItems: AccountTool = {
  name: 'delete_items',
  title: 'Delete items',
  description: 'Deletes items of a collection with the rights of the user. This can not be undone, so ask the user before deleting.',
  inputSchema: { type: 'object', properties: { collection: COLLECTION_PROPERTY, keys: KEYS_PROPERTY }, required: ['collection', 'keys'], additionalProperties: false },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  run: async (args, context) => {
    const collection = requireCollection(args);
    const keys = requireKeys(args);
    AiConnectWriteGuard.assertWritable(collection, 'delete');
    return { collection, deleted: await context.account.deleteItems(collection, keys) };
  },
};

export const AI_CONNECT_ACCOUNT_TOOLS: readonly AiConnectTool[] = [getMyAccount, listCollections, describeCollection, readItems, createItems, updateItems, deleteItems];
