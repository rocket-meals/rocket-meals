import { SemesterBreakVote, SemesterBreakVoteHelper } from '../SemesterBreakVoteHelper';

const NOW = new Date('2026-12-18T12:00:00Z');
const vote = (profile: string, semester_break: boolean, date = '2026-12-17T10:00:00Z'): SemesterBreakVote => ({ profile, semester_break, date });

describe('SemesterBreakVoteHelper', () => {
  it('keeps the previous value with too few people', () => {
    const votes = [vote('a', true), vote('b', true), vote('c', true), vote('d', true)];
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: false })).toBe(false);
  });

  it('switches with enough people and a two thirds majority', () => {
    const votes = [vote('a', true), vote('b', true), vote('c', true), vote('d', true), vote('e', false)];
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: false })).toBe(true);
  });

  it('switches back to lecture period the same way', () => {
    const votes = [vote('a', false), vote('b', false), vote('c', false), vote('d', false), vote('e', true)];
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: true })).toBe(false);
  });

  it('keeps the previous value without a clear majority', () => {
    const votes = [vote('a', true), vote('b', true), vote('c', true), vote('d', false), vote('e', false)];
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: null })).toBeNull();
  });

  it('counts only the last vote of a person, switching back and forth does not add votes', () => {
    const votes = [
      vote('a', true, '2026-12-17T10:00:00Z'),
      vote('a', false, '2026-12-17T11:00:00Z'),
      vote('a', true, '2026-12-17T12:00:00Z'),
      vote('b', true),
      vote('c', true),
      vote('d', true),
    ];
    expect(SemesterBreakVoteHelper.getRecentVotesPerProfile(votes, NOW)).toHaveLength(4);
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: false })).toBe(false);
  });

  it('ignores votes older than seven days', () => {
    const old = '2026-12-10T11:00:00Z';
    const votes = [vote('a', true, old), vote('b', true, old), vote('c', true), vote('d', true), vote('e', true)];
    expect(SemesterBreakVoteHelper.decide({ votes, now: NOW, previous: false })).toBe(false);
  });

  it('resolves the own choice before the automatic value', () => {
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(false, true)).toBe(false);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(true, false)).toBe(true);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(null, true)).toBe(true);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(undefined, null)).toBe(false);
  });
});
