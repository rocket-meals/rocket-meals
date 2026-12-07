import OpenAI from 'openai';
import {ImageRawGeneratorInterface} from "./ImageRawGenerator";

/**
 * OpenAI shut down gpt-image-1 (Oct 23, 2026), gpt-image-1-mini (Dec 1, 2026) and dall-e-2/3 (May 12, 2026),
 * see https://developers.openai.com/api/docs/deprecations. Since then every call with gpt-image-1-mini
 * answered "400 The model 'gpt-image-1-mini' does not exist" and no food got an image.
 * Flare is OpenAI's fast replacement for gpt-image-1-mini, sunburst the one for higher quality.
 */
export enum ChatGptImage_MODEL {
    GPT_IMAGE_2_6_FLARE = "gpt-image-2.6-flare",
    GPT_IMAGE_2_6_SUNBURST = "gpt-image-2.6-sunburst",
}

export const CHAT_GPT_IMAGE_DEFAULT_MODEL = ChatGptImage_MODEL.GPT_IMAGE_2_6_FLARE;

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
    /** Any OpenAI image model id, defaults to CHAT_GPT_IMAGE_DEFAULT_MODEL. */
    model?: string;
    quality?: ChatGptImageQuality
}
export class ImageRawGeneratorChatGpt implements ImageRawGeneratorInterface{

    private readonly props: FoodImageGeneratorChatGptProps;
    protected openai: OpenAI;

  constructor(props: FoodImageGeneratorChatGptProps) {
    this.props = props;
    this.openai = new OpenAI({ apiKey: props.apiKey });
  }

  /**
   * Takes around 20-30 seconds to generate an image.
   * @param prompt
   * @param food_description
   */
  async generateImage(prompt: string): Promise<Buffer<ArrayBuffer>> {
      const model = this.props.model || CHAT_GPT_IMAGE_DEFAULT_MODEL;
      const quality = this.props.quality || ChatGptImageQuality.MEDIUM;

    const result = await this.openai.images.generate({
      model: model,
      prompt: prompt,
      size: ChatGptImage_MODEL_GptImage1_GenerationOptionImageSize.SIZE_1024x1024,
      quality: quality,
    });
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
