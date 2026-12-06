import { COLLECTABLE_AT_FIELDS, DatabaseTypes } from 'repo-depkit-common';
import { SimulatedCollectibleEvent } from '@/helper/SimulatedCollectibleEvent';
import { isCollectibleEventActive } from '@/hooks/useActiveCollectibleEvent';

describe('SimulatedCollectibleEvent', () => {
	const referenceDate = new Date('2026-12-06T10:00:00Z');
	const simulated = SimulatedCollectibleEvent.create(referenceDate);

	it('is running at the reference date', () => {
		expect(isCollectibleEventActive(simulated, referenceDate)).toBe(true);
	});

	it('hides collectibles at several places', () => {
		const spots = COLLECTABLE_AT_FIELDS.filter(key => (simulated as unknown as Record<string, unknown>)[key] === true);
		expect(spots.length).toBeGreaterThan(0);
	});

	it('is recognized as simulated, a real event is not', () => {
		expect(SimulatedCollectibleEvent.isSimulated(simulated)).toBe(true);
		expect(SimulatedCollectibleEvent.isSimulated({ id: 'real-event' })).toBe(false);
		expect(SimulatedCollectibleEvent.isSimulated(undefined)).toBe(false);
	});

	it('only takes the place of a missing real event while the switch is on', () => {
		const realEvent = { id: 'real-event' } as DatabaseTypes.CollectibleEvents;
		expect(SimulatedCollectibleEvent.resolveActiveEvent(realEvent, true, simulated)).toBe(realEvent);
		expect(SimulatedCollectibleEvent.resolveActiveEvent(undefined, true, simulated)).toBe(simulated);
		expect(SimulatedCollectibleEvent.resolveActiveEvent(undefined, false, simulated)).toBeUndefined();
	});
});
