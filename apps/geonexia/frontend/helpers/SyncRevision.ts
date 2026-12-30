import { useSyncExternalStore } from 'react';

/**
 * Counts how often the sync changed activities or routes on this device. Screens reload
 * their data when it changes. Without that an open screen would keep the old item and
 * write it back over the new one with the next edit.
 */
export class SyncRevision {
	private static value = 0;
	private static readonly listeners = new Set<() => void>();

	static bump(): void {
		SyncRevision.value += 1;
		SyncRevision.listeners.forEach((listener) => listener());
	}

	static readonly get = (): number => SyncRevision.value;

	static readonly subscribe = (listener: () => void): (() => void) => {
		SyncRevision.listeners.add(listener);
		return () => {
			SyncRevision.listeners.delete(listener);
		};
	};
}

export function useSyncRevision(): number {
	return useSyncExternalStore(SyncRevision.subscribe, SyncRevision.get, SyncRevision.get);
}
