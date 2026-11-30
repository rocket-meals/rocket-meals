import { TenantScope } from '@/helper/TenantScope';
import { darmstadtConfig, devConfig } from '@/config';

describe('TenantScope', () => {
	it('takes the tenant alias from the customer config', () => {
		expect(TenantScope.getAliasOfConfig(darmstadtConfig)).toBe('darmstadt');
		expect(TenantScope.getAliasOfConfig(devConfig)).toBeNull();
	});

	it('leaves queries unchanged without a tenant', () => {
		const query = { fields: ['*'], filter: { status: { _eq: 'published' } } };
		expect(TenantScope.applyToQuery('canteens', query, null)).toBe(query);
	});

	it('leaves collections without tenant field unchanged', () => {
		const query = { fields: ['*'] };
		expect(TenantScope.applyToQuery('foodoffers', query, 'darmstadt')).toBe(query);
	});

	it('filters scoped collections by the tenant alias and keeps the existing filter', () => {
		expect(TenantScope.applyToQuery('canteens', { fields: ['*'] }, 'darmstadt')).toEqual({
			fields: ['*'],
			filter: { tenant: { alias: { _eq: 'darmstadt' } } },
		});
		expect(TenantScope.applyToQuery('news', { filter: { status: { _eq: 'published' } } }, 'darmstadt')).toEqual({
			filter: { _and: [{ status: { _eq: 'published' } }, { tenant: { alias: { _eq: 'darmstadt' } } }] },
		});
		expect(TenantScope.applyToQuery('markings', undefined, 'darmstadt')).toEqual({
			filter: { tenant: { alias: { _eq: 'darmstadt' } } },
		});
	});

	it('merges the app settings row of the tenant over the row of the server', () => {
		const serverRow = { id: 1, tenant: null, housing_enabled: true, project_color: null, maintenance_start: '2026-12-01T10:00:00Z', translations: [{ id: 5 }] };
		const tenantRow = { id: 2, tenant: { alias: 'darmstadt' }, housing_enabled: false, project_color: '#71832E', maintenance_start: null, translations: [] };
		const otherRow = { id: 3, tenant: { alias: 'other' }, project_color: '#000000' };
		expect(TenantScope.mergeAppSettings([serverRow, tenantRow, otherRow] as any, 'darmstadt')).toEqual({
			id: 1,
			tenant: null,
			housing_enabled: false,
			project_color: '#71832E',
			maintenance_start: '2026-12-01T10:00:00Z',
			translations: [{ id: 5 }],
		});
		expect(TenantScope.mergeAppSettings([serverRow, tenantRow] as any, null)).toBe(serverRow);
		expect(TenantScope.mergeAppSettings([serverRow] as any, 'darmstadt')).toBe(serverRow);
		// Server without tenants: app_settings is still a singleton
		expect(TenantScope.mergeAppSettings(serverRow as any, 'darmstadt')).toBe(serverRow);
	});

	it('puts the app appearance of the tenant into the server info', () => {
		const serverInfo = { status: 'online', info: { project: { project_name: 'Rocket Meals', project_color: '#FCDE31', project_logo: 'logo-server' } } };
		const result = TenantScope.applyAppearanceToServerInfo(serverInfo, {
			project_name: 'Rocket Meals Darmstadt',
			project_color: '#009BE3',
			project_logo: { id: 'logo-darmstadt' } as any,
			project_descriptor: null,
		});
		expect(result.info.project).toEqual({ project_name: 'Rocket Meals Darmstadt', project_color: '#009BE3', project_logo: 'logo-darmstadt' });
		expect(serverInfo.info.project.project_name).toBe('Rocket Meals');
		expect(TenantScope.applyAppearanceToServerInfo(serverInfo, null)).toBe(serverInfo);
	});
});

describe('getCustomerEnumForConfig with tenants on a shared server', () => {
	it('tells the test app and Darmstadt apart although both use the test server', () => {
		const { getCustomerEnumForConfig, ConfigCustomerEnum } = require('@/config');
		expect(darmstadtConfig.server_url).toBe(devConfig.server_url);
		expect(getCustomerEnumForConfig(darmstadtConfig)).toBe(ConfigCustomerEnum.DARMSTADT);
		expect(getCustomerEnumForConfig(devConfig)).toBe(ConfigCustomerEnum.TEST);
		expect(getCustomerEnumForConfig({ ...darmstadtConfig })).toBe(ConfigCustomerEnum.DARMSTADT);
	});
});
