import { describe, expect, it } from '@jest/globals';
import { CHAT_GPT_IMAGE_DEFAULT_MODEL, isChatGptModelNotFoundError } from '../../helpers/ai/image/ImageRawGeneratorChatGpt';

describe('ChatGPT image model', () => {
  it('no longer uses a model OpenAI shut down', () => {
    expect(['gpt-image-1', 'gpt-image-1-mini', 'dall-e-2', 'dall-e-3']).not.toContain(CHAT_GPT_IMAGE_DEFAULT_MODEL);
  });

  it('detects the error of an unknown or shut down model', () => {
    expect(isChatGptModelNotFoundError(new Error("400 The model 'gpt-image-1-mini' does not exist."))).toBe(true);
    expect(isChatGptModelNotFoundError({ code: 'model_not_found', message: 'x' })).toBe(true);
  });

  it('does not stop the run for other errors', () => {
    expect(isChatGptModelNotFoundError(new Error('400 Your request was rejected by the safety system'))).toBe(false);
    expect(isChatGptModelNotFoundError(undefined)).toBe(false);
  });
});
