import { DatabaseTypes } from 'repo-depkit-common';
import { MyDatabaseHelper } from './MyDatabaseHelper';
import { WorkflowRunLogger } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { WorkflowRunInputHelper } from './WorkflowRunInputHelper';

/**
 * Bundles commonly used objects when running a workflow.
 */
export class WorkflowRunContext {
  constructor(
    public readonly workflowRun: DatabaseTypes.WorkflowsRuns,
    public readonly myDatabaseHelper: MyDatabaseHelper,
    public readonly logger: WorkflowRunLogger
  ) {}

  /** The run was started with `force: true` (checkbox "Force" on the Workflows page): do not skip it because nothing changed. */
  isForcedRun(): boolean {
    return WorkflowRunInputHelper.isForced(this.workflowRun.input);
  }
}

export type WorkflowRunDependencies = WorkflowRunContext;
