import { CollectionNames, SemesterBreakVote } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';
import { TenantScope } from '@/helper/TenantScope';

/** A row of `semester_break_votes` as the app may read it (without profile), not yet in the generated database types. */
export type SemesterBreakReportRow = { id: string; tenant?: string | null; canteen?: string | null; semester_break: boolean; date_created?: string | null };

/** How many reports the app loads, the server keeps the same amount per tenant. */
const REPORTS_LIMIT = 100;

/**
 * Reports "Ferien melden" / "Semester melden". The server keeps one per profile and tenant, the
 * newest 100 per tenant, and decides from them whether it is semester break for users with
 * "Automatisch" (semester-break-votes-hook).
 */
export class SemesterBreakVotesHelper extends CollectionHelper<SemesterBreakReportRow> {
	constructor(client?: any) {
		super(CollectionNames.SEMESTER_BREAK_VOTES, client);
	}

	async fetchTenantId(): Promise<string | null> {
		const alias = TenantScope.getAlias();
		if (!alias) {
			return null;
		}
		const tenants = await new CollectionHelper<{ id: string }>('tenants').readItems({ filter: { alias: { _eq: alias } }, fields: ['id'], limit: 1 } as any);
		return tenants?.[0]?.id ?? null;
	}

	/** The newest reports of the tenant of the app (or of the server). */
	async fetchReports(tenantId: string | null): Promise<SemesterBreakReportRow[]> {
		const filter = tenantId ? { tenant: { _eq: tenantId } } : { tenant: { _null: true } };
		return await this.readItems({ filter, fields: ['id', 'semester_break', 'date_created'], sort: ['-date_created'], limit: REPORTS_LIMIT } as any);
	}

	async createReport(semesterBreak: boolean, tenantId: string | null, canteenId: string | null): Promise<SemesterBreakReportRow> {
		return await this.createItem({ semester_break: semesterBreak, tenant: tenantId, canteen: canteenId });
	}

	async deleteReport(id: string): Promise<void> {
		await this.deleteItem(id);
	}

	/** Reports in the shape SemesterBreakVoteHelper counts. The server keeps one per person, so the id stands for the person. */
	static toVotes(reports: SemesterBreakReportRow[]): SemesterBreakVote[] {
		return reports.map(report => ({ profile: report.id, semester_break: report.semester_break, date: report.date_created ?? '' }));
	}
}
