import {describe, expect, it} from '@jest/globals';
import {ImageSafeGeneratorFood} from '../ImageSafeGeneratorFood';

describe('ImageSafeGeneratorFood.buildPrompt', () => {
  it('asks for exactly the named food and forbids additions', () => {
    const prompt = ImageSafeGeneratorFood.buildPrompt('  Erbsen ');
    expect(prompt).toContain('"Erbsen"');
    expect(prompt).toContain('Show ONLY what the name describes');
    expect(prompt).toContain('no side dishes');
    expect(prompt).toContain('no fries');
    expect(prompt).not.toContain('typical cafeteria meal');
  });
});
