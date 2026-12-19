import { SemesterBreakMode, SemesterBreakVote, SemesterBreakVoteHelper } from '../SemesterBreakVoteHelper';

const vote = (profile: string, semester_break: boolean, date = '2026-12-17T10:00:00Z'): SemesterBreakVote => ({ profile, semester_break, date });

describe('SemesterBreakVoteHelper', () => {
  it('keeps the previous value with too few people', () => {
    const votes = [vote('a', true), vote('b', true)];
    expect(SemesterBreakVoteHelper.decide({ votes, previous: false })).toBe(false);
  });

  it('switches with three people', () => {
    const votes = [vote('a', true), vote('b', true), vote('c', true)];
    expect(SemesterBreakVoteHelper.decide({ votes, previous: false })).toBe(true);
  });

  it('needs twice as many reports for it as against it', () => {
    expect(SemesterBreakVoteHelper.decide({ votes: [vote('a', true), vote('b', true), vote('c', false)], previous: false })).toBe(true);
    expect(SemesterBreakVoteHelper.decide({ votes: [vote('a', true), vote('b', true), vote('c', true), vote('d', false), vote('e', false)], previous: null })).toBeNull();
  });

  it('switches back to lecture period the same way', () => {
    const votes = [vote('a', false), vote('b', false), vote('c', false)];
    expect(SemesterBreakVoteHelper.decide({ votes, previous: true })).toBe(false);
  });

  it('counts only the last report of a person', () => {
    const votes = [vote('a', true, '2026-12-17T10:00:00Z'), vote('a', false, '2026-12-17T11:00:00Z'), vote('a', true, '2026-12-17T12:00:00Z'), vote('b', true)];
    expect(SemesterBreakVoteHelper.getRecentVotesPerProfile(votes)).toHaveLength(2);
    expect(SemesterBreakVoteHelper.decide({ votes, previous: false })).toBe(false);
  });

  it('counts the seven days before the newest report, also long ago', () => {
    const votes = [vote('a', true, '2026-10-01T10:00:00Z'), vote('b', true, '2026-10-05T10:00:00Z'), vote('c', true, '2026-10-07T10:00:00Z'), vote('d', false, '2026-09-20T10:00:00Z')];
    expect(SemesterBreakVoteHelper.decide({ votes, previous: false })).toBe(true);
    expect(SemesterBreakVoteHelper.countReports(votes, true)).toBe(3);
    expect(SemesterBreakVoteHelper.countReports(votes, false)).toBe(0);
  });

  it('ignores reports older than seven days before the newest one', () => {
    const votes = [vote('a', true, '2026-12-01T10:00:00Z'), vote('b', true, '2026-12-17T10:00:00Z'), vote('c', true, '2026-12-17T11:00:00Z')];
    expect(SemesterBreakVoteHelper.decide({ votes, previous: false })).toBe(false);
  });

  it('keeps the value without reports', () => {
    expect(SemesterBreakVoteHelper.decide({ votes: [], previous: true })).toBe(true);
  });

  it('resolves the own choice before the automatic value', () => {
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(false, true)).toBe(false);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(true, false)).toBe(true);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(null, true)).toBe(true);
    expect(SemesterBreakVoteHelper.resolveSemesterBreakActive(undefined, null)).toBe(false);
  });

  it('resolves the state per mode of the server', () => {
    expect(SemesterBreakVoteHelper.resolveState({ mode: SemesterBreakMode.off, ownChoice: true, automaticValue: true }).show).toBe(false);
    expect(SemesterBreakVoteHelper.resolveState({ mode: SemesterBreakMode.semesterBreak, ownChoice: false, automaticValue: false }).semesterBreak).toBe(true);
    expect(SemesterBreakVoteHelper.resolveState({ mode: SemesterBreakMode.semester, ownChoice: true, automaticValue: true }).semesterBreak).toBe(false);
    expect(SemesterBreakVoteHelper.resolveState({ mode: SemesterBreakMode.individual, ownChoice: null, automaticValue: true })).toEqual({ show: true, semesterBreak: null, ownChoicePossible: true, reportPossible: false });
    expect(SemesterBreakVoteHelper.resolveState({ mode: SemesterBreakMode.individual, ownChoice: true, automaticValue: false }).semesterBreak).toBe(true);
    expect(SemesterBreakVoteHelper.resolveState({ mode: null, ownChoice: null, automaticValue: true })).toEqual({ show: true, semesterBreak: true, ownChoicePossible: true, reportPossible: true });
    expect(SemesterBreakVoteHelper.resolveState({ mode: 'unknown', ownChoice: false, automaticValue: true }).semesterBreak).toBe(false);
  });
});
