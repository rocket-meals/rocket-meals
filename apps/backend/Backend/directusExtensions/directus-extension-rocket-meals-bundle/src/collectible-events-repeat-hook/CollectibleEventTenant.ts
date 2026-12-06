import type { Filter } from '@directus/types';
import { DatabaseTypes } from 'repo-depkit-common';

/** Tenant of a collectible event. Events without tenant belong to the server (docs/TENANTS.md). */
export class CollectibleEventTenant {
  /** Id of the tenant of an event (relation loaded as id or as object), null for events of the server. */
  static getTenantId(event: Pick<DatabaseTypes.CollectibleEvents, 'tenant'>): string | null {
    const tenant = event.tenant;
    if (typeof tenant === 'string') {
      return tenant;
    }
    if (typeof tenant === 'object' && tenant !== null) {
      return tenant.id ?? null;
    }
    return null;
  }

  /** Events of different tenants never block each other: the overlap check only looks at the same tenant. */
  static getSameTenantFilter(tenantId: string | null): Filter {
    return tenantId ? { tenant: { _eq: tenantId } } : { tenant: { _null: true } };
  }
}
