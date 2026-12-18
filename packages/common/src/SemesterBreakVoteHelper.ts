/** One choice of a user: semester break (`true`) or lecture period (`false`). `date` is ISO, the last change. */
export type SemesterBreakVote = { profile: string; semester_break: boolean; date: string };

/**
 * Decides together with the users whether it is semester break now. Who sets the setting
 * "Semesterferien" by hand votes for the server or tenant. Users who keep "Automatisch" get the
 * result. Only the last choice of a person in the last days counts, so switching back and forth
 * changes only that one vote, and one person alone can never switch it for everyone.
 */
export class SemesterBreakVoteHelper {
  static readonly DAYS_COUNTED = 7;
  static readonly MIN_VOTERS = 5;
  static readonly MAJORITY = 2 / 3;

  /** The last vote of every profile within the counted days. */
  static getRecentVotesPerProfile(votes: SemesterBreakVote[], now: Date): SemesterBreakVote[] {
    const cutoff = now.getTime() - SemesterBreakVoteHelper.DAYS_COUNTED * 24 * 60 * 60 * 1000;
    const latestPerProfile = votes
      .filter(vote => {
        const time = new Date(vote.date).getTime();
        return !Number.isNaN(time) && time >= cutoff;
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
  static decide(params: { votes: SemesterBreakVote[]; now: Date; previous: boolean | null }): boolean | null {
    const recent = SemesterBreakVoteHelper.getRecentVotesPerProfile(params.votes, params.now);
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

  /** What the app uses: the own choice, else the automatic value, else lecture period. */
  static resolveSemesterBreakActive(ownChoice: boolean | null | undefined, automaticValue: boolean | null | undefined): boolean {
    if (ownChoice === true || ownChoice === false) {
      return ownChoice;
    }
    return automaticValue === true;
  }
}
