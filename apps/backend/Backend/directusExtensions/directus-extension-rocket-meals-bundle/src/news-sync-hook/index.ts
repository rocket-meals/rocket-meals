import { NewsParseSchedule } from './NewsParseSchedule';
import { DemoNewsParser } from './DemoNewsParser';
import { NewsParserInterface } from './NewsParserInterface';
import { EnvVariableHelper, SyncForCustomerEnum } from '../helpers/EnvVariableHelper';
import { StudentenwerkHannoverNewsParser } from './hannover/StudentenwerkHannoverNewsParser';
import { StudentenwerkOsnabrueckNewsParser } from './osnabrueck/StudentenwerkOsnabrueckNewsParser';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { DatabaseTypes, CronHelper } from 'repo-depkit-common';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import {MyDefineHook} from "../helpers/MyDefineHook";
import { StudierendenwerkDarmstadtNewsParser } from './darmstadt/StudierendenwerkDarmstadtNewsParser';
const HOOK_NAME = 'news-sync';

class NewsParseWorkflow extends SingleWorkflowRun {
  private readonly newsParserInterface: NewsParserInterface;

  constructor(newsParserInterface: NewsParserInterface) {
    super();
    this.newsParserInterface = newsParserInterface;
  }

  getWorkflowId(): string {
    return 'news-sync';
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    await context.logger.appendLog('Starting sync news parsing');
    try {
      const parseSchedule = new NewsParseSchedule(context, this.newsParserInterface);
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
 * Parsers a tenant can select in its "news_parser" field. Every entry gets its own workflow
 * (news-sync-tenant-<key>) next to the news-sync of the server, the news get the tenant.
 */
const TENANT_NEWS_PARSERS: Record<string, () => NewsParserInterface> = {
  darmstadt: () => new StudierendenwerkDarmstadtNewsParser(),
};

export class TenantNewsParseWorkflow extends SingleWorkflowRun {
  constructor(private readonly newsParserKey: string) {
    super();
  }

  getWorkflowId(): string {
    return 'news-sync-tenant-' + this.newsParserKey;
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    const createParser = TENANT_NEWS_PARSERS[this.newsParserKey];
    const tenants = await context.myDatabaseHelper.getTenantsHelper().readByQuery({
      filter: { news_parser: { _eq: this.newsParserKey } },
      fields: ['id', 'alias'],
      limit: -1,
    });
    if (!createParser || tenants.length === 0) {
      await context.logger.appendLog(`No tenant uses the news parser "${this.newsParserKey}"`);
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SKIPPED });
    }
    if (tenants.length > 1) {
      // The same news would belong to two tenants, the import can only assign one
      await context.logger.appendLog(`More than one tenant uses the news parser "${this.newsParserKey}": ${tenants.map(tenant => tenant.alias).join(', ')}. Only the first one is imported.`);
    }
    const tenant = tenants[0]!;
    await context.logger.appendLog(`Importing the news for tenant "${tenant.alias}" (${tenant.id})`);
    try {
      return await new NewsParseSchedule(context, createParser(), tenant.id).parse();
    } catch (err: any) {
      await context.logger.appendLog('Error: ' + err.toString());
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.FAILED });
    }
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME,({ action, init, schedule }, apiContext) => {
  let usedParser: NewsParserInterface | null = null;
  switch (EnvVariableHelper.getSyncForCustomer()) {
    case SyncForCustomerEnum.TEST:
      usedParser = new DemoNewsParser();
      break;
    case SyncForCustomerEnum.HANNOVER:
      usedParser = new StudentenwerkHannoverNewsParser();
      break;
    case SyncForCustomerEnum.OSNABRUECK:
      usedParser = new StudentenwerkOsnabrueckNewsParser();
      break;
  }

  let myDatabaseHelper = new MyDatabaseHelper(apiContext);

  for (const newsParserKey of Object.keys(TENANT_NEWS_PARSERS)) {
    void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
      workflowRunInterface: new TenantNewsParseWorkflow(newsParserKey),
      myDatabaseHelper: myDatabaseHelper,
      schedule: schedule,
      cronOject: CronHelper.EVERY_HOUR,
    });
  }

  if (!usedParser) {
    return;
  }
  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new NewsParseWorkflow(usedParser),
    myDatabaseHelper: myDatabaseHelper,
    schedule: schedule,
    cronOject: CronHelper.EVERY_DAY_AT_4AM,
  });
});
