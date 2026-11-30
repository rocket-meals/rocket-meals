import { MyDefineHook } from '../helpers/MyDefineHook';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { CronHelper, DatabaseTypes } from 'repo-depkit-common';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { LoginBackgroundCanteen, LoginBackgroundHelper } from './LoginBackgroundHelper';

const HOOK_NAME = 'login-background-hook';

/**
 * Sets the photo behind the sign in (app_settings.login_background_image) of the server and of
 * every tenant to the photo of the building of the canteen most of their users chose. Only
 * public photos count (folder "Public Images"), others can not be loaded before the sign in. A row with
 * "login_background_image_automatic" off keeps its photo.
 */
class LoginBackgroundWorkflow extends SingleWorkflowRun {
  getWorkflowId(): string {
    return 'login-background-popular-canteen';
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    try {
      const knex = context.myDatabaseHelper.apiContext.database;
      const appSettingsHelper = context.myDatabaseHelper.getAppSettingsHelper();
      const rows = await appSettingsHelper.getAllRows(['id', 'tenant', 'login_background_image', 'login_background_image_automatic']);
      for (const row of rows) {
        if (row.login_background_image_automatic === false) {
          await context.logger.appendLog(`app_settings ${row.id}: automatic photo is off, kept`); // NOSONAR S9382 - sequential on purpose, few rows
          continue;
        }
        const tenantId = typeof row.tenant === 'object' && row.tenant !== null ? (row.tenant as { id: string }).id : (row.tenant as string | null | undefined) ?? null;
        // Only photos the app may load before the sign in: files in the folder "Public Images" or
        // one of its sub folders (same rule as the public read permission of directus_files)
        const publicImage = knex.raw("CASE WHEN folder.name ILIKE 'Public Images%' OR parent_folder.name ILIKE 'Public Images%' THEN buildings.image ELSE NULL END as building_image");
        const canteensQuery = knex('canteens')
          .leftJoin('buildings', 'canteens.building', 'buildings.id')
          .leftJoin('directus_files as file', 'buildings.image', 'file.id')
          .leftJoin('directus_folders as folder', 'file.folder', 'folder.id')
          .leftJoin('directus_folders as parent_folder', 'folder.parent', 'parent_folder.id')
          .select('canteens.id as id', 'canteens.sort as sort', 'canteens.date_created as date_created', publicImage);
        const canteens: LoginBackgroundCanteen[] = await (tenantId ? canteensQuery.where('canteens.tenant', tenantId) : canteensQuery.whereNull('canteens.tenant')); // NOSONAR S9382 - sequential on purpose, see above
        const counts: { canteen: string; users: string | number }[] = canteens.length === 0 ? [] : await knex('profiles').select('canteen').count({ users: '*' }).whereIn('canteen', canteens.map(canteen => canteen.id)).groupBy('canteen'); // NOSONAR S9382 - sequential on purpose, see above
        const usersPerCanteen: Record<string, number> = {};
        for (const count of counts) {
          usersPerCanteen[count.canteen] = Number(count.users);
        }
        const canteen = LoginBackgroundHelper.pickCanteen(canteens, usersPerCanteen);
        const currentImage = typeof row.login_background_image === 'object' && row.login_background_image !== null ? (row.login_background_image as { id: string }).id : row.login_background_image;
        if (!canteen?.building_image || canteen.building_image === currentImage) {
          await context.logger.appendLog(`app_settings ${row.id}: ${canteen ? 'photo of canteen ' + canteen.id + ' already set' : 'no canteen with a photo'}`); // NOSONAR S9382 - sequential on purpose, see above
          continue;
        }
        await appSettingsHelper.updateRow(row.id as number, { login_background_image: canteen.building_image }); // NOSONAR S9382 - sequential on purpose, see above
        await context.logger.appendLog(`app_settings ${row.id}: photo of canteen ${canteen.id} (${usersPerCanteen[canteen.id] ?? 0} users)`); // NOSONAR S9382 - sequential on purpose, see above
      }
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SUCCESS });
    } catch (err: any) {
      await context.logger.appendLog('Error: ' + err.toString());
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.FAILED });
    }
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME, ({ schedule }, apiContext) => {
  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new LoginBackgroundWorkflow(),
    myDatabaseHelper: new MyDatabaseHelper(apiContext),
    schedule: schedule,
    cronOject: CronHelper.EVERY_DAY_AT_4AM,
  });
});
