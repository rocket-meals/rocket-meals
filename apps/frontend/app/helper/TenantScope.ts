import { DatabaseTypes } from 'repo-depkit-common';
import { getCustomerConfig, type CustomerConfig } from '@/config';

type TenantFilterQuery = { filter?: Record<string, any> | null; [key: string]: unknown };

type AppAppearanceFields = Pick<DatabaseTypes.AppAppearances, 'project_name' | 'project_descriptor' | 'project_logo' | 'project_color' | 'public_foreground' | 'public_background' | 'public_favicon' | 'public_note'>;

const APP_APPEARANCE_FIELDS: (keyof AppAppearanceFields)[] = ['project_name', 'project_descriptor', 'project_logo', 'project_color', 'public_foreground', 'public_background', 'public_favicon', 'public_note'];

/**
 * Several tenants (e.g. Studierendenwerke) can share one backend. A customer config with a
 * `backendTenantAlias` (e.g. Darmstadt under /rocket-meals/darmstadt) only loads the items of
 * its tenant, and shows the name, logo and color of the tenant's app appearance instead of
 * the ones from the Directus settings.
 *
 * Without an alias nothing changes: all items are loaded, like before tenants existed.
 */
export class TenantScope {
	/** Collections with a "tenant" field. Keep in sync with the backend schema. */
	static readonly SCOPED_COLLECTIONS: ReadonlySet<string> = new Set(['canteens', 'foods', 'markings', 'buildings', 'apartments', 'news', 'forms']);

	private static alias: string | null = TenantScope.getAliasOfConfig(getCustomerConfig());

	static getAliasOfConfig(config: CustomerConfig | undefined | null): string | null {
		const alias = config?.backendTenantAlias?.trim();
		return alias && alias.length > 0 ? alias : null;
	}

	static getAlias(): string | null {
		return TenantScope.alias;
	}

	/** Called whenever the customer config (backend server) is selected. */
	static setFromConfig(config: CustomerConfig | undefined | null): void {
		TenantScope.alias = TenantScope.getAliasOfConfig(config);
	}

	static isScopedCollection(collection: string): boolean {
		return TenantScope.SCOPED_COLLECTIONS.has(collection);
	}

	/**
	 * Adds the tenant filter to a list query of a scoped collection. The filter goes over the
	 * relation (tenant.alias), so the app does not need to know the tenant id first.
	 */
	static applyToQuery<Q extends TenantFilterQuery>(collection: string, query: Q | undefined, alias: string | null = TenantScope.alias): Q | undefined {
		if (!alias || !TenantScope.isScopedCollection(collection)) {
			return query;
		}
		const tenantFilter = { tenant: { alias: { _eq: alias } } };
		const existingFilter = query?.filter;
		const hasExistingFilter = !!existingFilter && Object.keys(existingFilter).length > 0;
		return {
			...(query ?? ({} as Q)),
			filter: hasExistingFilter ? { _and: [existingFilter, tenantFilter] } : tenantFilter,
		};
	}

	/**
	 * Returns the server info with the fields of the tenant's app appearance in
	 * `info.project`, where the whole app reads the project name, logo and color from.
	 * Empty fields of the appearance keep the value of the Directus settings.
	 */
	static applyAppearanceToServerInfo<T extends { info?: { project?: Record<string, any> | null } | null }>(serverInfo: T, appearance: Partial<DatabaseTypes.AppAppearances> | null | undefined): T {
		if (!appearance || !serverInfo?.info) {
			return serverInfo;
		}
		const project: Record<string, any> = { ...(serverInfo.info.project ?? {}) };
		for (const field of APP_APPEARANCE_FIELDS) {
			const value = appearance[field];
			const id = typeof value === 'object' && value !== null ? (value as { id?: string }).id : value;
			if (id !== null && id !== undefined && id !== '') {
				project[field] = id;
			}
		}
		return { ...serverInfo, info: { ...serverInfo.info, project } };
	}
}
