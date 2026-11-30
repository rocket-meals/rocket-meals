import {ParseSchedule} from './ParseSchedule';
import {FoodParserInterface} from './FoodParserInterface';
import {FoodTL1ParserRawReportFtpReader} from './FoodTL1Parser_RawReportFtpReader';
import {FoodTL1ParserRawReportUrlReader} from './FoodTL1Parser_RawReportUrlReader';
import {MarkingTL1Parser} from './MarkingTL1Parser';
import {MarkingParserInterface} from './MarkingParserInterface';
import {MyDatabaseHelper} from '../helpers/MyDatabaseHelper';
import {FoodParserWithCustomerAdaptions} from './FoodParserWithCustomerAdaptions';
import {EnvVariableHelper, SyncForCustomerEnum} from '../helpers/EnvVariableHelper';
import {WorkflowScheduleHelper} from '../workflows-runs-hook';
import {SingleWorkflowRun} from '../workflows-runs-hook/WorkflowRunJobInterface';
import {WorkflowRunContext} from '../helpers/WorkflowRunContext';
import {CronHelper, DatabaseTypes} from 'repo-depkit-common';
import {WORKFLOW_RUN_STATE} from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import {FoodAndMarkingWebParserAachen} from './aachen/FoodAndMarkingWebParserAachen';
import {MyDefineHook} from "../helpers/MyDefineHook";
import {FoodAndMarkingWebParserMuenster} from "./muenster/FoodAndMarkingWebParserMuenster";
import {FoodAndMarkingWebParserDarmstadt} from './darmstadt/FoodAndMarkingWebParserDarmstadt';

const SCHEDULE_NAME = 'food-sync-hook';

const DIRECTUS_TL1_FOOD_PATH = '/directus/tl1/foodPlan.csv'; // This is defined in docker-compose.yaml statically
const DIRECTUS_TL1_MARKING_PATH = '/directus/tl1/markings.csv'; // This is defined in docker-compose.yaml statically

function getFoodParser(): FoodParserInterface | null {
  switch (EnvVariableHelper.getSyncForCustomer()) {
    case SyncForCustomerEnum.AACHEN:
      return new FoodAndMarkingWebParserAachen();
    case SyncForCustomerEnum.MUENSTER:
      return new FoodAndMarkingWebParserMuenster();
  }

  const FOOD_SYNC_MODE = EnvVariableHelper.getFoodSyncMode();

  switch (FOOD_SYNC_MODE) {
    case 'TL1CSV': {
      /* TL1 CSV FILE */
      const FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_PATH = EnvVariableHelper.getFoodSyncTL1FileExportCsvFilePath();
      const FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING = EnvVariableHelper.getFoodSyncTL1FileExportCsvFileEncoding();

      console.log(SCHEDULE_NAME + ': Using TL1 CSV file from host file path: ' + FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_PATH);
      const ftpFileReader = new FoodTL1ParserRawReportFtpReader(DIRECTUS_TL1_FOOD_PATH, FOOD_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING);

      return FoodParserWithCustomerAdaptions.getFoodParser(ftpFileReader);
    }
    case 'TL1WEB': {
      /* TL1 URL */
      const FOOD_SYNC_TL1WEB_EXPORT_URL = EnvVariableHelper.getFoodSyncTL1WebExportUrl();
      if (!FOOD_SYNC_TL1WEB_EXPORT_URL) {
        console.log(SCHEDULE_NAME + ': no URL configured for TL1WEB');
        return null;
      }

      console.log(SCHEDULE_NAME + ': Using TL1 CSV file from URL: ' + FOOD_SYNC_TL1WEB_EXPORT_URL);
      const urlReader = new FoodTL1ParserRawReportUrlReader(FOOD_SYNC_TL1WEB_EXPORT_URL);
      return FoodParserWithCustomerAdaptions.getFoodParser(urlReader);
    }
  }

  return null;
}

function getMarkingParser(): MarkingParserInterface | null {
  switch (EnvVariableHelper.getSyncForCustomer()) {
    case SyncForCustomerEnum.AACHEN:
      return new FoodAndMarkingWebParserAachen();
    case SyncForCustomerEnum.MUENSTER:
      return new FoodAndMarkingWebParserMuenster();
  }

  const MARKING_SYNC_MODE = EnvVariableHelper.getMarkingSyncMode();

  if (MARKING_SYNC_MODE === 'TL1CSV') {
    /* TL1 CSV FILE */
    const MARKING_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING = EnvVariableHelper.getMarkingSyncTL1FileExportCsvFileEncoding();
    return new MarkingTL1Parser(DIRECTUS_TL1_MARKING_PATH, MARKING_SYNC_TL1FILE_EXPORT_CSV_FILE_ENCODING);
  }

  return null;
}

class FoodParseWorkflow extends SingleWorkflowRun {
  getWorkflowId(): string {
    return 'food-sync';
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    await context.logger.appendLog('Starting food parsing');

    try {
      let usedFoodParser = getFoodParser();

      if (!usedFoodParser) {
        await context.logger.appendLog('no food parser configured');
      }

      let usedMarkingParser = getMarkingParser();
      if (!usedMarkingParser) {
        await context.logger.appendLog('no marking parser configured');
      }

      console.log('Parse schedule now creating');
      const parseSchedule = new ParseSchedule(context, usedFoodParser, usedMarkingParser);
      console.log('await parseSchedule.parse();');
      return await parseSchedule.parse();
    } catch (err: any) {
      console.log('Parse schedule now creating error');
      console.log('Error: ' + err.toString());
      await context.logger.appendLog('Error: ' + err.toString());
      return context.logger.getFinalLogWithStateAndParams({
        state: WORKFLOW_RUN_STATE.FAILED,
      });
    }
  }
}

type TenantFoodParser = FoodParserInterface & MarkingParserInterface;

/**
 * Parsers a tenant can select in its "food_parser" field. Every entry gets its own workflow
 * (food-sync-tenant-<key>), so each import keeps its own result hash and runs on its own.
 */
const TENANT_FOOD_PARSERS: Record<string, () => TenantFoodParser> = {
  darmstadt: () => new FoodAndMarkingWebParserDarmstadt(),
};

/**
 * Imports the menu of every tenant whose "food_parser" is this parser. Runs next to the normal
 * food-sync of the server: the data gets the tenant, and the import only cleans up canteens of
 * that tenant (see ParseSchedule.tenantId).
 */
export class TenantFoodParseWorkflow extends SingleWorkflowRun {
  constructor(private readonly foodParserKey: string) {
    super();
  }

  getWorkflowId(): string {
    return 'food-sync-tenant-' + this.foodParserKey;
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    const createParser = TENANT_FOOD_PARSERS[this.foodParserKey];
    const tenants = await context.myDatabaseHelper.getTenantsHelper().readByQuery({
      filter: {food_parser: {_eq: this.foodParserKey}},
      fields: ['id', 'alias'],
      limit: -1,
    });
    if (!createParser || tenants.length === 0) {
      await context.logger.appendLog(`No tenant uses the food parser "${this.foodParserKey}"`);
      return context.logger.getFinalLogWithStateAndParams({state: WORKFLOW_RUN_STATE.SKIPPED});
    }
    if (tenants.length > 1) {
      // Both tenants would get the same canteens, the import can only assign one tenant
      await context.logger.appendLog(`More than one tenant uses the food parser "${this.foodParserKey}": ${tenants.map(tenant => tenant.alias).join(', ')}. Only the first one is imported.`);
    }
    const tenant = tenants[0]!;
    await context.logger.appendLog(`Importing the menu for tenant "${tenant.alias}" (${tenant.id})`);
    const parser = createParser();
    return await new ParseSchedule(context, parser, parser, tenant.id).parse();
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(SCHEDULE_NAME,({ action, init, filter, schedule }, apiContext) => {
  let myDatabaseHelper = new MyDatabaseHelper(apiContext);

  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new FoodParseWorkflow(),
    myDatabaseHelper: myDatabaseHelper,
    schedule: schedule,
    cronOject: CronHelper.EVERY_5_MINUTES,
  });

  for (const foodParserKey of Object.keys(TENANT_FOOD_PARSERS)) {
    void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
      workflowRunInterface: new TenantFoodParseWorkflow(foodParserKey),
      myDatabaseHelper: myDatabaseHelper,
      schedule: schedule,
      cronOject: CronHelper.EVERY_HOUR,
    });
  }
});
