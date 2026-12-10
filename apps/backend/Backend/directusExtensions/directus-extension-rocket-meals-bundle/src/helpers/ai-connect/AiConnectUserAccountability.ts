import type { Accountability } from '@directus/types';
import type { Knex } from 'knex';
import { CollectionNames } from 'repo-depkit-common';

/**
 * Accountability eines Nutzers für ein Token von `ai-connect`, genau wie Directus sie für ein statisches
 * Token baut (`getAccountabilityForToken`): Rolle, Kette der Eltern-Rollen und `admin` bzw. `app` aus den
 * Policies an Rollen und Nutzer. Directus prüft damit jede Anfrage des Assistenten gegen dieselben Policies
 * wie die Anfragen der App.
 *
 * Directus exportiert diese Funktionen nicht für Extensions, deshalb hier nachgebaut. Policies mit IP
 * Einschränkung (`ip_access`) zählen für `admin` und `app` nicht (sicherer Standard, wir nutzen keine).
 */

const MAX_ROLE_DEPTH = 50;

type AccessRow = { admin_access?: unknown; app_access?: unknown; ip_access?: unknown };

function toBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function hasIpRestriction(value: unknown): boolean {
  if (Array.isArray(value)) {
    return value.length > 0;
  }
  return typeof value === 'string' && value.trim().length > 0;
}

export class AiConnectUserAccountability {
  /** Die Rollen von der obersten Eltern-Rolle bis zur Rolle des Nutzers, wie `fetchRolesTree` in Directus. */
  static async fetchRolesTree(database: Knex, start: string | null): Promise<string[]> {
    const roles: string[] = [];
    const state = { parent: start, depth: 0 };
    while (state.parent && state.depth < MAX_ROLE_DEPTH) {
      const role = await database.select('id', 'parent').from(CollectionNames.DIRECTUS_ROLES).where({ id: state.parent }).first();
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

  /** Accountability des Nutzers, `null` wenn es ihn nicht gibt oder er nicht aktiv ist. */
  static async build(database: Knex, userId: string, base: Partial<Accountability>): Promise<Accountability | null> {
    const user = await database.select('id', 'role', 'status').from(CollectionNames.DIRECTUS_USERS).where({ id: userId }).first();
    if (!user || user.status !== 'active') {
      return null;
    }
    const roles = await AiConnectUserAccountability.fetchRolesTree(database, user.role ?? null);
    const policies = CollectionNames.DIRECTUS_POLICIES;
    const access = CollectionNames.DIRECTUS_ACCESS;
    const rows: AccessRow[] = await database
      .select(policies + '.admin_access', policies + '.app_access', policies + '.ip_access')
      .from(access)
      .leftJoin(policies, policies + '.id', access + '.policy')
      .where(query => {
        query.where(access + '.user', '=', userId);
        if (roles.length > 0) {
          query.orWhereIn(access + '.role', roles);
        }
      });
    const { admin, app } = AiConnectUserAccountability.readGlobalAccess(rows);
    return { ...base, user: user.id, role: user.role ?? null, roles, admin, app } as Accountability;
  }
}
