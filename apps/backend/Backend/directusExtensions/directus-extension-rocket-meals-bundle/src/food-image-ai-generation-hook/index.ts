import { CollectionNames, CronHelper, DatabaseTypes } from 'repo-depkit-common';
import { WorkflowScheduleHelper } from '../workflows-runs-hook';
import { SingleWorkflowRun } from '../workflows-runs-hook/WorkflowRunJobInterface';
import { MyDatabaseHelper } from '../helpers/MyDatabaseHelper';
import { WorkflowRunContext } from '../helpers/WorkflowRunContext';
import { WORKFLOW_RUN_STATE } from '../helpers/itemServiceHelpers/WorkflowsRunEnum';
import { EnvVariableHelper } from '../helpers/EnvVariableHelper';
import { ItemsServiceCreator, ItemsService } from '../helpers/ItemsServiceCreator';
import { ImageSafeGeneratorFood } from '../helpers/ai/image/ImageSafeGeneratorFood';
import { ImageRawGeneratorInterface } from '../helpers/ai/image/ImageRawGenerator';
import { ImageRawGeneratorClaudeSvg } from '../helpers/ai/image/ImageRawGeneratorClaudeSvg';
import { ModerationCheckChatGpt } from '../helpers/ai/moderation/ModerationCheckChatGpt';
import { ImageRawGeneratorChatGpt } from '../helpers/ai/image/ImageRawGeneratorChatGpt';
import { MyFileTypes, FilesServiceHelper } from '../helpers/FilesServiceHelper';
import { ItemsServiceHelper } from '../helpers/ItemsServiceHelper';
import {MyDefineHook} from "../helpers/MyDefineHook";

const WORKFLOW_ID = 'food-image-ai-generation';
const HOOK_NAME = 'food-image-ai-generation-hook';

function getFileId(image: DatabaseTypes.Foods['image']): string | undefined {
  if (!image) {
    return undefined;
  }
  if (typeof image === 'string') {
    return image;
  }
  if (typeof image === 'object' && 'id' in image && typeof image.id === 'string') {
    return image.id;
  }
  return undefined;
}

class FoodImageAiGenerationWorkflow extends SingleWorkflowRun {
  getWorkflowId(): string {
    return WORKFLOW_ID;
  }

  private async processSingleFood(
    foodId: string,
    processedCount: number,
    totalFoodsToProcess: number,
    context: WorkflowRunContext,
    params: {
      foodsService: ItemsService<DatabaseTypes.Foods>;
      imageSafeGenerator: ImageRawGeneratorInterface;
      filesHelper: FilesServiceHelper;
      foodsHelper: ItemsServiceHelper<DatabaseTypes.Foods>;
      foodsImageFolderId: string | null | undefined;
    }
  ): Promise<'generated' | 'skipped' | 'error'> {
    const { foodsService, imageSafeGenerator, filesHelper, foodsHelper, foodsImageFolderId } = params;
    try {
      const food = await foodsService.readOne(foodId, {
        fields: ['id', 'alias', 'image', 'image_remote_url'],
      });

      if (!food) {
        await context.logger.appendLog(`Skipping food ${foodId} because it no longer exists (${processedCount}/${totalFoodsToProcess})`);
        return 'skipped';
      }

      const alias = typeof food.alias === 'string' ? food.alias.trim() : '';
      const existingImageId = getFileId(food.image);
      const hasRemoteUrl = typeof food.image_remote_url === 'string' && food.image_remote_url.length > 0;

      if (existingImageId || hasRemoteUrl) {
        await context.logger.appendLog(`Skipping food ${foodId} because an image already exists (${processedCount}/${totalFoodsToProcess})`);
        return 'skipped';
      }

      if (!alias) {
        await context.logger.appendLog(`Skipping food ${foodId} because alias is missing (${processedCount}/${totalFoodsToProcess})`);
        return 'skipped';
      }

      const imageBuffer = await imageSafeGenerator.generateImage(alias);
      const filename = `Foods ${foodId}`;
      const fileId = await filesHelper.uploadOneFromBuffer(imageBuffer, filename, MyFileTypes.PNG, context.myDatabaseHelper, foodsImageFolderId ?? undefined);
      await foodsHelper.updateOne(foodId, { image: String(fileId), image_generated: true });
      await context.logger.appendLog(`Generated image for food ${foodId} (${processedCount}/${totalFoodsToProcess})`);
      return 'generated';
    } catch (err: any) {
      const message = err?.message || String(err);
      await context.logger.appendLog(`Failed to process food ${foodId}: ${message} (${processedCount}/${totalFoodsToProcess})`);
      return 'error';
    }
  }

  private async processBatch(
    context: WorkflowRunContext,
    params: {
      foodsService: ItemsService<DatabaseTypes.Foods>;
      imageSafeGenerator: ImageRawGeneratorInterface;
      filesHelper: FilesServiceHelper;
      foodsHelper: ItemsServiceHelper<DatabaseTypes.Foods>;
      foodsImageFolderId: string | null | undefined;
      missingImageFilter: any;
    }
  ): Promise<{ generatedImages: number; skippedFoods: number; processedCount: number }> {
    const { foodsService, missingImageFilter } = params;
    let generatedImages = 0;
    let skippedFoods = 0;
    let processedCount = 0;
    const processedIds = new Set<string>();
    const batchSize = 100;

    while (true) {
      const batchFilter: any = { _and: [...missingImageFilter._and] };
      if (processedIds.size > 0) {
        batchFilter._and.push({ id: { _nin: Array.from(processedIds) } });
      }

      const foodsBatch = await foodsService.readByQuery({ filter: batchFilter, fields: ['id'], limit: batchSize });
      if (!foodsBatch || foodsBatch.length === 0) {
        break;
      }

      for (const batchFood of foodsBatch) {
        const foodId = batchFood.id;
        processedIds.add(foodId);
        processedCount += 1;
        const result = await this.processSingleFood(foodId, processedCount, 0, context, params); // NOSONAR S9382 - sequential on purpose: external AI image generation per food (rate limits, cost), results are counted
        if (result === 'generated') {
          generatedImages += 1;
        } else {
          skippedFoods += 1;
        }
      }
    }

    return { generatedImages, skippedFoods, processedCount };
  }

  /**
   * Claude (ANTHROPIC_API_KEY) draws the dish as SVG illustration, rendered to PNG. Without it
   * OpenAI (OPENAI_API_KEY) generates a photo-like image after a moderation check.
   */
  private createImageGenerator(): { name: string; generator: ImageRawGeneratorInterface } | null {
    const anthropicApiKey = EnvVariableHelper.getAnthropicApiKey();
    if (anthropicApiKey) {
      return {
        name: 'Claude (SVG illustration)',
        generator: new ImageRawGeneratorClaudeSvg({ apiKey: anthropicApiKey, model: EnvVariableHelper.getFoodImageAiClaudeModel() }),
      };
    }
    const openAiToken = EnvVariableHelper.getOpenAiToken();
    if (openAiToken) {
      const moderationCheck = new ModerationCheckChatGpt({ apiKey: openAiToken });
      const imageGenerator = new ImageRawGeneratorChatGpt({ apiKey: openAiToken });
      return { name: 'OpenAI', generator: new ImageSafeGeneratorFood({ moderationCheck, imageGenerator }) };
    }
    return null;
  }

  private async getTenantIdsWithImageGeneration(context: WorkflowRunContext): Promise<string[]> {
    const tenants = await context.myDatabaseHelper.getTenantsHelper().readByQuery({
      filter: { foods_image_ai_generation_enabled: { _eq: true } },
      fields: ['id'],
      limit: -1,
    });
    return tenants.map(tenant => tenant.id);
  }

  async runJob(context: WorkflowRunContext): Promise<Partial<DatabaseTypes.WorkflowsRuns>> {
    await context.logger.appendLog('Starting food image AI generation workflow');

    try {
      const appSettings = await context.myDatabaseHelper.getAppSettingsHelper().getAppSettings();
      const enabledForAllFoods = !!appSettings?.foods_image_ai_generation_enabled;
      // Without the app setting only tenants that switched it on get images (e.g. a tenant on the
      // test server), so the foods of the other tenants and of the server itself cost nothing.
      const tenantIdsWithImageGeneration = enabledForAllFoods ? [] : await this.getTenantIdsWithImageGeneration(context);
      if (!enabledForAllFoods && tenantIdsWithImageGeneration.length === 0) {
        await context.logger.appendLog('AI image generation disabled in app settings and for all tenants');
        return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SKIPPED });
      }
      if (!enabledForAllFoods) {
        await context.logger.appendLog(`AI image generation only for the foods of ${tenantIdsWithImageGeneration.length} tenant(s)`);
      }

      const imageGenerator = this.createImageGenerator();
      if (!imageGenerator) {
        await context.logger.appendLog('Neither ANTHROPIC_API_KEY nor OPENAI_API_KEY is configured');
        return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.FAILED });
      }
      await context.logger.appendLog(`Image generator: ${imageGenerator.name}`);

      const foodsImageFolderId = await context.myDatabaseHelper.getFoodsImageFolderId();
      if (foodsImageFolderId) {
        await context.logger.appendLog(`Using foods image folder: ${foodsImageFolderId}`);
      } else {
        await context.logger.appendLog('No specific foods image folder configured (directus_fields.options.folder). Files will be stored in root.');
      }

      const itemsServiceCreator = new ItemsServiceCreator(context.myDatabaseHelper.apiContext, context.myDatabaseHelper.eventContext);
      const foodsService = await itemsServiceCreator.getItemsService<DatabaseTypes.Foods>(CollectionNames.FOODS);
      const foodsHelper = context.myDatabaseHelper.getFoodsHelper();
      const missingImageFilter: any = {
        _and: [{ image: { _null: true } }, { image_remote_url: { _null: true } }],
      };
      if (!enabledForAllFoods) {
        missingImageFilter._and.push({ tenant: { _in: tenantIdsWithImageGeneration } });
      }
      const totalFoodsToProcess = await foodsHelper.countItems({ filter: missingImageFilter });

      if (!totalFoodsToProcess) {
        await context.logger.appendLog('No foods without images found');
        return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SUCCESS });
      }

      await context.logger.appendLog(`Found ${totalFoodsToProcess} foods without images`);

      const imageSafeGenerator = imageGenerator.generator;
      const filesHelper = context.myDatabaseHelper.getFilesHelper();

      const { generatedImages, skippedFoods, processedCount } = await this.processBatch(context, {
        foodsService,
        imageSafeGenerator,
        filesHelper,
        foodsHelper,
        foodsImageFolderId,
        missingImageFilter,
      });

      await context.logger.appendLog(`Finished food image generation. Generated images: ${generatedImages}. Skipped foods: ${skippedFoods}. Processed foods: ${processedCount}.`);
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.SUCCESS });
    } catch (err: any) {
      const message = err?.message || String(err);
      await context.logger.appendLog('Error: ' + message);
      return context.logger.getFinalLogWithStateAndParams({ state: WORKFLOW_RUN_STATE.FAILED });
    }
  }
}

export default MyDefineHook.defineHookWithAllTablesExisting(HOOK_NAME,(registerFunctions, apiContext) => {
  const { schedule } = registerFunctions;
  const myDatabaseHelper = new MyDatabaseHelper(apiContext);

  void WorkflowScheduleHelper.registerScheduleToRunWorkflowRuns({
    workflowRunInterface: new FoodImageAiGenerationWorkflow(),
    myDatabaseHelper: myDatabaseHelper,
    schedule: schedule,
    cronOject: CronHelper.EVERY_DAY_AT_4AM,
  });
});
