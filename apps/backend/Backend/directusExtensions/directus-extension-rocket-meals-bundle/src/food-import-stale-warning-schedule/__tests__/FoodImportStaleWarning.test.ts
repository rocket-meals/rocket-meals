import { describe, expect, it } from '@jest/globals';
import { FoodImportStaleWarning } from '../FoodImportStaleWarning';

const now = new Date('2026-12-02T08:00:00.000Z');
const base = {
  now,
  staleAfterDays: 7,
  projectName: 'Studi Futter',
  serverUrl: 'https://example.com',
  furthestFoodofferDate: '2026-12-15',
  lastSuccessfulImportAt: '2026-11-25T16:45:01.152Z',
  warningAlreadySent: false,
};

describe('FoodImportStaleWarning', () => {
  it('sends no mail while new foodoffers arrived within the last days', () => {
    expect(FoodImportStaleWarning.build({ ...base, newestFoodofferCreatedAt: '2026-11-26T08:00:00.000Z' })).toBeNull();
  });

  it('sends a mail when the newest foodoffer is older than the limit', () => {
    const mail = FoodImportStaleWarning.build({ ...base, newestFoodofferCreatedAt: '2026-11-25T07:59:59.000Z' });
    expect(mail).not.toBeNull();
    expect(mail?.subject.startsWith(FoodImportStaleWarning.SUBJECT_PREFIX)).toBe(true);
    expect(mail?.subject).toContain('Studi Futter');
    expect(mail?.markdown_content).toContain('2026-12-15');
    expect(mail?.markdown_content).toContain('https://example.com');
  });

  it('sends only one mail per outage', () => {
    expect(FoodImportStaleWarning.build({ ...base, newestFoodofferCreatedAt: '2026-11-01T00:00:00.000Z', warningAlreadySent: true })).toBeNull();
  });

  it('does not warn on a server without any foodoffers', () => {
    expect(FoodImportStaleWarning.build({ ...base, newestFoodofferCreatedAt: null })).toBeNull();
  });

  it('respects a configured number of days', () => {
    const newest = '2026-11-29T00:00:00.000Z';
    expect(FoodImportStaleWarning.build({ ...base, staleAfterDays: 7, newestFoodofferCreatedAt: newest })).toBeNull();
    expect(FoodImportStaleWarning.build({ ...base, staleAfterDays: 2, newestFoodofferCreatedAt: newest })).not.toBeNull();
  });

  it('falls back to 7 days for missing or invalid env values', () => {
    expect(FoodImportStaleWarning.parseStaleAfterDays(undefined)).toBe(7);
    expect(FoodImportStaleWarning.parseStaleAfterDays('')).toBe(7);
    expect(FoodImportStaleWarning.parseStaleAfterDays('abc')).toBe(7);
    expect(FoodImportStaleWarning.parseStaleAfterDays('0')).toBe(7);
    expect(FoodImportStaleWarning.parseStaleAfterDays('3')).toBe(3);
  });

  it('uses no dashes or semicolons in the mail text', () => {
    const mail = FoodImportStaleWarning.build({ ...base, newestFoodofferCreatedAt: '2026-11-01T00:00:00.000Z' });
    const text = (mail?.subject ?? '') + (mail?.markdown_content ?? '').replace(/^- /gm, '');
    expect(text).not.toMatch(/[–—;]/);
  });
});
