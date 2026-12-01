/**
 * feature-wishes-daily-workflow – every evening at 20:00 (runs are logged in `workflows_runs`, the
 * workflow can be switched off in `workflows`).
 *
 * What happens depends on `app_settings.feature_wishes_ai_mode` (see `FeatureWishesAiMode`):
 *
 * - `automatic` (default): wishes in `draft` go to the OpenAI-compatible provider of the Directus
 *   settings (Settings → AI) together with the published wishes, and what the AI recommends is done
 *   right away: publish, archive (decline) or merge into the published original (the duplicate then
 *   counts as a like of the original). Suggestions left over from the mode `suggest` are carried out
 *   as well. No mail is sent, the result is in the module `Rocket Meals`.
 * - `suggest`: the answer of the AI only becomes a suggestion (`ai_suggests_publish`,
 *   `ai_suggests_decline`, `ai_suggests_merge` with `related_to`), a human decides. Then a mail goes
 *   to support with everything that waits for a decision and the likes that changed since the last
 *   report. No mail when nothing changed since the last mail: the wishes in review (id, status, note)
 *   are compared by a hash stored as `result_hash` of the last successful run.
 *   `likes_amount_last_checked` is set to the current `likes_amount`, so the next mail only shows what
 *   changed since this one.
 * - `disabled`: no AI review, only the mail of `suggest`.
 *
 * Without a configured provider the AI review is skipped.
 */
import { CollectionNames, CronHelper, DatabaseTypes, FeatureWishesAiMode, FeatureWishHelper, FeatureWishStatus, MailAdresses } from 'repo-depkit-common';
import { MyDefineHook } from '../helpers/MyDefineHook';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { ItemsServiceHelper } from '../helpers/ItemsServiceHelper';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { DirectusOpenAiCompatibleClient } from '../helpers/ai/DirectusOpenAiCompatibleClient';
import { FeatureWishModeration } from './FeatureWishModeration';
import { FeatureWishDailyReport } from './FeatureWishDailyReport';
import { WorkflowResultHash } from '../helpers/itemServiceHelpers/WorkflowsRunHelper';
import { RocketMealsModulePages } from '../helpers/rocket-meals-module/RocketMealsModulePages';
import { FeatureWishModuleHelper } from '../helpers/rocket-meals-module/FeatureWishModuleHelper';

const HOOK_NAME = 'feature-wishes-daily-workflow';
const WORKFLOW_ID = FeatureWishModuleHelper.AI_REVIEW_WORKFLOW_ID;

const REPORT_FIELDS = ['id', 'title', 'description', 'status', 'likes_amount', 'likes_amount_last_checked', 'moderation_note_intern'];

type FeatureWish = DatabaseTypes.FeatureWhishes;

class FeatureWishesDailyWorkflow extends SingleWorkflowRun {
  getWorkflowId(): string {
    return WORKFLOW_ID;
  }

  /** The AI review is what this workflow is started for by hand – without a provider it only mails. */
  requiresAi(): boolean {
    return true;
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    const myDatabaseHelper = context.myDatabaseHelper;
    const helper = myDatabaseHelper.getItemsServiceHelper<FeatureWish>(CollectionNames.FEATURE_WHISHES);
    const runNotes: string[] = [];
    let failed = false;
    let resultHash: WorkflowResultHash | null = null;
    const aiMode = FeatureWishHelper.getAiMode(await myDatabaseHelper.getAppSettingsHelper().getAppSettings());
    await context.logger.appendLog(`AI mode: ${aiMode}`);

    try {
      if (aiMode === FeatureWishesAiMode.DISABLED) {
        await context.logger.appendLog('AI review switched off in the app settings (feature_wishes_ai_mode)');
        runNotes.push('KI-Prüfung ist in den App-Einstellungen ausgeschaltet.');
      } else {
        if (aiMode === FeatureWishesAiMode.AUTOMATIC) {
          await this.carryOutOpenSuggestions(context, helper);
        }
        runNotes.push(await this.reviewWithAi(context, helper, aiMode));
      }
    } catch (error) {
      failed = true;
      const message = 'KI-Prüfung fehlgeschlagen: ' + (error instanceof Error ? error.message : String(error));
      runNotes.push(message);
      await context.logger.appendLog(message);
    }

    if (aiMode === FeatureWishesAiMode.AUTOMATIC) {
      // Everything the AI recommended is done already, there is nothing to decide and no mail to send.
      await context.logger.appendLog('AI mode automatic: no mail');
      return context.logger.getFinalLogWithStateAndParams({ state: failed ? WORKFLOW_RUN_STATE.FAILED : WORKFLOW_RUN_STATE.SUCCESS });
    }

    try {
      const inReview = await helper.readByQuery({
        filter: { status: { _in: FeatureWishHelper.IN_REVIEW_STATUSES } } as any,
        fields: REPORT_FIELDS,
        sort: ['date_created'],
        limit: -1,
      });
      const published = await helper.readByQuery({
        filter: { status: { _eq: FeatureWishStatus.PUBLISHED } } as any,
        fields: REPORT_FIELDS,
        limit: -1,
      });
      const likeChanges = published.filter(wish => FeatureWishDailyReport.getDelta(wish) !== 0);
      const currentHash = new WorkflowResultHash({ in_review: FeatureWishDailyReport.getReviewHash(inReview) });
      const previousHash = await myDatabaseHelper.getWorkflowsRunsHelper().getPreviousResultHash(context.workflowRun, context.logger);
      const reviewChanged = WorkflowResultHash.isError(previousHash) || !currentHash.isSame(previousHash);

      const serverInfo = await myDatabaseHelper.getServerInfo();
      const report = FeatureWishDailyReport.build({
        projectName: serverInfo?.project?.project_name || 'Rocket Meals',
        // The page of the wish in the module `Rocket Meals`, where it is decided on.
        itemBaseUrl: `${RocketMealsModulePages.getAdminUrl(myDatabaseHelper.getServerUrl(), RocketMealsModulePages.FEATURE_WISHES)}/`,
        inReview,
        likeChanges,
        runNotes,
        reviewChanged,
      });
      if (report) {
        await myDatabaseHelper.sendMail({ recipient: MailAdresses.SupportMail, subject: report.subject, markdown_content: report.markdown });
        await context.logger.appendLog(`Mail sent: ${inReview.length} waiting, ${likeChanges.length} with changed likes`);
      } else {
        await context.logger.appendLog('Nothing changed since the last mail, no mail sent');
      }
      resultHash = currentHash;

      for (const wish of likeChanges) {
        await helper.updateOneWithoutHookTrigger({ primary_key: wish.id, update: { likes_amount_last_checked: wish.likes_amount ?? 0 } }); // NOSONAR S9382 - sequential on purpose: one DB update per wish in the daily job, bounded DB load
      }
    } catch (error) {
      failed = true;
      await context.logger.appendLog('Report failed: ' + (error instanceof Error ? error.message : String(error)));
    }

    return context.logger.getFinalLogWithStateAndParams({
      state: failed ? WORKFLOW_RUN_STATE.FAILED : WORKFLOW_RUN_STATE.SUCCESS,
      ...(resultHash ? { result_hash: resultHash.getHash() } : {}),
    });
  }

  /**
   * Lets the AI decide on the wishes in `draft`. In the mode `suggest` the decision is saved as a
   * suggestion, in the mode `automatic` it is carried out. Returns a line for the mail.
   */
  private async reviewWithAi(context: WorkflowRunContext, helper: ItemsServiceHelper<FeatureWish>, aiMode: FeatureWishesAiMode): Promise<string> {
    const automatic = aiMode === FeatureWishesAiMode.AUTOMATIC;
    const client = await DirectusOpenAiCompatibleClient.fromDirectusSettings(context.myDatabaseHelper.apiContext);
    if (!client) {
      await context.logger.appendLog('No OpenAI-compatible provider in the Directus settings (Settings → AI), AI review skipped');
      return 'KI-Prüfung übersprungen: kein OpenAI-kompatibler Anbieter in den Directus-Einstellungen.';
    }

    const candidates = (await helper.readByQuery({
      filter: { _and: [{ status: { _eq: FeatureWishStatus.DRAFT } }, { title: { _nnull: true } }] } as any,
      fields: ['id', 'title', 'description'],
      sort: ['date_created'],
      limit: FeatureWishModeration.MAX_CANDIDATES_PER_RUN,
    })) as FeatureWish[];
    if (candidates.length === 0) {
      await context.logger.appendLog('No wishes in draft, AI review not needed');
      return 'KI-Prüfung: keine neuen Wünsche.';
    }

    const published = (await helper.readByQuery({
      filter: { status: { _eq: FeatureWishStatus.PUBLISHED } } as any,
      fields: ['id', 'title'],
      sort: ['-likes_amount'],
      limit: FeatureWishModeration.MAX_PUBLISHED_FOR_DUPLICATES,
    })) as FeatureWish[];

    const prompt = FeatureWishModeration.buildPrompt(
      candidates.map(wish => ({ id: wish.id, title: wish.title ?? '', description: wish.description ?? null })),
      published.map(wish => ({ id: wish.id, title: wish.title ?? '' }))
    );
    await context.logger.appendLog(`Asking the AI about ${candidates.length} wishes (${published.length} published for duplicates)`);
    const answer = await client.chatJson(prompt);

    const result = FeatureWishModeration.parseDecisions(answer, new Set(candidates.map(wish => wish.id)), new Set(published.map(wish => wish.id)));
    for (const update of result.updates) {
      await helper.updateOne(update.id, automatic ? FeatureWishModeration.toCarriedOut(update) : update); // NOSONAR S9382 - sequential on purpose: one DB update per AI decision, bounded DB load
    }
    for (const reason of result.ignored) {
      await context.logger.appendLog('Ignored part of the AI answer: ' + reason); // NOSONAR S9382 - sequential on purpose: log lines are appended in order
    }
    await context.logger.appendLog(`AI decisions ${automatic ? 'carried out' : 'saved as suggestions'}: ${result.updates.length}, ignored: ${result.ignored.length}`);
    const unanswered = candidates.length - result.updates.length;
    return `KI-Prüfung: ${result.updates.length} ${automatic ? 'Entscheidungen umgesetzt' : 'Vorschläge gespeichert'}` + (unanswered > 0 ? `, ${unanswered} bleiben ungeprüft für den nächsten Lauf.` : '.');
  }

  /**
   * Mode `automatic`: carries out the suggestions that still wait for a human (left over from the mode
   * `suggest`). A merge without original stays as it is. Returns how many were carried out.
   */
  private async carryOutOpenSuggestions(context: WorkflowRunContext, helper: ItemsServiceHelper<FeatureWish>): Promise<number> {
    const open = (await helper.readByQuery({
      filter: { status: { _in: [FeatureWishStatus.AI_SUGGESTS_PUBLISH, FeatureWishStatus.AI_SUGGESTS_DECLINE, FeatureWishStatus.AI_SUGGESTS_MERGE] } } as any,
      fields: ['id', 'status', 'related_to'],
      limit: -1,
    })) as FeatureWish[];
    let carriedOut = 0;
    for (const wish of open) {
      const status = FeatureWishHelper.getStatusForAcceptedSuggestion(wish.status);
      const relatedTo = FeatureWishHelper.getRelatedToId(wish);
      if (!status || (status === FeatureWishStatus.MERGED && !relatedTo)) {
        continue;
      }
      await helper.updateOne(wish.id, { status, related_to: status === FeatureWishStatus.MERGED ? relatedTo : null }); // NOSONAR S9382 - sequential on purpose: one DB update per wish, bounded DB load
      carriedOut++;
    }
    if (open.length > 0) {
      await context.logger.appendLog(`Open AI suggestions carried out: ${carriedOut} of ${open.length}`);
    }
    return carriedOut;
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME, async ({ schedule }, apiContext) => {
  await WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new FeatureWishesDailyWorkflow(),
    myDatabaseHelper: new MyDatabaseHelper(apiContext),
    schedule: schedule,
    cronOject: CronHelper.EVERY_DAY_AT_20,
  });
});
