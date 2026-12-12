/**
 * CountUpBuffer – lets a live number climb slowly instead of jumping.
 *
 * A screen polls a number (e.g. the items found in a collectible event) every few seconds and
 * pushes each answer in here. The shown value does not jump to the new answer but counts up to it
 * evenly over `stepDurationMs`, usually the poll interval. Up to `bufferSize` answers wait in a
 * queue, so when one climb ends the next already knows where to go and the number keeps moving.
 * When more answers arrive than fit, the oldest waiting one is dropped and the climb goes straight
 * to the newer ones. A smaller answer (e.g. deleted entries) is shown at once, counting backwards
 * would look odd.
 *
 * Pure logic driven by the time passed in, no timers: the app (React) and the Directus module
 * (Vue) both ask `getValue(now)` on their own tick.
 */
export type CountUpBufferOptions = {
  /** How many polled values may wait. Default 2. */
  bufferSize?: number;
  /** How long one climb from one value to the next takes. Default 10 seconds. */
  stepDurationMs?: number;
};

type CountUpSegment = { from: number; to: number; startMs: number; endMs: number };

export class CountUpBuffer {
  public static readonly DEFAULT_BUFFER_SIZE = 2;
  public static readonly DEFAULT_STEP_DURATION_MS = 10_000;

  private readonly bufferSize: number;
  private readonly stepDurationMs: number;
  private readonly queue: number[] = [];
  private segment: CountUpSegment | undefined;

  constructor(options: CountUpBufferOptions = {}) {
    this.bufferSize = Math.max(1, Math.floor(options.bufferSize ?? CountUpBuffer.DEFAULT_BUFFER_SIZE));
    this.stepDurationMs = Math.max(0, options.stepDurationMs ?? CountUpBuffer.DEFAULT_STEP_DURATION_MS);
  }

  /** Whether a value was pushed yet. */
  hasValue(): boolean {
    return this.segment !== undefined;
  }

  /** The value the climb ends at once every waiting value is reached. */
  getTarget(): number | undefined {
    return this.queue.length > 0 ? this.queue[this.queue.length - 1] : this.segment?.to;
  }

  /** How many polled values wait for their climb. */
  getQueueLength(): number {
    return this.queue.length;
  }

  /**
   * A new polled value. The first one is shown at once (it is where the screen starts), every later
   * one is queued and climbed to.
   */
  push(value: number, nowMs: number): void {
    if (!Number.isFinite(value)) {
      return;
    }
    const current = this.segment;
    if (!current) {
      this.segment = { from: value, to: value, startMs: nowMs, endMs: nowMs };
      return;
    }
    const lastKnown = this.getTarget() ?? current.to;
    if (value < lastKnown) {
      // Fewer than before: show it at once.
      this.queue.length = 0;
      this.segment = { from: value, to: value, startMs: nowMs, endMs: nowMs };
      return;
    }
    if (value === lastKnown) {
      return;
    }
    this.queue.push(value);
    while (this.queue.length > this.bufferSize) {
      this.queue.shift();
    }
    // Resting on a value: start climbing now, not at the time the last climb ended.
    if (nowMs >= current.endMs) {
      this.advance(nowMs, nowMs);
    }
  }

  /** The value to show at `nowMs`, a whole number between the last reached and the next value. */
  getValue(nowMs: number): number {
    this.catchUp(nowMs);
    const current = this.segment;
    if (!current) {
      return 0;
    }
    if (nowMs >= current.endMs || current.endMs <= current.startMs) {
      return current.to;
    }
    const progress = Math.max(0, (nowMs - current.startMs) / (current.endMs - current.startMs));
    return Math.floor(current.from + (current.to - current.from) * progress);
  }

  /** Whether the shown value still changes without a new push. */
  isAnimating(nowMs: number): boolean {
    this.catchUp(nowMs);
    return this.segment !== undefined && nowMs < this.segment.endMs;
  }

  /** Climbs that ended before `nowMs` hand over to the next waiting value, back to back. */
  private catchUp(nowMs: number): void {
    while (this.segment && this.queue.length > 0 && nowMs >= this.segment.endMs) {
      this.advance(this.segment.endMs, nowMs);
    }
  }

  private advance(startMs: number, nowMs: number): void {
    const next = this.queue.shift();
    const current = this.segment;
    if (next === undefined || !current) {
      return;
    }
    // Never start in the past by more than one climb, else a long pause would end in a jump chain.
    const start = Math.max(startMs, nowMs - this.stepDurationMs);
    this.segment = { from: current.to, to: next, startMs: start, endMs: start + this.stepDurationMs };
  }
}
