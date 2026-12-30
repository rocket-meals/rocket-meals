import { NewsParserInterface, NewsTypeForParser } from './NewsParserInterface';
import { ContentTranslationHelper } from '../helpers/ContentTranslationHelper';
import { CollectionNames, DatabaseTypes } from 'repo-depkit-common';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { WorkflowResultHash } from '../helpers/itemServiceHelpers/WorkflowsRunHelper';
import { HashHelper } from '../helpers/HashHelper';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';

export class NewsParseSchedule {
  private readonly context: WorkflowRunContext;
  private readonly parser: NewsParserInterface;
  /** Set for the import of a tenant: news are found and created with this tenant. */
  private readonly tenantId: string | null;

  constructor(context: WorkflowRunContext, parser: NewsParserInterface, tenantId: string | null = null) {
    this.context = context;
    this.parser = parser;
    this.tenantId = tenantId;
  }

  async getPreviousHash() {
    return await this.context.myDatabaseHelper.getWorkflowsRunsHelper().getPreviousResultHash(this.context.workflowRun, this.context.logger);
  }

  async parse(): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    await this.context.logger.appendLog('Starting sync news parsing');

    try {
      await this.context.logger.appendLog('Getting news items');
      let newsJSONList = await this.parser.getNewsItems(this.context.workflowRun, this.context.logger);
      await this.context.logger.appendLog('Found ' + newsJSONList.length + ' news items');

      let currentHash = new WorkflowResultHash(HashHelper.hashFromObject(newsJSONList));

      let previousMealOffersHash = await this.getPreviousHash();
      if (WorkflowResultHash.isError(previousMealOffersHash)) {
        console.log('Previous Hash is Error');
        await this.context.logger.appendLog('Error: ' + previousMealOffersHash.toString());
        return this.context.logger.getFinalLogWithStateAndParams({
          state: WORKFLOW_RUN_STATE.FAILED,
        });
      }

      let noHash = !previousMealOffersHash;
      let isSameHash = currentHash.isSame(previousMealOffersHash);
      if (noHash || !isSameHash) {
        await this.updateNews(newsJSONList);
      }

      await this.context.logger.appendLog('Finished');
      return await this.context.logger.getFinalLogWithStateAndParams({
        state: WORKFLOW_RUN_STATE.SUCCESS,
        result_hash: currentHash.getHash(),
      });
    } catch (err: any) {
      await this.context.logger.appendLog('Error: ' + err.toString());
    }
    return await this.context.logger.getFinalLogWithStateAndParams({
      state: WORKFLOW_RUN_STATE.FAILED,
    });
  }

  async findOrCreateSingleNews(newsJSON: NewsTypeForParser) {
    let itemService = this.context.myDatabaseHelper.getNewsHelper();

    const searchJson: Partial<DatabaseTypes.News> = {
      external_identifier: newsJSON?.basicNews.external_identifier,
    };
    if (this.tenantId) {
      searchJson.tenant = this.tenantId;
    }

    return await itemService.findOrCreateItem(searchJson, searchJson);
  }

  async updateNewsTranslations(item: DatabaseTypes.News, newsJSON: NewsTypeForParser) {
    let itemService = this.context.myDatabaseHelper.getNewsHelper();
    let itemWithTranslations = await itemService.readOneWithTranslations(item.id);
    await ContentTranslationHelper.updateItemTranslationsForItemWithTranslationsFetched(itemWithTranslations, {
      translationsFromParsing: newsJSON.translations,
      items_primary_field_in_translation_table: 'news_id',
      itemsTablename: CollectionNames.NEWS,
      myDatabaseHelper: this.context.myDatabaseHelper,
    });
  }

  async updateOtherFields(item: DatabaseTypes.News, newsJSON: NewsTypeForParser) {
    let itemService = this.context.myDatabaseHelper.getNewsHelper();
    const update: Partial<DatabaseTypes.News> = { ...newsJSON.basicNews };
    // Sources without a date (e.g. Darmstadt): the news is dated when it is found first, so the
    // app can sort it, and later runs keep that date. A missing date must never overwrite a stored one.
    if (!update.date) {
      if (item.date) {
        delete update.date;
      } else {
        update.date = item.date_created ?? new Date().toISOString();
      }
    }
    await itemService.updateOne(item?.id, update);
  }

  async updateNews(newsJSONList: NewsTypeForParser[]) {
    await this.context.logger.appendLog('Updating news items');
    // Sequential on purpose: several DB reads/writes (incl. translations) per news item in a sync job, parallel writes would flood Directus.
    for (let index = 0; index < newsJSONList.length; index++) {
      let newsJSON = newsJSONList[index] as NewsTypeForParser;
      await this.context.logger.appendLog(`Processing news item ${index + 1} of ${newsJSONList.length}`); // NOSONAR S9382 - sequential on purpose, see comment above
      let news = await this.findOrCreateSingleNews(newsJSON); // NOSONAR S9382 - sequential on purpose, see comment above
      if (!!news && news?.id) {
        await this.updateOtherFields(news, newsJSON); // NOSONAR S9382 - sequential on purpose, see comment above
        await this.updateNewsTranslations(news, newsJSON); // NOSONAR S9382 - sequential on purpose, see comment above
      }
    }
  }
}
