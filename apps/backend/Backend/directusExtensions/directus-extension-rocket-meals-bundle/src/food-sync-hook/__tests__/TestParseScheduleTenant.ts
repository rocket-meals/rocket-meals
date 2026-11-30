import {describe, expect, it} from '@jest/globals';
import {ParseSchedule} from '../ParseSchedule';
import {DatabaseTypes} from 'repo-depkit-common';

function canteen(tenant: DatabaseTypes.Canteens['tenant']): DatabaseTypes.Canteens {
  return {id: 'canteen', tenant} as DatabaseTypes.Canteens;
}

describe('ParseSchedule tenant scope', () => {
  it('the normal import is only responsible for canteens without tenant', () => {
    expect(ParseSchedule.isCanteenOfTenant(canteen(null), null)).toBe(true);
    expect(ParseSchedule.isCanteenOfTenant(canteen(undefined), null)).toBe(true);
    expect(ParseSchedule.isCanteenOfTenant(canteen('tenant-darmstadt'), null)).toBe(false);
  });

  it('a tenant import is only responsible for canteens of its tenant', () => {
    expect(ParseSchedule.isCanteenOfTenant(canteen('tenant-darmstadt'), 'tenant-darmstadt')).toBe(true);
    expect(ParseSchedule.isCanteenOfTenant(canteen({id: 'tenant-darmstadt'} as DatabaseTypes.Tenants), 'tenant-darmstadt')).toBe(true);
    expect(ParseSchedule.isCanteenOfTenant(canteen(null), 'tenant-darmstadt')).toBe(false);
    expect(ParseSchedule.isCanteenOfTenant(canteen('tenant-other'), 'tenant-darmstadt')).toBe(false);
  });
});
