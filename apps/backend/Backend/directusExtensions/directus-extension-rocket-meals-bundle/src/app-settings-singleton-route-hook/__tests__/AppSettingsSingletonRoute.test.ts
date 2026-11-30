import { describe, expect, it } from '@jest/globals';
import { AppSettingsSingletonRoute } from '../AppSettingsSingletonRoute';

describe('AppSettingsSingletonRoute', () => {
  it('treats requests without list parameters as singleton reads', () => {
    expect(AppSettingsSingletonRoute.isSingletonRead({})).toBe(true);
    expect(AppSettingsSingletonRoute.isSingletonRead({ fields: '*,translations.*' })).toBe(true);
    expect(AppSettingsSingletonRoute.isSingletonRead({ fields: '*', limit: '-1' })).toBe(false);
    expect(AppSettingsSingletonRoute.isSingletonRead({ filter: '{"tenant":{"alias":{"_eq":"darmstadt"}}}' })).toBe(false);
    expect(AppSettingsSingletonRoute.isSingletonRead({ sort: 'id', page: '1', meta: '*' })).toBe(false);
  });

  it('treats a single object as singleton update, batches go on to Directus', () => {
    expect(AppSettingsSingletonRoute.isSingletonUpdate({}, { maintenance_start: null })).toBe(true);
    expect(AppSettingsSingletonRoute.isSingletonUpdate({}, { keys: [1, 2], data: { housing_enabled: true } })).toBe(false);
    expect(AppSettingsSingletonRoute.isSingletonUpdate({}, { query: { filter: {} }, data: {} })).toBe(false);
    expect(AppSettingsSingletonRoute.isSingletonUpdate({}, [{ id: 1 }])).toBe(false);
    expect(AppSettingsSingletonRoute.isSingletonUpdate({ limit: '1' }, { housing_enabled: true })).toBe(false);
  });

  it('only steps in once app_settings is a collection with tenant field', () => {
    expect(AppSettingsSingletonRoute.isTenantCollection({ collections: { app_settings: { singleton: false, fields: { tenant: {} } } } })).toBe(true);
    expect(AppSettingsSingletonRoute.isTenantCollection({ collections: { app_settings: { singleton: true, fields: { tenant: {} } } } })).toBe(false);
    expect(AppSettingsSingletonRoute.isTenantCollection({ collections: { app_settings: { singleton: false, fields: {} } } })).toBe(false);
  });

  it('reads the row of the server with the fields of the request', () => {
    expect(AppSettingsSingletonRoute.buildServerRowQuery({ fields: ['*', 'translations.*'], limit: -1, sort: ['id'] })).toEqual({
      fields: ['*', 'translations.*'],
      filter: { tenant: { _null: true } },
      limit: 1,
    });
  });
});
