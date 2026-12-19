/** app_settings.semester_break_mode: how the app decides between lecture period and lecture free period. */
export const SemesterBreakMode = {
  intelligent: 'intelligent',
  semesterBreak: 'semester_break',
  semester: 'semester',
  individual: 'individual',
  off: 'off',
} as const;
export type SemesterBreakMode = (typeof SemesterBreakMode)[keyof typeof SemesterBreakMode];

/**
 * What the app does: `show` false hides the time next to the day. `semesterBreak` `null` means the
 * user still has to choose (mode individual without own choice).
 */
export type SemesterBreakState = { show: boolean; semesterBreak: boolean | null; ownChoicePossible: boolean; reportPossible: boolean };

/** One choice of a user: semester break (`true`) or lecture period (`false`). `date` is ISO, the last change. */
export type SemesterBreakVote = { profile: string; semester_break: boolean; date: string };

/**
 * Decides together with the users whether it is semester break now. Users report a change
 * ("Ferien melden", "Semester melden"), one report per profile. Counted are the reports of the 7 days
 * before the newest report, so in the middle of the semester, with nobody reporting, the value simply
 * stays. It switches with enough different people and twice as many reports for it as against it.
 * Users who keep "Automatisch" get the result.
 */
export class SemesterBreakVoteHelper {
  static readonly DAYS_COUNTED = 7;
  static readonly MIN_VOTERS = 3;
  static readonly MAJORITY = 2 / 3;

  /** Newest report, the counted days end there. `null` without reports. */
  static getNewestDate(votes: SemesterBreakVote[]): Date | null {
    const times = votes.map(vote => new Date(vote.date).getTime()).filter(time => !Number.isNaN(time));
    return times.length > 0 ? new Date(Math.max(...times)) : null;
  }

  /** The last vote of every profile within the counted days before `until` (default: the newest report). */
  static getRecentVotesPerProfile(votes: SemesterBreakVote[], until: Date | null = SemesterBreakVoteHelper.getNewestDate(votes)): SemesterBreakVote[] {
    if (!until) {
      return [];
    }
    const cutoff = until.getTime() - SemesterBreakVoteHelper.DAYS_COUNTED * 24 * 60 * 60 * 1000;
    const latestPerProfile = votes
      .filter(vote => {
        const time = new Date(vote.date).getTime();
        return !Number.isNaN(time) && time >= cutoff && time <= until.getTime();
      })
      .reduce<Map<string, SemesterBreakVote>>((acc, vote) => {
        const known = acc.get(vote.profile);
        if (!known || new Date(known.date).getTime() < new Date(vote.date).getTime()) {
          acc.set(vote.profile, vote);
        }
        return acc;
      }, new Map());
    return [...latestPerProfile.values()];
  }

  /**
   * The new automatic value: switches only with enough different people and a clear majority,
   * otherwise `previous` stays.
   */
  static decide(params: { votes: SemesterBreakVote[]; previous: boolean | null }): boolean | null {
    const recent = SemesterBreakVoteHelper.getRecentVotesPerProfile(params.votes);
    if (recent.length < SemesterBreakVoteHelper.MIN_VOTERS) {
      return params.previous;
    }
    const semesterBreakVotes = recent.filter(vote => vote.semester_break).length;
    const share = semesterBreakVotes / recent.length;
    if (share >= SemesterBreakVoteHelper.MAJORITY) {
      return true;
    }
    if (1 - share >= SemesterBreakVoteHelper.MAJORITY) {
      return false;
    }
    return params.previous;
  }

  /** How many people reported `semesterBreak` in the counted days, for "2 of 3" in the app. */
  static countReports(votes: SemesterBreakVote[], semesterBreak: boolean): number {
    return SemesterBreakVoteHelper.getRecentVotesPerProfile(votes).filter(vote => vote.semester_break === semesterBreak).length;
  }

  /** Unknown or empty values count as intelligent, the default of the field. */
  static toMode(value: string | null | undefined): SemesterBreakMode {
    const modes = Object.values(SemesterBreakMode) as string[];
    return value && modes.includes(value) ? (value as SemesterBreakMode) : SemesterBreakMode.intelligent;
  }

  /** The state of the app for the mode of the server or tenant, the own choice and the result of the reports. */
  static resolveState(params: { mode: string | null | undefined; ownChoice: boolean | null | undefined; automaticValue: boolean | null | undefined }): SemesterBreakState {
    const ownChoice = params.ownChoice === true || params.ownChoice === false ? params.ownChoice : null;
    switch (SemesterBreakVoteHelper.toMode(params.mode)) {
      case SemesterBreakMode.off:
        return { show: false, semesterBreak: false, ownChoicePossible: false, reportPossible: false };
      case SemesterBreakMode.semesterBreak:
        return { show: true, semesterBreak: true, ownChoicePossible: false, reportPossible: false };
      case SemesterBreakMode.semester:
        return { show: true, semesterBreak: false, ownChoicePossible: false, reportPossible: false };
      case SemesterBreakMode.individual:
        return { show: true, semesterBreak: ownChoice, ownChoicePossible: true, reportPossible: false };
      default:
        return { show: true, semesterBreak: SemesterBreakVoteHelper.resolveSemesterBreakActive(ownChoice, params.automaticValue), ownChoicePossible: true, reportPossible: true };
    }
  }

  /** What the app uses in mode intelligent: the own choice, else the automatic value, else lecture period. */
  static resolveSemesterBreakActive(ownChoice: boolean | null | undefined, automaticValue: boolean | null | undefined): boolean {
    if (ownChoice === true || ownChoice === false) {
      return ownChoice;
    }
    return automaticValue === true;
  }
}
