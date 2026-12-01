import { describe, expect, it } from '@jest/globals';
import { FeatureWishStatus } from 'repo-depkit-common';
import { FeatureWishModuleActions } from '../FeatureWishModuleActions';
import { FeatureWishSummaryExportFormat, FeatureWishSummaryHelper, type FeatureWishSummaryHeaders } from '../FeatureWishSummaryHelper';

const headers: FeatureWishSummaryHeaders = { rank: 'Platz', title: 'Titel', description: 'Beschreibung', likes: 'Likes', progress: 'Fortschritt', date_created: 'Eingereicht am' };
const format = { progressLabel: (progress: string | null | undefined) => progress ?? '', date: (iso: string | null | undefined) => iso ?? '' };

const wishes = [
  { id: 'a', title: 'Dunkler Modus', description: 'Bitte "dunkel"', likes_amount: 3, date_created: '2026-11-01T10:00:00Z', progress: 'planned' },
  { id: 'b', title: 'Mensa Karte', description: null, likes_amount: 10, date_created: '2026-10-01T10:00:00Z', progress: null },
  { id: 'c', title: 'Allergene', description: 'Mehr Infos, bitte', likes_amount: 3, date_created: '2026-11-20T10:00:00Z', progress: null },
];

describe('FeatureWishSummaryHelper', () => {
  it('only loads published wishes, most likes first', () => {
    const query = FeatureWishSummaryHelper.buildSummaryQuery();
    expect(JSON.parse(query.filter)).toEqual({ status: { _eq: FeatureWishStatus.PUBLISHED } });
    expect(query.sort).toBe('-likes_amount,-date_created');
    expect(query.limit).toBe(-1);
  });

  it('ranks by likes, ties newest first', () => {
    const rows = FeatureWishSummaryHelper.buildRows(wishes, format);
    expect(rows.map(row => [row.rank, row.title, row.likes])).toEqual([
      [1, 'Mensa Karte', 10],
      [2, 'Allergene', 3],
      [3, 'Dunkler Modus', 3],
    ]);
  });

  it('writes CSV with quoted values and a byte order mark', () => {
    const csv = FeatureWishSummaryHelper.toCsv(headers, FeatureWishSummaryHelper.buildRows(wishes, format));
    expect(csv.startsWith('﻿"Platz","Titel"')).toBe(true);
    expect(csv).toContain('"3","Dunkler Modus","Bitte ""dunkel""","3","planned"');
    expect(csv).toContain('"2","Allergene","Mehr Infos, bitte"');
  });

  it('writes JSON rows', () => {
    const json = JSON.parse(FeatureWishSummaryHelper.toJson(FeatureWishSummaryHelper.buildRows(wishes, format)));
    expect(json[0]).toEqual({ rank: 1, title: 'Mensa Karte', description: '', likes: 10, progress: '', date_created: '2026-10-01T10:00:00Z' });
  });

  it('writes an xlsx zip with the sheet and the escaped values', () => {
    const xlsx = FeatureWishSummaryHelper.toXlsx(headers, FeatureWishSummaryHelper.buildRows([{ ...wishes[0]!, title: 'A & B <c>' }], format), 'Zusammenfassung');
    expect(Array.from(xlsx.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]);
    const text = new TextDecoder().decode(xlsx);
    expect(text).toContain('xl/worksheets/sheet1.xml');
    expect(text).toContain('A &amp; B &lt;c&gt;');
    expect(text).toContain('<sheet name="Zusammenfassung"');
  });

  it('computes the standard CRC-32', () => {
    expect(FeatureWishSummaryHelper.crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('names the export files by day', () => {
    expect(FeatureWishSummaryHelper.getFileName(FeatureWishSummaryExportFormat.XLSX, new Date(2026, 11, 1))).toBe('feature-wishes-summary-2026-12-01.xlsx');
  });
});

describe('FeatureWishModuleActions.deleteAll', () => {
  it('deletes every row in one request and then the chats', async () => {
    const calls: { url: string; data: unknown }[] = [];
    const api = {
      get: async () => ({ data: { data: [] } }),
      delete: async (url: string, config?: { data?: unknown }) => {
        calls.push({ url, data: config?.data });
        return {};
      },
    };
    const rows = [
      { id: 'w1', status: FeatureWishStatus.PUBLISHED, chat: 'chat-1' },
      { id: 'l1', status: FeatureWishStatus.LIKE, chat: null },
      { id: 'd1', status: FeatureWishStatus.MERGED, chat: null },
    ];
    expect(FeatureWishModuleActions.countWishes(rows)).toBe(2);
    expect(await FeatureWishModuleActions.deleteAll(api, rows)).toBe(3);
    expect(calls[0]).toEqual({ url: '/items/feature_whishes', data: ['w1', 'l1', 'd1'] });
    expect(calls.map(call => call.url)).toContain('/items/chats');
  });

  it('throws when the rows could not be deleted', async () => {
    const api = {
      get: async () => ({ data: { data: [] } }),
      delete: async () => {
        throw new Error('forbidden');
      },
    };
    await expect(FeatureWishModuleActions.deleteAll(api, [{ id: 'w1', status: FeatureWishStatus.PUBLISHED }])).rejects.toThrow();
  });
});
