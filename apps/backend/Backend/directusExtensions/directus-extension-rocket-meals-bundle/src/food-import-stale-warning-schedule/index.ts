import { CronHelper, MailAdresses } from 'repo-depkit-common';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { MyDefineHook } from '../helpers/MyDefineHook';
import { EnvVariableHelper } from '../helpers/EnvVariableHelper';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { FoodImportStaleWarning } from './FoodImportStaleWarning';

const HOOK_NAME = 'food-import-stale-warning-schedule';

/**
 * Sends the admin one warning mail when no new foodoffers were imported for some days
 * (default 7, env FOOD_IMPORT_STALE_WARNING_DAYS). The food sync may still run without errors
 * while the source delivers nothing new, so this is the only place that notices it.
 * Recipient: env FOOD_IMPORT_STALE_WARNING_RECIPIENT, default the support mail.
 */
export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME, ({ schedule }, apiContext) => {
  // Every day at 8 am
  const cronString = CronHelper.getCronString({ seconds: 0, minutes: 0, hours: 8, dayOfMonth: '*', month: '*', dayOfWeek: '*' });

  schedule(cronString, async () => {
    try {
      apiContext.logger.info(HOOK_NAME + ': start schedule run: ' + new Date().toISOString());

      const myDatabaseHelper = new MyDatabaseHelper(apiContext);
      const foodoffersHelper = myDatabaseHelper.getFoodoffersHelper();

      const newestCreated = await foodoffersHelper.readByQuery({
        fields: ['date_created'],
        sort: ['-date_created'],
        limit: 1,
      });
      const newestFoodofferCreatedAt = newestCreated[0]?.date_created ?? null;

      const now = new Date();
      const staleAfterDays = FoodImportStaleWarning.parseStaleAfterDays(EnvVariableHelper.getFoodImportStaleWarningDays());

      if (!FoodImportStaleWarning.isStale(newestFoodofferCreatedAt, now, staleAfterDays)) {
        apiContext.logger.info(HOOK_NAME + ': food import is fresh (newest foodoffer: ' + newestFoodofferCreatedAt + ')');
        return;
      }

      // One mail per outage: a warning created after the newest foodoffer belongs to the current outage.
      const existingWarnings = await myDatabaseHelper.getMailsHelper().readByQuery({
        filter: {
          _and: [{ subject: { _starts_with: FoodImportStaleWarning.SUBJECT_PREFIX } }, { date_created: { _gt: newestFoodofferCreatedAt ?? undefined } }],
        },
        fields: ['id'],
        limit: 1,
      });

      const furthest = await foodoffersHelper.readByQuery({
        fields: ['date'],
        sort: ['-date'],
        limit: 1,
      });
      const lastSuccessfulImport = await myDatabaseHelper.getWorkflowsRunsHelper().readByQuery({
        filter: {
          _and: [{ workflow: { _starts_with: 'food-sync' } }, { state: { _eq: WORKFLOW_RUN_STATE.SUCCESS } }],
        },
        fields: ['date_created'],
        sort: ['-date_created'],
        limit: 1,
      });

      const serverInfo = await myDatabaseHelper.getServerInfo();
      const mail = FoodImportStaleWarning.build({
        now,
        staleAfterDays,
        projectName: serverInfo?.project?.project_name || 'Rocket Meals',
        serverUrl: myDatabaseHelper.getServerUrl(),
        newestFoodofferCreatedAt,
        furthestFoodofferDate: furthest[0]?.date ?? null,
        lastSuccessfulImportAt: lastSuccessfulImport[0]?.date_created ?? null,
        warningAlreadySent: existingWarnings.length > 0,
      });

      if (!mail) {
        apiContext.logger.info(HOOK_NAME + ': warning for this outage was already sent');
        return;
      }

      await myDatabaseHelper.sendMail({
        recipient: EnvVariableHelper.getFoodImportStaleWarningRecipient() || MailAdresses.SupportMail,
        subject: mail.subject,
        markdown_content: mail.markdown_content,
      });
      apiContext.logger.info(HOOK_NAME + ': warning mail created');
    } catch (error: any) {
      apiContext.logger.error(HOOK_NAME + ': ' + (error?.toString?.() ?? error));
    }
  });
});
