import {describe, expect, it} from '@jest/globals';
import {DatabaseTypes} from 'repo-depkit-common';
import {CollectibleEventTenant} from '../CollectibleEventTenant';

describe('CollectibleEventTenant', () => {
  it('reads the tenant id as id or as loaded relation', () => {
    expect(CollectibleEventTenant.getTenantId({tenant: 'tenant-darmstadt'})).toBe('tenant-darmstadt');
    expect(CollectibleEventTenant.getTenantId({tenant: {id: 'tenant-darmstadt'} as DatabaseTypes.Tenants})).toBe('tenant-darmstadt');
    expect(CollectibleEventTenant.getTenantId({tenant: null})).toBeNull();
    expect(CollectibleEventTenant.getTenantId({})).toBeNull();
  });

  it('only compares events of the same tenant', () => {
    expect(CollectibleEventTenant.getSameTenantFilter('tenant-darmstadt')).toEqual({tenant: {_eq: 'tenant-darmstadt'}});
    expect(CollectibleEventTenant.getSameTenantFilter(null)).toEqual({tenant: {_null: true}});
  });
});
