import { AiConnectMcpHandler } from '../AiConnectMcpHandler';
import { AiConnectDataSource, AiConnectToolContext, formatLocalDate } from '../AiConnectTools';

const dataSource: AiConnectDataSource = {
  getProfile: async (profileId) =>
    profileId === 'profile-1'
      ? {
          canteen: 'canteen-1',
          price_group: 'employee',
          language: 'en-US',
          markings: [
            { markings_id: 'gluten', like: null, dislike: true },
            { markings_id: 'vegan', like: true, dislike: null },
          ],
        }
      : null,
  getCanteens: async () => [
    { id: 'canteen-1', alias: 'Mensa Westerberg' },
    { id: 'canteen-2', alias: 'Mensa Schlossgarten' },
  ],
  getMarkings: async () => [
    { id: 'gluten', alias: 'Gluten', short_code: 'A', translations: [{ languages_code: 'de-DE', name: 'Glutenhaltiges Getreide' }, { languages_code: 'en-US', name: 'Gluten' }] },
    { id: 'vegan', alias: 'Vegan', short_code: 'VG', translations: [{ languages_code: 'de-DE', name: 'Vegan' }] },
  ],
  getFoodoffers: async (canteenId, date) =>
    canteenId === 'canteen-1' && date === '2026-12-09'
      ? [
          {
            id: 'offer-1',
            date,
            alias: null,
            price_student: 2.5,
            price_employee: 4.1,
            price_guest: 5.2,
            markings: ['gluten', 'vegan'],
            food: { id: 'food-1', alias: 'Nudeln', image: 'file-1', rating_average: 4.2, rating_amount: 12, translations: [{ languages_code: 'de-DE', name: 'Vegane Nudeln' }, { languages_code: 'en', name: 'Vegan pasta' }] },
          },
        ]
      : [],
  getFoodFeedbacks: async () => [
    { food: { id: 'food-1', alias: 'Nudeln', image: null, rating_average: 4.2, rating_amount: 12, translations: [] }, rating: 5, comment: 'Lecker', date_updated: '2026-12-01T12:00:00Z' },
  ],
};

const context: AiConnectToolContext = {
  profileId: 'profile-1',
  dataSource,
  publicUrl: 'https://test.rocket-meals.de/rocket-meals/api',
  now: new Date(2026, 11, 9, 11, 0, 0),
};

const handler = new AiConnectMcpHandler('1.0.0');

async function call(method: string, params: Record<string, unknown> = {}, ctx: AiConnectToolContext = context) {
  const result = await handler.handle({ jsonrpc: '2.0', id: 1, method, params }, ctx);
  expect(result.status).toBe(200);
  return result.body as any;
}

async function callTool(name: string, args: Record<string, unknown> = {}, ctx: AiConnectToolContext = context) {
  return (await call('tools/call', { name, arguments: args }, ctx)).result;
}

describe('AiConnectMcpHandler', () => {
  it('initializes with a supported protocol version', async () => {
    const response = await call('initialize', { protocolVersion: '2025-06-18' });
    expect(response.result.protocolVersion).toBe('2025-06-18');
    expect(response.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect((await call('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe('2025-11-25');
  });

  it('answers notifications and client responses with 202 and no body', async () => {
    expect(await handler.handle({ jsonrpc: '2.0', method: 'notifications/initialized' }, context)).toEqual({ status: 202, body: null });
    expect(await handler.handle({ jsonrpc: '2.0', id: 5, result: {} }, context)).toEqual({ status: 202, body: null });
  });

  it('rejects batches, garbage and unknown methods', async () => {
    expect((await handler.handle([], context)).status).toBe(400);
    expect((await handler.handle('x', context)).status).toBe(400);
    expect((await call('resources/list')).error.code).toBe(-32601);
    expect((await call('tools/call', { name: 'drop_database' })).error.code).toBe(-32602);
  });

  it('lists only read-only tools', async () => {
    const tools = (await call('tools/list')).result.tools;
    expect(tools.map((tool: any) => tool.name)).toEqual(['get_my_preferences', 'get_menu', 'list_canteens', 'list_markings', 'get_my_food_ratings']);
    expect(tools.every((tool: any) => tool.annotations.readOnlyHint === true)).toBe(true);
  });

  it('returns the preferences in the language of the user', async () => {
    const result = await callTool('get_my_preferences');
    expect(result.isError).toBe(false);
    expect(result.structuredContent).toEqual({
      canteen: { canteen_id: 'canteen-1', name: 'Mensa Westerberg' },
      price_group: 'employee',
      language: 'en-US',
      avoided_markings: ['Gluten'],
      liked_markings: ['Vegan'],
    });
    expect(JSON.parse(result.content[0].text)).toEqual(result.structuredContent);
  });

  it('returns todays menu with the price of the price group and the avoided markings', async () => {
    const menu = (await callTool('get_menu')).structuredContent;
    expect(menu.date).toBe('2026-12-09');
    expect(menu.offers).toHaveLength(1);
    expect(menu.offers[0]).toMatchObject({
      foodoffer_id: 'offer-1',
      food_id: 'food-1',
      name: 'Vegan pasta',
      price: 4.1,
      prices: { student: 2.5, employee: 4.1, guest: 5.2 },
      markings: ['Gluten', 'Vegan'],
      contains_avoided_markings: ['Gluten'],
      contains_liked_markings: ['Vegan'],
      image_url: 'https://test.rocket-meals.de/rocket-meals/api/assets/file-1?width=512',
    });
  });

  it('reports fixable mistakes as tool errors', async () => {
    expect((await callTool('get_menu', { date: '09.12.2026' })).isError).toBe(true);
    expect((await callTool('get_menu', { canteen_id: 'nope' })).isError).toBe(true);
    expect((await callTool('get_menu', { canteen_id: 'canteen-2' })).structuredContent.offers).toEqual([]);
    expect((await callTool('get_my_preferences', {}, { ...context, profileId: 'gone' })).isError).toBe(true);
  });

  it('returns the own ratings', async () => {
    const ratings = (await callTool('get_my_food_ratings')).structuredContent.ratings;
    expect(ratings).toEqual([expect.objectContaining({ food_id: 'food-1', name: 'Nudeln', my_rating: 5, my_comment: 'Lecker' })]);
  });

  it('formats the local date', () => {
    expect(formatLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});
