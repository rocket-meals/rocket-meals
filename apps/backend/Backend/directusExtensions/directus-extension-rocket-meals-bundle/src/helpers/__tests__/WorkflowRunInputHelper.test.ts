import { describe, expect, it } from '@jest/globals';
import { WorkflowRunInputHelper } from '../WorkflowRunInputHelper';

describe('WorkflowRunInputHelper.isForced', () => {
  it('is true only for a JSON object with force true', () => {
    expect(WorkflowRunInputHelper.isForced('{"force":true}')).toBe(true);
    expect(WorkflowRunInputHelper.isForced({ force: true, other: 1 })).toBe(true);
    expect(WorkflowRunInputHelper.isForced('{"force":false}')).toBe(false);
    expect(WorkflowRunInputHelper.isForced('{"force":"true"}')).toBe(false);
    expect(WorkflowRunInputHelper.isForced('[true]')).toBe(false);
    expect(WorkflowRunInputHelper.isForced('not json')).toBe(false);
    expect(WorkflowRunInputHelper.isForced('')).toBe(false);
    expect(WorkflowRunInputHelper.isForced(null)).toBe(false);
    expect(WorkflowRunInputHelper.isForced(undefined)).toBe(false);
  });
});

describe('WorkflowRunInputHelper.withForce', () => {
  it('turns an empty input into force true', () => {
    expect(WorkflowRunInputHelper.withForce(null, true)).toEqual({ ok: true, input: '{"force":true}' });
    expect(WorkflowRunInputHelper.withForce('  ', true)).toEqual({ ok: true, input: '{"force":true}' });
  });

  it('keeps the other keys of an object', () => {
    const result = WorkflowRunInputHelper.withForce('{"days":3}', true);
    expect(result.ok && JSON.parse(result.input ?? '')).toEqual({ days: 3, force: true });
  });

  it('removes force again and empties an input that only held force', () => {
    expect(WorkflowRunInputHelper.withForce('{"force":true}', false)).toEqual({ ok: true, input: null });
    expect(WorkflowRunInputHelper.withForce('{"force":true,"days":3}', false)).toEqual({ ok: true, input: '{"days":3}' });
  });

  it('leaves input without force untouched when not forced', () => {
    expect(WorkflowRunInputHelper.withForce(null, false)).toEqual({ ok: true, input: null });
    expect(WorkflowRunInputHelper.withForce('{ "days": 3 }', false)).toEqual({ ok: true, input: '{ "days": 3 }' });
    expect(WorkflowRunInputHelper.withForce('[1,2]', false)).toEqual({ ok: true, input: '[1,2]' });
  });

  it('cannot force an input that is no JSON object', () => {
    expect(WorkflowRunInputHelper.withForce('[1,2]', true)).toEqual({ ok: false });
    expect(WorkflowRunInputHelper.withForce('42', true)).toEqual({ ok: false });
    expect(WorkflowRunInputHelper.withForce('not json', true)).toEqual({ ok: false });
  });
});
