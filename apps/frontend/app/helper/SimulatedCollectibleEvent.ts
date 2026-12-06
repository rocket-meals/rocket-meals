import { COLLECTABLE_AT_FIELDS, DatabaseTypes } from 'repo-depkit-common';

/**
 * A collectible event that only exists in the app. Developers switch it on in the developer
 * section of the settings ("Simulate collectible event") to try out a collectible event without
 * creating one on the server. It is only used while no real event is running, and nothing about
 * it is sent to the server.
 */
export class SimulatedCollectibleEvent {
	static readonly ID = 'debug-event';

	private static readonly DAY_IN_MS = 24 * 60 * 60 * 1000;

	// Hidden at the first 12 places, so there is something to find all over the app.
	private static readonly AMOUNT_OF_SPOTS = 12;

	static create(referenceDate: Date = new Date()): DatabaseTypes.CollectibleEvents {
		const now = referenceDate.getTime();
		return {
			id: SimulatedCollectibleEvent.ID,
			alias: 'Debug Event',
			status: 'published',
			date_start: new Date(now - 7 * SimulatedCollectibleEvent.DAY_IN_MS).toISOString(),
			date_end: new Date(now + 30 * SimulatedCollectibleEvent.DAY_IN_MS).toISOString(),
			collectable_at: '{}',
			collectible_item_settings: '{}',
			collectible_settings: '{}',
			date_settings: '{}',
			monitor_settings: '{}',
			points_settings: '{}',
			translations: [],
			participants: [],
			...Object.fromEntries(COLLECTABLE_AT_FIELDS.slice(0, SimulatedCollectibleEvent.AMOUNT_OF_SPOTS).map(key => [key, true])),
		} as DatabaseTypes.CollectibleEvents;
	}

	static isSimulated(event?: Pick<DatabaseTypes.CollectibleEvents, 'id'> | null): boolean {
		return event?.id === SimulatedCollectibleEvent.ID;
	}

	/**
	 * The event the app treats as running: the real one if there is one, otherwise the simulated
	 * one while the developer switch is on.
	 */
	static resolveActiveEvent(
		realEvent: DatabaseTypes.CollectibleEvents | undefined,
		simulate: boolean,
		simulatedEvent: DatabaseTypes.CollectibleEvents
	): DatabaseTypes.CollectibleEvents | undefined {
		if (realEvent) {
			return realEvent;
		}
		return simulate ? simulatedEvent : undefined;
	}
}
