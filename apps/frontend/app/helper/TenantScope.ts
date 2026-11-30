import { DatabaseTypes } from 'repo-depkit-common';
import { getCustomerConfig, type CustomerConfig } from '@/config';

type TenantFilterQuery = { filter?: Record<string, any> | null; [key: string]: unknown };

/** Fields of app_settings that replace the project name, logo and color of the Directus settings. */
const APP_APPEARANCE_FIELDS = ['project_name', 'project_descriptor', 'project_logo', 'project_color'] as const;

/** Fields of app_settings that always belong to the whole server, a tenant row never overrides them. */
const SERVER_ONLY_APP_SETTINGS_FIELDS = new Set(['id', 'tenant', 'maintenance_start', 'maintenance_end', 'maintenance_message', 'maintenance_settings', 'user_created', 'user_updated', 'date_created', 'date_updated']);

type AppSettingsRow = Partial<DatabaseTypes.AppSettings> & Record<string, unknown>;

/**
 * Several tenants (e.g. Studierendenwerke) can share one backend. A customer config with a
 * `backendTenantAlias` (e.g. Darmstadt under /rocket-meals/darmstadt) only loads the items of
 * its tenant and uses the app settings row of its tenant (name, logo, color and every other
 * setting that is set there) on top of the app settings of the server.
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

	/** Alias of the tenant of an app_settings row (tenant loaded as object with alias), or null. */
	private static getTenantAliasOfRow(row: AppSettingsRow): string | null {
		const tenant = row.tenant;
		return typeof tenant === 'object' && tenant !== null ? ((tenant as { alias?: string }).alias ?? null) : null;
	}

	/**
	 * app_settings used to be a singleton, since tenants it has one row for the server (without
	 * tenant) and one row per tenant. Returns the settings of the server with every field the row
	 * of the tenant sets on top. Empty fields (null, empty translation lists) and the server wide
	 * fields (maintenance window) keep the value of the server. A singleton answer (object) of a
	 * server without tenants is returned as it is.
	 */
	static mergeAppSettings(data: AppSettingsRow | AppSettingsRow[] | null | undefined, alias: string | null = TenantScope.alias): AppSettingsRow | null {
		if (!data) {
			return null;
		}
		if (!Array.isArray(data)) {
			return data;
		}
		const serverRow = data.find((row) => !row.tenant) ?? null;
		const tenantRow = alias ? data.find((row) => TenantScope.getTenantAliasOfRow(row) === alias) : undefined;
		if (!tenantRow) {
			return serverRow;
		}
		const merged: AppSettingsRow = { ...(serverRow ?? {}) };
		for (const [field, value] of Object.entries(tenantRow)) {
			const isEmpty = value === null || value === undefined || (Array.isArray(value) && value.length === 0);
			if (!isEmpty && !SERVER_ONLY_APP_SETTINGS_FIELDS.has(field)) {
				merged[field] = value;
			}
		}
		return merged;
	}

	/**
	 * Returns the server info with the name, logo and color from the app settings (of the
	 * tenant) in `info.project`, where the whole app reads them from. Empty fields keep the
	 * value of the Directus settings.
	 */
	static applyAppearanceToServerInfo<T extends { info?: { project?: Record<string, any> | null } | null }>(serverInfo: T, appSettings: AppSettingsRow | null | undefined): T {
		if (!appSettings || !serverInfo?.info) {
			return serverInfo;
		}
		const project: Record<string, any> = { ...(serverInfo.info.project ?? {}) };
		for (const field of APP_APPEARANCE_FIELDS) {
			const value = appSettings[field];
			const id = typeof value === 'object' && value !== null ? (value as { id?: string }).id : value;
			if (id !== null && id !== undefined && id !== '') {
				project[field] = id;
			}
		}
		return { ...serverInfo, info: { ...serverInfo.info, project } };
	}
}
