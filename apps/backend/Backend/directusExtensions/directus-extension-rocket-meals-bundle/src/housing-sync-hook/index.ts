import { ApartmentsParseSchedule } from './ApartmentsParseSchedule';
import { StudentenwerkHannoverApartmentsParser } from './hannover/StudentenwerkHannoverApartmentsParser';
import { EnvVariableHelper, SyncForCustomerEnum } from '../helpers/EnvVariableHelper';
import { ApartmentParserInterface } from './ApartmentParserInterface';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { DatabaseTypes, CronHelper } from 'repo-depkit-common';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import {MyDefineHook} from "../helpers/MyDefineHook";
import { StudierendenwerkDarmstadtApartmentsParser } from './darmstadt/StudierendenwerkDarmstadtApartmentsParser';
const HOOK_NAME = 'housing-sync';

class HousingSyncWorkflow extends SingleWorkflowRun {
  private readonly parserInterface: ApartmentParserInterface;

  constructor(parserInterface: ApartmentParserInterface) {
    super();
    this.parserInterface = parserInterface;
  }

  getWorkflowId(): string {
    return 'housing-sync';
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    await context.logger.appendLog('Starting sync housing parsing');
    try {
      const parseSchedule = new ApartmentsParseSchedule(context, this.parserInterface);
      return await parseSchedule.parse();
    } catch (err: any) {
      await context.logger.appendLog('Error: ' + err.toString());
      return context.logger.getFinalLogWithStateAndParams({
        state: WORKFLOW_RUN_STATE.FAILED,
      });
    }
  }
}

/**
 * Parsers a tenant can select in its "housing_parser" field. Every entry gets its own workflow
 * (housing-sync-tenant-<key>) next to the housing-sync of the server, the dormitories get the tenant.
 */
const TENANT_HOUSING_PARSERS: Record<string, () => ApartmentParserInterface> = {
  darmstadt: () => new StudierendenwerkDarmstadtApartmentsParser(),
};

export class TenantHousingSyncWorkflow extends SingleWorkflowRun {
  constructor(private readonly housingParserKey: string) {
    super();
  }

  getWorkflowId(): string {
    return 'housing-sync-tenant-' + this.housingParserKey;
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    const createParser = TENANT_HOUSING_PARSERS[this.housingParserKey];
    const tenants = await context.myDatabaseHelper.getTenantsHelper().readByQuery({
      filter: { housing_parser: { _eq: this.housingParserKey } },
      fields: ['id', 'alias'],
      limit: -1,
    });
    if (!createParser || tenants.length === 0) {
      await context.logger.appendLog(`No tenant uses the housing parser "${this.housingParserKey}"`);
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SKIPPED });
    }
    if (tenants.length > 1) {
      // The same dormitories would belong to two tenants, the import can only assign one
      await context.logger.appendLog(`More than one tenant uses the housing parser "${this.housingParserKey}": ${tenants.map(tenant => tenant.alias).join(', ')}. Only the first one is imported.`);
    }
    const tenant = tenants[0]!;
    await context.logger.appendLog(`Importing the dormitories for tenant "${tenant.alias}" (${tenant.id})`);
    return await new ApartmentsParseSchedule(context, createParser(), tenant.id).parse();
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME,({ action, init, schedule }, apiContext) => {
  let usedParser: ApartmentParserInterface | null = null;
  switch (EnvVariableHelper.getSyncForCustomer()) {
    case SyncForCustomerEnum.TEST:
      break;
    case SyncForCustomerEnum.HANNOVER:
      usedParser = new StudentenwerkHannoverApartmentsParser();
      break;
    case SyncForCustomerEnum.OSNABRUECK:
      break;
  }

  let myDatabaseHelper = new MyDatabaseHelper(apiContext);

  for (const housingParserKey of Object.keys(TENANT_HOUSING_PARSERS)) {
    void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
      workflowRunInterface: new TenantHousingSyncWorkflow(housingParserKey),
      myDatabaseHelper: myDatabaseHelper,
      schedule: schedule,
      cronOject: CronHelper.EVERY_DAY_AT_4AM,
    });
  }

  if (usedParser === null) {
    return;
  }
  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new HousingSyncWorkflow(usedParser),
    myDatabaseHelper: myDatabaseHelper,
    schedule: schedule,
    cronOject: CronHelper.EVERY_DAY_AT_4AM,
  });
});
