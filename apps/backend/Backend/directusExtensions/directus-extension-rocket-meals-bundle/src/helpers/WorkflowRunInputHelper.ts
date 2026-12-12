/**
 * Reserved keys in the input of a workflow run, shared by every workflow.
 *
 * `force: true` asks a workflow to do its work even when it would otherwise skip the run,
 * e.g. the food sync when the meal offers did not change since the last run (same result hash).
 * The Workflows page sets it with the checkbox "Force" in the start dialog.
 *
 * No Node built-ins here: the helper is also bundled into the module page.
 */
export class WorkflowRunInputHelper {
  static readonly FORCE_KEY = 'force';

  /** Parses the input of a run (JSON text or an already parsed value), `undefined` when it is empty or not JSON. */
  private static parse(input: unknown): unknown {
    if (typeof input !== 'string') {
      return input ?? undefined;
    }
    const trimmed = input.trim();
    if (!trimmed) {
      return undefined;
    }
    try {
      return JSON.parse(trimmed);
    } catch {
      return undefined;
    }
  }

  private static isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  /** True when the input of the run is a JSON object with `force: true`. */
  static isForced(input: unknown): boolean {
    const parsed = WorkflowRunInputHelper.parse(input);
    return WorkflowRunInputHelper.isPlainObject(parsed) && parsed[WorkflowRunInputHelper.FORCE_KEY] === true;
  }

  /**
   * Sets or removes `force` in the input text of a new run.
   * Empty input becomes `{"force":true}`. An input that only held `force` becomes empty again when it is removed.
   * Input that is JSON but no object (array, number, text) cannot carry the flag.
   */
  static withForce(input: string | null, force: boolean): { ok: true; input: string | null } | { ok: false } {
    const parsed = WorkflowRunInputHelper.parse(input);
    if (parsed === undefined) {
      if (input?.trim()) {
        return { ok: false };
      }
      return { ok: true, input: force ? JSON.stringify({ [WorkflowRunInputHelper.FORCE_KEY]: true }) : null };
    }
    if (!WorkflowRunInputHelper.isPlainObject(parsed)) {
      return force ? { ok: false } : { ok: true, input };
    }
    const { [WorkflowRunInputHelper.FORCE_KEY]: _previous, ...rest } = parsed;
    if (force) {
      return { ok: true, input: JSON.stringify({ ...rest, [WorkflowRunInputHelper.FORCE_KEY]: true }) };
    }
    if (_previous === undefined) {
      return { ok: true, input };
    }
    return { ok: true, input: Object.keys(rest).length > 0 ? JSON.stringify(rest) : null };
  }
}
