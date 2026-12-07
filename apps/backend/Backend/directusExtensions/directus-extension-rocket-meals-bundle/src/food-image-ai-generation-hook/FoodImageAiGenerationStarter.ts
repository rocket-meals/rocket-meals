import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';

export const FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID = 'food-image-ai-generation';

export type FoodImageAiGenerationStartResult = 'started' | 'workflow-disabled' | 'already-running' | 'error';

/**
 * Starts the AI image workflow right after a food import brought a new menu, so the new foods
 * get their pictures within minutes instead of at the next daily run (4 AM).
 *
 * The workflow itself still decides whether it may spend money: it only generates when the app
 * settings (or the settings of a tenant) switch the AI images on, and it only touches foods
 * without image. Here we only check what would make the start fail (workflow switched off in
 * Directus or a run still going) and never let a problem break the food import.
 */
export class FoodImageAiGenerationStarter {
  static async startAfterFoodImport(context: WorkflowRunContext): Promise<FoodImageAiGenerationStartResult> {
    try {
      const workflow = await context.myDatabaseHelper.getWorkflowsHelper().readOne(FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID);
      if (!workflow?.enabled) {
        await context.logger.appendLog('AI image workflow is not enabled, images of new foods are not generated now');
        return 'workflow-disabled';
      }

      const runningRuns = await context.myDatabaseHelper.getWorkflowsRunsHelper().findItems({
        workflow: FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID,
        state: WORKFLOW_RUN_STATE.RUNNING,
      });
      if (runningRuns.length > 0) {
        await context.logger.appendLog('AI image workflow is already running, it also picks up the new foods');
        return 'already-running';
      }

      // The run itself is started by the action hook of workflows_runs, which Directus does not
      // await, so the food import finishes without waiting for the images.
      await context.myDatabaseHelper.getWorkflowsRunsHelper().createOne({
        workflow: FOOD_IMAGE_AI_GENERATION_WORKFLOW_ID,
        state: WORKFLOW_RUN_STATE.RUNNING,
      });
      await context.logger.appendLog('Started AI image workflow for foods without image');
      return 'started';
    } catch (err: any) {
      const message = err?.message || String(err);
      await context.logger.appendLog('Could not start AI image workflow: ' + message);
      return 'error';
    }
  }
}
