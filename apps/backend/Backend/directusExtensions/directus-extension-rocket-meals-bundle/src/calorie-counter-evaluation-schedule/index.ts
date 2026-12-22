import { CronHelper, DatabaseTypes } from 'repo-depkit-common';
import { ItemsServiceCreator } from '../helpers/ItemsServiceCreator';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { MyDefineHook } from '../helpers/MyDefineHook';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { CALORIE_COUNTER_ENTRIES_COLLECTION, CALORIE_COUNTER_EVALUATION_WORKFLOW_ID, CALORIE_COUNTER_EVALUATIONS_COLLECTION, CALORIE_COUNTER_SETTINGS_COLLECTION, CalorieCounterEvaluationHelper } from './CalorieCounterEvaluationHelper';

const SCHEDULE_NAME = 'calorie-counter-evaluation-schedule';

/** Evaluates the last completed week of the calorie counter once, see `CalorieCounterEvaluationHelper`. */
class CalorieCounterEvaluationWorkflow extends SingleWorkflowRun {
  constructor(
    private readonly itemsServiceCreator: ItemsServiceCreator,
    private readonly myDatabaseHelper: MyDatabaseHelper
  ) {
    super();
  }

  getWorkflowId(): string {
    return CALORIE_COUNTER_EVALUATION_WORKFLOW_ID;
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    try {
      const settingsOfApp = await this.myDatabaseHelper.getAppSettingsHelper().getAllRows();
      if (!settingsOfApp.some(row => row.calorie_counter_online_enabled)) {
        await context.logger.appendLog('Online storage of the calorie counter is turned off (app_settings.calorie_counter_online_enabled), nothing to evaluate');
        return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SKIPPED });
      }

      const week = CalorieCounterEvaluationHelper.getLastCompletedWeek(new Date());
      const evaluations = await this.itemsServiceCreator.getItemsService<DatabaseTypes.CalorieCounterEvaluations>(CALORIE_COUNTER_EVALUATIONS_COLLECTION);
      const existing = await evaluations.readByQuery({ filter: { week_start: { _eq: week.start } }, fields: ['id'], limit: 1 });
      if (existing.length > 0) {
        await context.logger.appendLog(`The week from ${week.start} is already evaluated`);
        return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SKIPPED });
      }

      const settings = await this.itemsServiceCreator.getItemsService<DatabaseTypes.CalorieCounterSettings>(CALORIE_COUNTER_SETTINGS_COLLECTION);
      const consents = await settings.readByQuery({ filter: { date_evaluation_consent: { _nnull: true } }, fields: ['profile', 'date_online_storage_consent', 'date_evaluation_consent'], limit: -1 });
      const entriesService = await this.itemsServiceCreator.getItemsService<DatabaseTypes.CalorieCounterEntries>(CALORIE_COUNTER_ENTRIES_COLLECTION);
      const entries = await entriesService.readByQuery({ filter: { _and: [{ date: { _gte: week.start } }, { date: { _lte: week.end } }] }, limit: -1 });

      const rows = CalorieCounterEvaluationHelper.evaluate(week, entries, consents);
      if (rows.length > 0) {
        await evaluations.createMany(rows);
      }
      // Only totals in the log, never a person or an entry
      await context.logger.appendLog(`Evaluated the week from ${week.start}: ${rows.length} rows, each for at least ${CalorieCounterEvaluationHelper.MIN_PERSONS} people`);
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SUCCESS });
    } catch (err: unknown) {
      await context.logger.appendLog('Error: ' + String(err));
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.FAILED });
    }
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(SCHEDULE_NAME, ({ schedule }, apiContext) => {
  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new CalorieCounterEvaluationWorkflow(new ItemsServiceCreator(apiContext), new MyDatabaseHelper(apiContext)),
    myDatabaseHelper: new MyDatabaseHelper(apiContext),
    schedule: schedule,
    // Every day, so a week is not lost when the server was down on Monday
    cronOject: CronHelper.EVERY_DAY_AT_4AM,
  });
});
