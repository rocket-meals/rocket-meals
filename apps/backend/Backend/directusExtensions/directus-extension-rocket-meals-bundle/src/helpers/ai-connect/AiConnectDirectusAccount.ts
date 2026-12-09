import type { Accountability, PrimaryKey, Query, SchemaOverview } from '@directus/types';
import type { Knex } from 'knex';
import { ApiContext } from '../ApiContext';
import { AiConnectAccountDataSource, AiConnectCollectionInfo, AiConnectFieldInfo, AiConnectItemQuery } from './AiConnectAccountTools';

/**
 * `ai-connect` im Namen des Nutzers: Accountability bauen und die Services von Directus damit nutzen.
 *
 * Die Accountability entsteht genau wie in Directus für ein statisches Token
 * (`getAccountabilityForToken`): Rolle des Nutzers, die Kette der Eltern-Rollen und `admin` bzw. `app`
 * aus den Policies an Rollen und Nutzer. Damit prüft Directus jede Anfrage des Assistenten gegen
 * dieselben Policies wie die Anfragen der App.
 *
 * Unterschied: Die Accountability hat keine IP. Policies mit IP Einschränkung (`ip_access`) zählen
 * hier deshalb nicht für `admin` und `app` (sicherer Standard, wir nutzen keine).
 */

const MAX_ROLE_DEPTH = 50;

type AccessRow = { policy?: unknown; admin_access?: unknown; app_access?: unknown; ip_access?: unknown };

export type AiConnectUserAccess = { accountability: Accountability; permissions: AiConnectPermissionMap };

function toBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function hasIpRestriction(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return typeof value === 'string' && value.trim().length > 0;
}

export type AiConnectPermissionRow = { collection?: unknown; action?: unknown; fields?: unknown };

const ALL_FIELDS = '*';

function parseFields(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string');
  }
  if (typeof value !== 'string' || value.length === 0) {
    return [];
  }
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try {
      return parseFields(JSON.parse(trimmed));
    } catch {
      return [];
    }
  }
  return trimmed
    .split(',')
    .map(entry => entry.trim())
    .filter(entry => entry.length > 0);
}

/**
 * Welche Collections und Felder der Nutzer pro Aktion darf, aus `directus_permissions` seiner Policies.
 * Nur für die Übersicht der Werkzeuge (`list_collections`, `describe_collection`): Die eigentliche
 * Prüfung beim Lesen und Schreiben macht Directus selbst, mit Filtern pro Zeile.
 */
export class AiConnectPermissionMap {
  private constructor(
    readonly admin: boolean,
    private readonly byCollection: Map<string, Map<string, Set<string>>>
  ) {}

  static fromRows(admin: boolean, rows: AiConnectPermissionRow[]): AiConnectPermissionMap {
    const byCollection = new Map<string, Map<string, Set<string>>>();
    rows.forEach(row => {
      if (typeof row.collection !== 'string' || typeof row.action !== 'string') {
        return;
      }
      const actions = byCollection.get(row.collection) ?? new Map<string, Set<string>>();
      const fields = actions.get(row.action) ?? new Set<string>();
      parseFields(row.fields).forEach(field => fields.add(field));
      actions.set(row.action, fields);
      byCollection.set(row.collection, actions);
    });
    return new AiConnectPermissionMap(admin, byCollection);
  }

  /** Aktionen (`create`, `read`, `update`, `delete`), die der Nutzer in der Collection hat. */
  actions(collection: string): string[] {
    if (this.admin) {
      return ['create', 'read', 'update', 'delete'];
    }
    return ['create', 'read', 'update', 'delete'].filter(action => this.byCollection.get(collection)?.has(action) === true);
  }

  /** Ob der Nutzer das Feld bei der Aktion sehen bzw. setzen darf. */
  allowsField(collection: string, action: string, field: string): boolean {
    if (this.admin) {
      return true;
    }
    const fields = this.byCollection.get(collection)?.get(action);
    return fields !== undefined && (fields.has(ALL_FIELDS) || fields.has(field));
  }
}

export class AiConnectUserAccountability {
  /** Die Rollen von der obersten Eltern-Rolle bis zur Rolle des Nutzers, wie `fetchRolesTree` in Directus. */
  static async fetchRolesTree(database: Knex, start: string | null): Promise<string[]> {
    const roles: string[] = [];
    const state = { parent: start, depth: 0 };
    while (state.parent && state.depth < MAX_ROLE_DEPTH) {
      const role = await database.select('id', 'parent').from('directus_roles').where({ id: state.parent }).first();
      if (!role || roles.includes(role.id)) {
        break;
      }
      roles.push(role.id);
      state.parent = role.parent ?? null;
      state.depth += 1;
    }
    return roles.reverse();
  }

  static readGlobalAccess(rows: AccessRow[]): { admin: boolean; app: boolean } {
    const usable = rows.filter(row => !hasIpRestriction(row.ip_access));
    const admin = usable.some(row => toBoolean(row.admin_access));
    return { admin, app: admin || usable.some(row => toBoolean(row.app_access)) };
  }

  /** Accountability und Rechte des Nutzers, `null` wenn es ihn nicht gibt oder er nicht aktiv ist. */
  static async build(database: Knex, userId: string): Promise<AiConnectUserAccess | null> {
    const user = await database.select('id', 'role', 'status').from('directus_users').where({ id: userId }).first();
    if (!user || user.status !== 'active') {
      return null;
    }
    const roles = await AiConnectUserAccountability.fetchRolesTree(database, user.role ?? null);
    const rows: AccessRow[] = await database
      .select('directus_access.policy', 'directus_policies.admin_access', 'directus_policies.app_access', 'directus_policies.ip_access')
      .from('directus_access')
      .leftJoin('directus_policies', 'directus_policies.id', 'directus_access.policy')
      .where(query => {
        query.where('directus_access.user', '=', userId);
        if (roles.length > 0) {
          query.orWhereIn('directus_access.role', roles);
        }
      });
    const { admin, app } = AiConnectUserAccountability.readGlobalAccess(rows);
    const policyIds = rows
      .filter(row => !hasIpRestriction(row.ip_access))
      .map(row => row.policy)
      .filter((policy): policy is string => typeof policy === 'string');
    const permissionRows: AiConnectPermissionRow[] = policyIds.length > 0 ? await database.select('collection', 'action', 'fields').from('directus_permissions').whereIn('policy', policyIds) : [];
    return {
      accountability: { user: user.id, role: user.role ?? null, roles, admin, app, ip: null } as Accountability,
      permissions: AiConnectPermissionMap.fromRows(admin, permissionRows),
    };
  }
}

function toPrimaryKeys(keys: (string | number)[]): PrimaryKey[] {
  return keys as PrimaryKey[];
}

export class AiConnectDirectusAccountDataSource implements AiConnectAccountDataSource {
  private schemaPromise: Promise<SchemaOverview> | null = null;
  private readonly accountability: Accountability;
  private readonly permissions: AiConnectPermissionMap;

  constructor(
    private readonly apiContext: ApiContext,
    readonly userId: string,
    access: AiConnectUserAccess
  ) {
    this.accountability = access.accountability;
    this.permissions = access.permissions;
  }

  /** Gleiche Meldung wie Directus, damit unbekannte und verbotene Collections nicht unterscheidbar sind. */
  static forbidden(collection: string): Error {
    return Object.assign(new Error('You do not have permission to access collection "' + collection + '" or it does not exist.'), { status: 403, code: 'FORBIDDEN' });
  }

  private getSchema(): Promise<SchemaOverview> {
    this.schemaPromise = this.schemaPromise ?? this.apiContext.getSchema();
    return this.schemaPromise;
  }

  private async options() {
    return { schema: await this.getSchema(), accountability: this.accountability, knex: this.apiContext.database };
  }

  private async itemsService(collection: string) {
    const schema = await this.getSchema();
    if (!schema.collections[collection]) {
      throw AiConnectDirectusAccountDataSource.forbidden(collection);
    }
    const options = await this.options();
    // Systemcollections über ihren eigenen Service, wie die REST API von Directus (Prüfungen, Hooks).
    if (collection === 'directus_users') {
      return new this.apiContext.services.UsersService(options);
    }
    if (collection === 'directus_files') {
      return new this.apiContext.services.FilesService(options);
    }
    return new this.apiContext.services.ItemsService(collection, options);
  }

  async listCollections(): Promise<AiConnectCollectionInfo[]> {
    const schema = await this.getSchema();
    return Object.values(schema.collections)
      .map(collection => ({ collection: collection.collection, note: collection.note ?? null, singleton: collection.singleton === true, actions: this.permissions.actions(collection.collection) }))
      .filter(entry => entry.actions.length > 0)
      .sort((a, b) => a.collection.localeCompare(b.collection));
  }

  async describeCollection(collection: string): Promise<AiConnectFieldInfo[]> {
    const schema = await this.getSchema();
    const info = schema.collections[collection];
    if (!info || !this.permissions.actions(collection).includes('read')) {
      throw AiConnectDirectusAccountDataSource.forbidden(collection);
    }
    return Object.values(info.fields)
      .filter(field => this.permissions.allowsField(collection, 'read', field.field))
      .map(field => {
        const manyToOne = schema.relations.find(relation => relation.collection === collection && relation.field === field.field);
        const oneToMany = schema.relations.find(relation => relation.related_collection === collection && relation.meta?.one_field === field.field);
        return {
          field: field.field,
          type: field.type ?? null,
          nullable: field.nullable !== false,
          primary_key: info.primary === field.field,
          writable: this.permissions.allowsField(collection, 'update', field.field) || this.permissions.allowsField(collection, 'create', field.field),
          note: field.note ?? null,
          related_collection: manyToOne?.related_collection ?? oneToMany?.collection ?? null,
        };
      });
  }

  async readItems(collection: string, query: AiConnectItemQuery): Promise<unknown[]> {
    return (await this.itemsService(collection)).readByQuery(query as Query);
  }

  async readSingleton(collection: string, query: AiConnectItemQuery): Promise<unknown> {
    return (await this.itemsService(collection)).readSingleton(query as Query);
  }

  async createItems(collection: string, items: Record<string, unknown>[]): Promise<unknown[]> {
    return (await this.itemsService(collection)).createMany(items);
  }

  async updateItems(collection: string, keys: (string | number)[], data: Record<string, unknown>): Promise<unknown[]> {
    return (await this.itemsService(collection)).updateMany(toPrimaryKeys(keys), data);
  }

  async updateSingleton(collection: string, data: Record<string, unknown>): Promise<unknown> {
    return (await this.itemsService(collection)).upsertSingleton(data);
  }

  async deleteItems(collection: string, keys: (string | number)[]): Promise<unknown[]> {
    return (await this.itemsService(collection)).deleteMany(toPrimaryKeys(keys));
  }
}
