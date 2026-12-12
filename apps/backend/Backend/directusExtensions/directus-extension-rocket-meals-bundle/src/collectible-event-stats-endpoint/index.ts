/**
 * collectible-event-stats-endpoint – the public numbers of one collectible event.
 *
 * `GET /collectible-event-stats/<eventId>` answers `{ data: { event, participants, collected_items } }`
 * (`CollectibleEventPublicStats`): how many take part and how many items they found together. The
 * app shows them on the event screen and on the event monitor and asks every 10 seconds.
 *
 * Users may only read their own row of `collectible_event_participants`, so the sum needs the
 * server: the event is read with the permissions of the requester (whoever may not see the event
 * gets 404), the participants with admin rights. Only the two totals leave the server, nothing about
 * a single participant. The answer is cached for a few seconds per event, so many open screens make
 * one database request.
 */

import { defineEndpoint } from '@directus/extensions-sdk';
import { Accountability } from '@directus/types';
import { CollectibleEventStatsHelper, CollectionNames, type CollectibleEventPublicStats } from 'repo-depkit-common';
import { ApiContext } from '../helpers/ApiContext';

const CACHE_MS = 5_000;

class CollectibleEventStatsCache {
  static readonly entries = new Map<string, { expiresAt: number; stats: Promise<CollectibleEventPublicStats> }>();
}

export default defineEndpoint({
  id: CollectibleEventStatsHelper.ENDPOINT_ID,
  handler: (router, apiContext: ApiContext) => {
    router.get('/:eventId', async (req: any, res: any) => {
      const eventId = typeof req.params?.eventId === 'string' ? req.params.eventId.trim() : '';
      if (!eventId) {
        return res.status(400).json({ error: 'The event id is required.' });
      }

      try {
        const { ItemsService } = apiContext.services;
        const schema = await apiContext.getSchema();
        // Readable for the requester? Throws (403) when not – answered as 404 below.
        const eventsService = new ItemsService(CollectionNames.COLLECTIBLE_EVENTS, {
          accountability: (req?.accountability as Accountability | undefined) ?? null,
          knex: apiContext.database,
          schema,
        });
        const event = await eventsService.readOne(eventId, { fields: ['id'] });
        if (!event) {
          return res.status(404).json({ error: 'Collectible event not found.' });
        }

        const now = Date.now();
        const cached = CollectibleEventStatsCache.entries.get(eventId);
        if (cached && cached.expiresAt > now) {
          return res.json({ data: await cached.stats });
        }

        const stats = (async (): Promise<CollectibleEventPublicStats> => {
          const participantsService = new ItemsService(CollectionNames.COLLECTIBLE_EVENT_PARTICIPANTS, {
            accountability: null,
            knex: apiContext.database,
            schema,
          });
          const rows = (await participantsService.readByQuery({
            fields: ['points'],
            filter: { collectible_event: { _eq: eventId } },
            limit: -1,
          })) as { points?: unknown }[];
          return {
            event: eventId,
            participants: rows.length,
            collected_items: CollectibleEventStatsHelper.sumPoints(rows.map(row => row.points)),
          };
        })();
        CollectibleEventStatsCache.entries.set(eventId, { expiresAt: now + CACHE_MS, stats });
        stats.catch(() => CollectibleEventStatsCache.entries.delete(eventId));

        res.set('Cache-Control', 'public, max-age=5');
        return res.json({ data: await stats });
      } catch (error: any) {
        const status = Number(error?.status);
        if (status === 403 || status === 404) {
          return res.status(404).json({ error: 'Collectible event not found.' });
        }
        console.error(CollectibleEventStatsHelper.ENDPOINT_ID + ': could not read the stats', error);
        return res.status(500).json({ error: 'Could not read the stats.' });
      }
    });
  },
});
