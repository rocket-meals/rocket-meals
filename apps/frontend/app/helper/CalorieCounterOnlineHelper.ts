import type { DatabaseTypes } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';
import { CalorieCounterData, CalorieCounterEntry } from '@/helper/CalorieCounterHelper';
import { CalorieCounterServerEntry, CalorieCounterSyncHelper, CalorieCounterSyncResult } from '@/helper/CalorieCounterSyncHelper';
import { configureStore } from '@/redux/store';
import { SET_CALORIE_COUNTER_OFFLINE, SET_CALORIE_COUNTER_SYNCED } from '@/redux/Types/types';

/**
 * The calorie counter on the server (collections `calorie_counter_settings` and `calorie_counter_entries`).
 *
 * The settings row holds the two consents. Without it the server takes no entries, and deleting it
 * deletes all entries of the profile. Everything here runs one after the other, so a sync can never
 * overlap with a consent that is just being given or withdrawn.
 */
export class CalorieCounterOnlineHelper {
	/** Raise it when the consent texts say something new, stored with every consent. */
	static readonly CONSENT_TEXT_VERSION = 1;

	private static readonly CREATE_BATCH_SIZE = 100;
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

	/** Whether the canteen may look at the entries and evaluate them. */
	static setEvaluationAllowed(profileId: string, isAllowed: boolean): Promise<void> {
		return CalorieCounterOnlineHelper._enqueue(async () => {
			const consent = isAllowed ? { date_evaluation_consent: new Date().toISOString(), consent_text_version: CalorieCounterOnlineHelper.CONSENT_TEXT_VERSION } : { date_evaluation_consent: null };
			await CalorieCounterOnlineHelper.settings.updateItem(profileId, consent);
			await CalorieCounterOnlineHelper._sync(profileId);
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
		if (plan.deletedIds.length > 0) {
			await CalorieCounterOnlineHelper.entries.deleteItems({ filter: { _and: [{ profile: { _eq: profileId } }, { entry_id: { _in: plan.deletedIds } }] }, limit: -1 });
		}
		for (const entry of plan.updates) {
			const rowId = rows.find(row => row.entry_id === entry.id)?.id;
			if (rowId) {
				const { entry_id: _entryId, profile: _profile, settings: _settings, ...values } = CalorieCounterSyncHelper.toServerEntry(entry, profileId);
				await CalorieCounterOnlineHelper.entries.updateItem(rowId, values);
			}
		}
		for (const start of Array.from({ length: Math.ceil(plan.creates.length / CalorieCounterOnlineHelper.CREATE_BATCH_SIZE) }, (_, index) => index * CalorieCounterOnlineHelper.CREATE_BATCH_SIZE)) {
			const batch = plan.creates.slice(start, start + CalorieCounterOnlineHelper.CREATE_BATCH_SIZE);
			await CalorieCounterOnlineHelper.entries.createItems(batch.map(entry => CalorieCounterSyncHelper.toServerEntry(entry, profileId)));
		}

		if (!CalorieCounterOnlineHelper._isCurrentProfile(profileId)) {
			return;
		}
		const payload: CalorieCounterSyncResult = {
			start: { entries: state.entries, dailyEnergyKcal: state.dailyEnergyKcal },
			online: {
				...CalorieCounterSyncHelper.applyPlan(server, plan),
				storageConsentDate: settings.date_online_storage_consent,
				evaluationConsentDate: settings.date_evaluation_consent ?? null,
			},
		};
		configureStore.dispatch({ type: SET_CALORIE_COUNTER_SYNCED, payload });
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
