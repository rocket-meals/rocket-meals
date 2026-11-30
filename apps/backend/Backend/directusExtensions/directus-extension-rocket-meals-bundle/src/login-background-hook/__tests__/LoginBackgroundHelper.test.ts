import { describe, expect, it } from '@jest/globals';
import { LoginBackgroundHelper } from '../LoginBackgroundHelper';

const stadtmitte = { id: 'stadtmitte', sort: null, date_created: '2026-11-29T10:00:00Z', building_image: 'img-stadtmitte' };
const lichtwiese = { id: 'lichtwiese', sort: null, date_created: '2026-11-29T10:00:01Z', building_image: 'img-lichtwiese' };
const ohneFoto = { id: 'bistro', sort: null, date_created: '2026-11-29T09:00:00Z', building_image: null };

describe('LoginBackgroundHelper', () => {
  it('takes the canteen most users chose', () => {
    expect(LoginBackgroundHelper.pickCanteen([stadtmitte, lichtwiese], { stadtmitte: 3, lichtwiese: 10 })?.id).toBe('lichtwiese');
  });

  it('without users the first canteen by sort, then by creation', () => {
    expect(LoginBackgroundHelper.pickCanteen([lichtwiese, stadtmitte], {})?.id).toBe('stadtmitte');
    expect(LoginBackgroundHelper.pickCanteen([stadtmitte, { ...lichtwiese, sort: 1 }], {})?.id).toBe('lichtwiese');
  });

  it('skips canteens without a photo, also when they have the most users', () => {
    expect(LoginBackgroundHelper.pickCanteen([ohneFoto, stadtmitte], { bistro: 50 })?.id).toBe('stadtmitte');
    expect(LoginBackgroundHelper.pickCanteen([ohneFoto], { bistro: 50 })).toBeNull();
  });
});
