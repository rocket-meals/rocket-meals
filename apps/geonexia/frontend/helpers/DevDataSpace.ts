/**
 * DevDataSpace – keeps activities and routes of the dev mode apart from the
 * real ones. In dev mode every activity and route key gets a `dev-` prefix,
 * so test data never mixes with real recordings and switching back shows the
 * real data again.
 *
 * The flag is read lazily from storage on first use, so screens that load
 * activities before the layout finished starting up still get the right set.
 */

import { loadDevModeFlag } from './HexTileStorage';

export class DevDataSpace {
	private static active: boolean | null = null;
	private static loading: Promise<boolean> | null = null;

	/** Call whenever the dev mode is switched, before reloading data. */
	static setActive(active: boolean): void {
		DevDataSpace.active = active;
		DevDataSpace.loading = null;
	}

	static async isActive(): Promise<boolean> {
		if (DevDataSpace.active !== null) return DevDataSpace.active;
		DevDataSpace.loading ??= loadDevModeFlag().then((active) => {
			DevDataSpace.active ??= active;
			return DevDataSpace.active;
		});
		return DevDataSpace.loading;
	}

	/** Storage key for the current data space: `geonexia-x` or `geonexia-dev-x`. */
	static async key(name: string): Promise<string> {
		return (await DevDataSpace.isActive()) ? `geonexia-dev-${name}` : `geonexia-${name}`;
	}
}
