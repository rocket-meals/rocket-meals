import { useEffect, useState } from 'react';
import { customEndpoint } from '@directus/sdk';
import { CollectibleEventStatsHelper, type CollectibleEventPublicStats } from 'repo-depkit-common';
import { ServerAPI } from '@/redux/actions/Auth/Auth';

/**
 * The public numbers of a collectible event (participants and items found by all), asked again
 * every 10 seconds while the screen is open. `undefined` until the first answer, the last answer
 * stays when a later request fails.
 */
export default function useCollectibleEventLiveStats(eventId: string | null | undefined): CollectibleEventPublicStats | undefined {
	const [stats, setStats] = useState<CollectibleEventPublicStats | undefined>();

	useEffect(() => {
		setStats(undefined);
		if (!eventId) {
			return;
		}
		const state = { cancelled: false };
		const load = async () => {
			try {
				const client = ServerAPI.getClient() as any;
				const body = await client.request(customEndpoint<unknown>({ path: CollectibleEventStatsHelper.getPath(eventId), method: 'GET' }));
				const parsed = CollectibleEventStatsHelper.parseResponse(body);
				if (parsed && !state.cancelled) {
					setStats(parsed);
				}
			} catch (error) {
				console.log('Could not load collectible event stats', error);
			}
		};
		void load();
		const interval = setInterval(load, CollectibleEventStatsHelper.POLL_INTERVAL_MS);
		return () => {
			state.cancelled = true;
			clearInterval(interval);
		};
	}, [eventId]);

	return stats;
}
