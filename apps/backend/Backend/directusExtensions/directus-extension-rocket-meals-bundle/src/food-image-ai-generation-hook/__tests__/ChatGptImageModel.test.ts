import { describe, expect, it, jest } from '@jest/globals';
import {
  CHAT_GPT_IMAGE_DEFAULT_MODEL,
  ChatGptImageQuality,
  getChatGptImageModels,
  ImageRawGeneratorChatGpt,
  isChatGptModelNotFoundError,
} from '../../helpers/ai/image/ImageRawGeneratorChatGpt';

function createGenerator(unknownModels: string[]) {
  const generator = new ImageRawGeneratorChatGpt({ apiKey: 'test', models: getChatGptImageModels() });
  const calls: { model: string; quality: string }[] = [];
  const generate = jest.fn(async (params: any) => {
    calls.push({ model: params.model, quality: params.quality });
    if (unknownModels.includes(params.model)) {
      throw new Error(`400 The model '${params.model}' does not exist.`);
    }
    return { data: [{ b64_json: Buffer.from('png').toString('base64') }] };
  });
  (generator as any).openai = { images: { generate } };
  return { generator, calls };
}

describe('ChatGPT image model', () => {
  it('uses the cheapest model and quality by default, none OpenAI shut down', () => {
    expect(CHAT_GPT_IMAGE_DEFAULT_MODEL).toBe('gpt-image-2');
    expect(['gpt-image-1', 'gpt-image-1-mini', 'gpt-image-1.5', 'dall-e-2', 'dall-e-3']).not.toContain(CHAT_GPT_IMAGE_DEFAULT_MODEL);
  });

  it('puts the model from the env first and keeps the defaults as fallback', () => {
    expect(getChatGptImageModels(' gpt-image-2.6-sunburst ')).toEqual(['gpt-image-2.6-sunburst', 'gpt-image-2', 'gpt-image-2.6-flare']);
    expect(getChatGptImageModels('gpt-image-2')).toEqual(['gpt-image-2', 'gpt-image-2.6-flare']);
    expect(getChatGptImageModels(undefined)).toEqual(['gpt-image-2', 'gpt-image-2.6-flare']);
  });

  it('generates with gpt-image-2 in low quality', async () => {
    const { generator, calls } = createGenerator([]);
    await generator.generateImage('Erbsen');
    expect(calls).toEqual([{ model: 'gpt-image-2', quality: ChatGptImageQuality.LOW }]);
  });

  it('falls back to the next model once OpenAI shut one down, and stays on it', async () => {
    const { generator, calls } = createGenerator(['gpt-image-2']);
    await generator.generateImage('Erbsen');
    await generator.generateImage('Pommes');
    expect(calls.map(call => call.model)).toEqual(['gpt-image-2', 'gpt-image-2.6-flare', 'gpt-image-2.6-flare']);
  });

  it('fails with a model error when no model exists any more', async () => {
    const { generator } = createGenerator(['gpt-image-2', 'gpt-image-2.6-flare']);
    const error = await generator.generateImage('Erbsen').catch(err => err);
    expect(isChatGptModelNotFoundError(error)).toBe(true);
  });

  it('detects the error of an unknown or shut down model', () => {
    expect(isChatGptModelNotFoundError(new Error("400 The model 'gpt-image-1-mini' does not exist."))).toBe(true);
    expect(isChatGptModelNotFoundError({ code: 'model_not_found', message: 'x' })).toBe(true);
    expect(isChatGptModelNotFoundError(new Error('400 Your request was rejected by the safety system'))).toBe(false);
    expect(isChatGptModelNotFoundError(undefined)).toBe(false);
  });
});
