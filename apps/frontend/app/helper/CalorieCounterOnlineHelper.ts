import type { DatabaseTypes } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';
import { CalorieCounterData, CalorieCounterEntry } from '@/helper/CalorieCounterHelper';
import { CalorieCounterServerEntry, CalorieCounterSyncHelper, CalorieCounterSyncResult } from '@/helper/CalorieCounterSyncHelper';
import { configureStore } from '@/redux/store';
import { SET_CALORIE_COUNTER_OFFLINE, SET_CALORIE_COUNTER_SYNCED } from '@/redux/Types/types';

/** The server refuses to look for anything else in a uuid column. */
const isUuid = (id: string | undefined): boolean => /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id ?? '');

/**
 * The calorie counter on the server (collections `calorie_counter_settings` and `calorie_counter_entries`).
 *
 * The settings row holds the consent. Without it the server takes no entries, and deleting it deletes
 * all entries of the profile. The canteen can look at everything that is stored here. Everything here runs one after the other, so a sync can never
 * overlap with the consent that is just being given or withdrawn.
 */
export class CalorieCounterOnlineHelper {
	/** Raise it when the consent text says something new, stored with every consent. */
	static readonly CONSENT_TEXT_VERSION = 1;

	private static readonly CREATE_BATCH_SIZE = 50;
	private static queue: Promise<unknown> = Promise.resolve();

	private static readonly settings = new CollectionHelper<DatabaseTypes.CalorieCounterSettings>('calorie_counter_settings');
	private static readonly entries = new CollectionHelper<CalorieCounterServerEntry>('calorie_counter_entries');

	static sync(profileId: string): Promise<void> {
		return CalorieCounterOnlineHelper._enqueue(() => CalorieCounterOnlineHelper._sync(profileId));
	}

	/** The user agreed to store the calorie counter online. */
	static turnOn(profileId: string): Promise<void> {
		return CalorieCounterOnlineHelper._enqueue(async () => {
			// Another device may have been faster
			if (!(await CalorieCounterOnlineHelper._readSettings(profileId))) {
				await CalorieCounterOnlineHelper.settings.createItem({
					id: profileId,
					profile: profileId,
					daily_energy_kcal: configureStore.getState().calorieCounter.dailyEnergyKcal,
					date_online_storage_consent: new Date().toISOString(),
					consent_text_version: CalorieCounterOnlineHelper.CONSENT_TEXT_VERSION,
				});
			}
			await CalorieCounterOnlineHelper._sync(profileId);
		});
	}

	/** The user withdrew: everything is deleted on the server, the entries on this device stay. */
	static turnOff(profileId: string): Promise<void> {
		return CalorieCounterOnlineHelper._enqueue(async () => {
			await CalorieCounterOnlineHelper.settings.deleteItems({ filter: { id: { _eq: profileId } }, limit: -1 });
			configureStore.dispatch({ type: SET_CALORIE_COUNTER_OFFLINE });
		});
	}

	private static _enqueue(task: () => Promise<void>): Promise<void> {
		const run = CalorieCounterOnlineHelper.queue.then(task);
		CalorieCounterOnlineHelper.queue = run.catch(() => undefined);
		return run;
	}

	private static async _sync(profileId: string): Promise<void> {
		const settings = await CalorieCounterOnlineHelper._readSettings(profileId);
		if (!settings?.date_online_storage_consent) {
			// Withdrawn on another device
			if (CalorieCounterOnlineHelper._isCurrentProfile(profileId)) {
				configureStore.dispatch({ type: SET_CALORIE_COUNTER_OFFLINE });
			}
			return;
		}
		const rows = await CalorieCounterOnlineHelper.entries.readItems({ filter: { profile: { _eq: profileId } }, limit: -1 });
		// Logged out in the meantime, the entries of the next user must not be sent
		if (!CalorieCounterOnlineHelper._isCurrentProfile(profileId)) {
			return;
		}
		const server: CalorieCounterData = {
			entries: rows.map(row => CalorieCounterSyncHelper.fromServerEntry(row)).filter((entry): entry is CalorieCounterEntry => entry !== null),
			dailyEnergyKcal: settings.daily_energy_kcal ?? null,
		};
		const state = configureStore.getState().calorieCounter;
		const plan = CalorieCounterSyncHelper.plan(state, server);

		if (plan.dailyEnergyKcal !== server.dailyEnergyKcal) {
			await CalorieCounterOnlineHelper.settings.updateItem(profileId, { daily_energy_kcal: plan.dailyEnergyKcal });
		}
		const findRowIds = (entryId: string) => rows.flatMap(row => (row.id && CalorieCounterSyncHelper.fromServerEntry(row)?.id === entryId ? [row.id] : []));
		for (const rowId of plan.deletedIds.flatMap(findRowIds)) {
			await CalorieCounterOnlineHelper.entries.deleteItem(rowId);
		}
		for (const entry of plan.updates) {
			for (const rowId of findRowIds(entry.id)) {
				await CalorieCounterOnlineHelper.entries.updateItem(rowId, { date: entry.date, data: CalorieCounterSyncHelper.toServerData(entry) });
			}
		}
		await CalorieCounterOnlineHelper._createEntries(profileId, plan.creates);

		if (!CalorieCounterOnlineHelper._isCurrentProfile(profileId)) {
			return;
		}
		const payload: CalorieCounterSyncResult = {
			start: { entries: state.entries, dailyEnergyKcal: state.dailyEnergyKcal },
			online: {
				...CalorieCounterSyncHelper.applyPlan(server, plan),
				consentDate: settings.date_online_storage_consent,
			},
		};
		configureStore.dispatch({ type: SET_CALORIE_COUNTER_SYNCED, payload });
	}

	private static async _createEntries(profileId: string, entries: readonly CalorieCounterEntry[]): Promise<void> {
		const { CREATE_BATCH_SIZE } = CalorieCounterOnlineHelper;
		const starts = Array.from({ length: Math.ceil(entries.length / CREATE_BATCH_SIZE) }, (_, index) => index * CREATE_BATCH_SIZE);
		for (const start of starts) {
			const batch = entries.slice(start, start + CREATE_BATCH_SIZE);
			// An old or imported entry may name something the server does not have any more. The copy in `data` keeps it.
			const [foodoffers, canteens, foods] = await Promise.all([
				CalorieCounterOnlineHelper._findExistingIds('foodoffers', batch.map(entry => entry.foodoffer_id).filter(isUuid)),
				CalorieCounterOnlineHelper._findExistingIds('canteens', batch.map(entry => entry.canteen_id).filter(isUuid)),
				CalorieCounterOnlineHelper._findExistingIds('foods', batch.map(entry => entry.food_id)),
			]);
			const pick = (ids: Set<string>, id: string | undefined) => (id && ids.has(id) ? id : null);
			await CalorieCounterOnlineHelper.entries.createItems(
				batch.map(entry => ({
					profile: profileId,
					// The entry belongs to the consent of the profile, the database deletes it together with it
					settings: profileId,
					foodoffer: pick(foodoffers, entry.foodoffer_id),
					canteen: pick(canteens, entry.canteen_id),
					food: pick(foods, entry.food_id),
					date: entry.date,
					data: CalorieCounterSyncHelper.toServerData(entry),
				}))
			);
		}
	}

	private static async _findExistingIds(collection: string, ids: readonly (string | undefined)[]): Promise<Set<string>> {
		const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
		if (wanted.length === 0) {
			return new Set();
		}
		const rows = await new CollectionHelper<{ id: string }>(collection).readItems({ filter: { id: { _in: wanted } }, fields: ['id'], limit: -1 });
		return new Set(rows.map(({ id }) => id));
	}

	private static async _readSettings(profileId: string): Promise<DatabaseTypes.CalorieCounterSettings | undefined> {
		const rows = await CalorieCounterOnlineHelper.settings.readItems({ filter: { id: { _eq: profileId } }, limit: 1 });
		return rows[0];
	}

	private static _isCurrentProfile(profileId: string): boolean {
		const { loggedIn, profile } = configureStore.getState().authReducer;
		return Boolean(loggedIn) && profile?.id === profileId;
	}
}
