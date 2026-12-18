import { LecturePeriodLike } from 'repo-depkit-common';
import { CollectionHelper } from '@/helper/collectionHelper';

/** Rows of `lecture_periods`: which days are in the lecture period (see BusinessHoursDayHelper). */
export type LecturePeriod = LecturePeriodLike & { id: string; alias?: string | null };

export class LecturePeriodsHelper extends CollectionHelper<LecturePeriod> {
	constructor(client?: any) {
		super('lecture_periods', client);
	}

	async fetchLecturePeriods(queryOverride: any = {}) {
		const defaultQuery = {
			fields: ['id', 'alias', 'date_start', 'date_end', 'status'],
			filter: { status: { _eq: 'published' } },
			sort: ['date_start'],
			limit: -1,
		};

		const query = { ...defaultQuery, ...queryOverride };
		return await this.readItems(query);
	}
}
