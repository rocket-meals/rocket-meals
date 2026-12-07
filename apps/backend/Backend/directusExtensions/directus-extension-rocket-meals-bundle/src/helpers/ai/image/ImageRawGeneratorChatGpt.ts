import OpenAI from 'openai';
import {ImageRawGeneratorInterface} from "./ImageRawGenerator";

/**
 * OpenAI shut down gpt-image-1 (Oct 23, 2026), gpt-image-1-mini and gpt-image-1.5 (Dec 1, 2026) and dall-e-2/3
 * (May 12, 2026), see https://developers.openai.com/api/docs/deprecations. Since then every call with
 * gpt-image-1-mini answered "400 The model 'gpt-image-1-mini' does not exist" and no food got an image.
 *
 * gpt-image-2 at quality "low" is the cheapest model with an official price (about $0.006 per 1024x1024 image,
 * Dec 2026). OpenAI shuts it down on Feb 10, 2027, after that the generator falls back to gpt-image-2.6-flare,
 * OpenAI's fast replacement, without a code change. OPENAI_IMAGE_MODEL puts another model first.
 */
export enum ChatGptImage_MODEL {
    GPT_IMAGE_2 = "gpt-image-2",
    GPT_IMAGE_2_6_FLARE = "gpt-image-2.6-flare",
    GPT_IMAGE_2_6_SUNBURST = "gpt-image-2.6-sunburst",
}

/** Tried in this order: the next one is used once OpenAI says a model does not exist (any more). */
export const CHAT_GPT_IMAGE_DEFAULT_MODELS: string[] = [ChatGptImage_MODEL.GPT_IMAGE_2, ChatGptImage_MODEL.GPT_IMAGE_2_6_FLARE];

export const CHAT_GPT_IMAGE_DEFAULT_MODEL = CHAT_GPT_IMAGE_DEFAULT_MODELS[0]!;

/** The models to try: the one from the env first (if set), then the defaults, each only once. */
export function getChatGptImageModels(preferredModel?: string | null): string[] {
    const preferred = preferredModel?.trim();
    return Array.from(new Set([...(preferred ? [preferred] : []), ...CHAT_GPT_IMAGE_DEFAULT_MODELS]));
}

/** Whether an error of the OpenAI API says that the model is unknown or shut down, so every further call fails too. */
export function isChatGptModelNotFoundError(err: unknown): boolean {
    const message = (err as { message?: unknown })?.message;
    const code = (err as { code?: unknown })?.code;
    return code === 'model_not_found' || (typeof message === 'string' && /model .* does not exist/i.test(message));
}

/**
 * The size of the generated images. Must be one of 1024x1024, 1536x1024 (landscape), 1024x1536 (portrait), or auto (default value) for gpt-image-1,
 * one of 256x256, 512x512, or 1024x1024 for dall-e-2,
 * and one of 1024x1024, 1792x1024, or 1024x1792 for dall-e-3.
 */
enum ChatGptImage_MODEL_GptImage1_GenerationOptionImageSize {
    SIZE_1024x1024 = "1024x1024",
    SIZE_1536x1024 = "1536x1024",
    SIZE_1024x1536 = "1024x1536",
    SIZE_AUTO = "auto"
}

enum ChatGptImage_MODEL_DallE2_GenerationOptionImageSize {
    SIZE_256x256 = "256x256",
    SIZE_512x512 = "512x512",
    SIZE_1024x1024 = "1024x1024"
}

enum ChatGptImage_MODEL_DallE3_GenerationOptionImageSize {
    SIZE_1024x1024 = "1024x1024",
    SIZE_1792x1024 = "1792x1024",
    SIZE_1024x1792 = "1024x1792"
}

/**
 * GptImage1 - 1024x1024
 * - Time: 22.4
 * - Time: 46.7
 *
 */

/**
 * Image generation cost: https://platform.openai.com/docs/pricing#image-generation
 * 04.11.2025
 * Prices per image.
 * Model	          Quality	1024 x 1024	  1024 x 1536	  1536 x 1024
 * GPT Image 1	      Low	    $0.011	      $0.016	      $0.016
 *                    Medium	$0.042	      $0.063	      $0.063
 *                    High	    $0.167	      $0.25	          $0.25
 * GPT Image 1 Mini	  Low	    $0.005	      $0.006	      $0.006
 *                    Medium	$0.011	      $0.015	      $0.015
 *                    High	    $0.036	      $0.052	      $0.052
 */


/**
 * Coole idee eigentlich
 */

export enum ChatGptImageQuality {
    LOW = "low",
    MEDIUM = "medium",
    HIGH = "high"
}

export type FoodImageGeneratorChatGptProps = {
    apiKey: string;
    /** OpenAI image model ids, tried in order (see getChatGptImageModels). Defaults to CHAT_GPT_IMAGE_DEFAULT_MODELS. */
    models?: string[];
    /** Defaults to low, the cheapest. */
    quality?: ChatGptImageQuality
}
export class ImageRawGeneratorChatGpt implements ImageRawGeneratorInterface{

    private readonly props: FoodImageGeneratorChatGptProps;
    protected openai: OpenAI;
    /** Index into the models: moves on when OpenAI says a model does not exist, for all further images of this run. */
    private readonly modelState = { index: 0 };

  constructor(props: FoodImageGeneratorChatGptProps) {
    this.props = props;
    this.openai = new OpenAI({ apiKey: props.apiKey });
  }

  /**
   * Takes around 20-30 seconds to generate an image.
   * @param prompt
   * @param food_description
   */
  getCurrentModel(): string | undefined {
    const models = this.props.models?.length ? this.props.models : CHAT_GPT_IMAGE_DEFAULT_MODELS;
    return models[this.modelState.index];
  }

  async generateImage(prompt: string): Promise<Buffer<ArrayBuffer>> {
    const quality = this.props.quality || ChatGptImageQuality.LOW;
    const model = this.getCurrentModel();
    if (!model) {
      throw new Error("400 The model 'none' does not exist: every configured OpenAI image model was rejected.");
    }

    const result = await this.openai.images.generate({
      model: model,
      prompt: prompt,
      size: ChatGptImage_MODEL_GptImage1_GenerationOptionImageSize.SIZE_1024x1024,
      quality: quality,
    }).catch(async (err: unknown) => {
      if (!isChatGptModelNotFoundError(err)) {
        throw err;
      }
      console.warn(`OpenAI image model ${model} does not exist, trying the next one`);
      this.modelState.index += 1;
      return null;
    });
    if (result === null) {
      return this.generateImage(prompt);
    }
    //console.log("Received image generation response.");

    //console.log(`Image generation token usage - Input: ${result.usage?.input_tokens}, Output: ${result.usage?.output_tokens}, Total: ${result.usage?.total_tokens}`);

// Save the image to a file
    const resultData = result?.data?.[0];
    const image_base64 = resultData?.b64_json;
    if (image_base64) {
      //console.log("Image data received, saving to file.");
      const image_bytes = Buffer.from(image_base64, "base64");
      return image_bytes;
    }

    throw new Error("Image generation failed, no image data received.");
  }

}
