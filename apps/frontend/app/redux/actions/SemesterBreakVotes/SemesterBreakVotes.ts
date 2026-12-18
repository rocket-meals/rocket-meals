import { CollectionNames } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';
import { TenantScope } from '@/helper/TenantScope';

/** A row of `semester_break_votes`, not yet in the generated database types. */
export type SemesterBreakVoteRow = { id: string; profile?: string; tenant?: string | null; semester_break: boolean };

/**
 * The own vote for the setting "Semesterferien". The server keeps one row per profile and tenant
 * and decides from all votes whether it is semester break for users with "Automatisch"
 * (semester-break-votes-hook).
 */
export class SemesterBreakVotesHelper extends CollectionHelper<SemesterBreakVoteRow> {
	constructor(client?: any) {
		super(CollectionNames.SEMESTER_BREAK_VOTES, client);
	}

	private async fetchTenantId(): Promise<string | null> {
		const alias = TenantScope.getAlias();
		if (!alias) {
			return null;
		}
		const tenants = await new CollectionHelper<{ id: string }>('tenants').readItems({ filter: { alias: { _eq: alias } }, fields: ['id'], limit: 1 } as any);
		return tenants?.[0]?.id ?? null;
	}

	private async fetchOwnVotes(profileId: string, tenantId: string | null): Promise<SemesterBreakVoteRow[]> {
		const tenantFilter = tenantId ? { tenant: { _eq: tenantId } } : { tenant: { _null: true } };
		return await this.readItems({ filter: { _and: [{ profile: { _eq: profileId } }, tenantFilter] }, fields: ['id', 'semester_break'], limit: -1 } as any);
	}

	/** `null` ("Automatisch") removes the own vote, `true`/`false` saves it. */
	async saveOwnVote(profileId: string, semesterBreak: boolean | null): Promise<void> {
		const tenantId = await this.fetchTenantId();
		const ownVotes = await this.fetchOwnVotes(profileId, tenantId);
		if (semesterBreak === null) {
			await Promise.all(ownVotes.map(vote => this.deleteItem(vote.id)));
			return;
		}
		const ownVote = ownVotes[0];
		if (ownVote) {
			await this.updateItem(ownVote.id, { semester_break: semesterBreak });
			return;
		}
		await this.createItem({ semester_break: semesterBreak, tenant: tenantId });
	}
}
