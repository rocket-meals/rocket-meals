import { CountUpBuffer } from 'repo-depkit-common';

describe('CountUpBuffer', () => {
  it('shows 0 before the first value and the first value at once', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000 });
    expect(buffer.hasValue()).toBe(false);
    expect(buffer.getValue(0)).toBe(0);
    buffer.push(120, 0);
    expect(buffer.getValue(0)).toBe(120);
    expect(buffer.isAnimating(0)).toBe(false);
  });

  it('climbs evenly to a new value over one step', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000 });
    buffer.push(100, 0);
    buffer.push(120, 10_000);
    expect(buffer.getValue(10_000)).toBe(100);
    expect(buffer.getValue(15_000)).toBe(110);
    expect(buffer.isAnimating(15_000)).toBe(true);
    expect(buffer.getValue(20_000)).toBe(120);
    expect(buffer.isAnimating(20_000)).toBe(false);
  });

  it('goes on to the next buffered value without a pause', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000 });
    buffer.push(0, 0);
    buffer.push(10, 0);
    buffer.push(30, 5_000);
    expect(buffer.getQueueLength()).toBe(1);
    expect(buffer.getValue(10_000)).toBe(10);
    expect(buffer.getValue(15_000)).toBe(20);
    expect(buffer.getValue(20_000)).toBe(30);
  });

  it('keeps at most two values waiting and drops the oldest', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000, bufferSize: 2 });
    buffer.push(0, 0);
    buffer.push(10, 0);
    buffer.push(20, 1_000);
    buffer.push(30, 2_000);
    buffer.push(40, 3_000);
    expect(buffer.getQueueLength()).toBe(2);
    expect(buffer.getTarget()).toBe(40);
    expect(buffer.getValue(10_000)).toBe(10);
    expect(buffer.getValue(20_000)).toBe(30);
    expect(buffer.getValue(30_000)).toBe(40);
  });

  it('shows a smaller value at once', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000 });
    buffer.push(50, 0);
    buffer.push(80, 0);
    buffer.push(20, 5_000);
    expect(buffer.getValue(5_000)).toBe(20);
    expect(buffer.getQueueLength()).toBe(0);
  });

  it('ignores the same value and values that are no number', () => {
    const buffer = new CountUpBuffer();
    buffer.push(5, 0);
    buffer.push(5, 1_000);
    buffer.push(Number.NaN, 1_000);
    expect(buffer.getQueueLength()).toBe(0);
    expect(buffer.getValue(1_000)).toBe(5);
  });

  it('does not chain a long backlog after a pause', () => {
    const buffer = new CountUpBuffer({ stepDurationMs: 10_000 });
    buffer.push(0, 0);
    buffer.push(10, 0);
    buffer.push(20, 0);
    expect(buffer.getValue(100_000)).toBe(20);
  });
});
