import { useMemo } from 'react';
import { useAppSelector } from '@/redux/hooks';
import { DatabaseTypes } from 'repo-depkit-common';
import { SimulatedCollectibleEvent } from '@/helper/SimulatedCollectibleEvent';


export const isCollectibleEventActive = (
        event?: DatabaseTypes.CollectibleEvents,
        referenceDate: Date = new Date()
): boolean => {
        if (!event) {
                return false;
        }

        if (event.status && event.status !== 'published') {
                return false;
        }

        const start = event.date_start ? new Date(event.date_start) : null;
        const end = event.date_end ? new Date(event.date_end) : null;

        if (start && end) {
                return referenceDate >= start && referenceDate <= end;
        }

        if (start && !end) {
                return referenceDate >= start;
        }

        if (!start && end) {
                return referenceDate <= end;
        }

        return true;
};

/**
 * The collectible event that is running right now. While no real event runs, the developer
 * switch "Simulate collectible event" (only shown in developer mode) puts a simulated event in
 * its place, so drawer entry, header icon and collectible items show up as in a real event.
 */
const useActiveCollectibleEvent = () => {
        const { collectibleEvents = [] } = useAppSelector((state) => state.collectibleEvents ?? {});
        const simulateCollectibleEvent = useAppSelector((state) => state.settings.simulateCollectibleEvent);
        const isDevMode = useAppSelector((state) => state.authReducer.isDevMode);
        const simulate = Boolean(simulateCollectibleEvent && isDevMode);

        const simulatedEvent = useMemo(() => SimulatedCollectibleEvent.create(), []);

        const activeCollectibleEvent = useMemo(
                () =>
                        SimulatedCollectibleEvent.resolveActiveEvent(
                                collectibleEvents.find(event => isCollectibleEventActive(event)),
                                simulate,
                                simulatedEvent
                        ),
                [collectibleEvents, simulate, simulatedEvent]
        );

        return {
                activeCollectibleEvent,
                hasActiveCollectibleEvent: Boolean(activeCollectibleEvent),
                isSimulatedCollectibleEvent: SimulatedCollectibleEvent.isSimulated(activeCollectibleEvent),
        };
};

export default useActiveCollectibleEvent;
