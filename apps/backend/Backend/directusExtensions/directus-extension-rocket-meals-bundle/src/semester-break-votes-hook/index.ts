/**
 * semester-break-votes-hook – the setting "Semesterferien" of the app, decided together.
 *
 * Users report a change in the business hours modal ("Ferien melden", "Semester melden"): one row in
 * `semester_break_votes` (own profile against spam, tenant and canteen of the app). Tapping again
 * deletes the own report. After every change the hook
 * - keeps only the newest report of a profile per tenant,
 * - keeps only the newest KEEP_PER_TENANT reports per tenant,
 * - computes `app_settings.semester_break_automatic` of the server and of every tenant with
 *   `SemesterBreakVoteHelper` (7 days before the newest report, enough people, two to one).
 * Users with the setting "Automatisch" get that value.
 */
import { defineHook } from '@directus/extensions-sdk';
import { CollectionNames, DatabaseTypes, SemesterBreakVote, SemesterBreakVoteHelper } from 'repo-depkit-common';
import { MyDatabaseHelper, MyEventContext } from '../helpers/MyDatabaseHelper';

const HOOK_NAME = 'semester-break-votes-hook';
const VOTES = CollectionNames.SEMESTER_BREAK_VOTES;
const KEEP_PER_TENANT = 100;

type VoteRow = { id: string; profile: string; tenant: string | null; semester_break: boolean; date_created: string | Date | null };
type AppSettingsRow = Partial<DatabaseTypes.AppSettings> & { semester_break_automatic?: boolean | null };

const toIso = (value: string | Date | null): string => (value instanceof Date ? value.toISOString() : value ?? '');

const toTenantId = (tenant: unknown): string | null => {
  if (tenant && typeof tenant === 'object') {
    return (tenant as { id?: string }).id ?? null;
  }
  return typeof tenant === 'string' ? tenant : null;
};

export default defineHook(({ action }, apiContext) => {
  const knex = apiContext.database;

  /** Only the newest vote of a profile per tenant stays, older ones of the same profile are removed. */
  async function removeOlderVotesOfProfile(voteId: string) {
    const vote: VoteRow | undefined = await knex(VOTES).where('id', voteId).first();
    if (!vote) {
      return;
    }
    const query = knex(VOTES).where('profile', vote.profile).whereNot('id', vote.id);
    await (vote.tenant ? query.where('tenant', vote.tenant) : query.whereNull('tenant')).delete();
    const ofTenant = () => (vote.tenant ? knex(VOTES).where('tenant', vote.tenant) : knex(VOTES).whereNull('tenant'));
    const kept = await ofTenant().select('id').orderBy('date_created', 'desc').limit(KEEP_PER_TENANT);
    await ofTenant()
      .whereNotIn('id', kept.map((row: { id: string }) => row.id))
      .delete();
  }

  async function recompute(eventContext?: MyEventContext) {
    const appSettingsHelper = new MyDatabaseHelper(apiContext, eventContext).getAppSettingsHelper();
    const rows = (await appSettingsHelper.getAllRows(['id', 'tenant', 'semester_break_automatic'])) as AppSettingsRow[];
    const votes: VoteRow[] = await knex(VOTES).select('id', 'profile', 'tenant', 'semester_break', 'date_created');
    for (const row of rows) {
      const tenantId = toTenantId(row.tenant);
      const votesOfRow: SemesterBreakVote[] = votes
        .filter(vote => (vote.tenant ?? null) === tenantId)
        .map(vote => ({ profile: vote.profile, semester_break: !!vote.semester_break, date: toIso(vote.date_created) }));
      const previous = row.semester_break_automatic ?? null;
      const next = SemesterBreakVoteHelper.decide({ votes: votesOfRow, previous });
      if (next !== previous && row.id !== undefined) {
        await appSettingsHelper.updateRow(row.id as number, { semester_break_automatic: next } as Partial<DatabaseTypes.AppSettings>); // NOSONAR S9382 - sequential on purpose, few rows
        apiContext.logger.info(`${HOOK_NAME}: app_settings ${row.id} semester_break_automatic ${String(previous)} -> ${String(next)} (${votesOfRow.length} votes)`);
      }
    }
  }

  async function recomputeSafely(eventContext?: MyEventContext) {
    try {
      await recompute(eventContext);
    } catch (error) {
      apiContext.logger.error(`${HOOK_NAME}: could not compute semester break: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  action(VOTES + '.items.create', async (meta, eventContext: MyEventContext) => {
    try {
      await removeOlderVotesOfProfile(String(meta.key));
    } catch (error) {
      apiContext.logger.error(`${HOOK_NAME}: could not remove older votes: ${error instanceof Error ? error.message : String(error)}`);
    }
    await recomputeSafely(eventContext);
  });

  action(VOTES + '.items.update', async (_meta, eventContext: MyEventContext) => {
    await recomputeSafely(eventContext);
  });

  action(VOTES + '.items.delete', async (_meta, eventContext: MyEventContext) => {
    await recomputeSafely(eventContext);
  });
});
