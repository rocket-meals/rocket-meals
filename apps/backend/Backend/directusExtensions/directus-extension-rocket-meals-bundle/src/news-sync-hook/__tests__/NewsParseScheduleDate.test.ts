import { describe, expect, it } from '@jest/globals';
import { DatabaseTypes } from 'repo-depkit-common';
import { WorkflowRunContext } from '../../helpers/WorkflowRunContext';
import { NewsParserInterface, NewsTypeForParser } from '../NewsParserInterface';
import { NewsParseSchedule } from '../NewsParseSchedule';

async function getUpdate(item: Partial<DatabaseTypes.News>, date: string | null | undefined): Promise<Partial<DatabaseTypes.News>> {
  const updates: Partial<DatabaseTypes.News>[] = [];
  const newsHelper = { updateOne: async (_id: string, update: Partial<DatabaseTypes.News>) => updates.push(update) };
  const context = { myDatabaseHelper: { getNewsHelper: () => newsHelper } } as unknown as WorkflowRunContext;
  const schedule = new NewsParseSchedule(context, {} as NewsParserInterface);
  await schedule.updateOtherFields({ id: '1', ...item } as DatabaseTypes.News, { basicNews: { alias: 'News', date }, translations: {} } as unknown as NewsTypeForParser);
  return updates[0]!;
}

describe('NewsParseSchedule: date of a news', () => {
  it('takes the date of the source', async () => {
    expect((await getUpdate({ date: '2026-01-01' }, '2026-12-22')).date).toBe('2026-12-22');
  });

  it.each([null, undefined])('keeps the stored date when the source has none (%s)', async date => {
    expect(await getUpdate({ date: '2026-01-01' }, date)).not.toHaveProperty('date');
  });

  it('uses the day the news was found when there is no date at all', async () => {
    expect((await getUpdate({ date_created: '2026-12-03' }, null)).date).toBe('2026-12-03');
    expect((await getUpdate({}, null)).date).toBeTruthy();
  });
});
