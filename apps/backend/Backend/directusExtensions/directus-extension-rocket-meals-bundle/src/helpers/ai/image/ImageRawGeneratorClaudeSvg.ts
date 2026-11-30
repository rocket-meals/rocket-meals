import Anthropic from '@anthropic-ai/sdk';
import {ImageRawGeneratorInterface} from './ImageRawGenerator';
import {PuppeteerGenerator} from '../../pdf/PuppeteerGenerator';
import {StringHelper} from 'repo-depkit-common';

export const CLAUDE_FOOD_IMAGE_DEFAULT_MODEL = 'claude-opus-5-5';
const IMAGE_SIZE = 1024;

const SYSTEM_PROMPT = [
  'You draw food illustrations for a university canteen app.',
  'Answer with exactly one complete SVG document and nothing else: no explanation, no markdown fence.',
  `The SVG has viewBox="0 0 ${IMAGE_SIZE} ${IMAGE_SIZE}", width="${IMAGE_SIZE}" and height="${IMAGE_SIZE}".`,
  'Style: a friendly, appetizing flat illustration seen slightly from above. The dish lies on a white plate or in a bowl that fills about 70 percent of the image, on a calm, softly colored background.',
  'Use gradients and simple shapes for texture, natural food colors, soft shadows. Draw every main component the name mentions (e.g. the side dish and the sauce) so the dish is recognizable.',
  'No text, no letters, no numbers, no logos, no people, no external images or fonts, no scripts.',
].join('\n');

/**
 * Generates a food image with Claude: Claude cannot output raster images, so it draws the dish
 * as SVG, which is rendered to a PNG with the Chromium that already runs for the PDF export
 * (PuppeteerGenerator). The result is an illustration, not a photo.
 */
export class ImageRawGeneratorClaudeSvg implements ImageRawGeneratorInterface {
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(props: { apiKey: string; model?: string | null }) {
    this.client = new Anthropic({apiKey: props.apiKey});
    this.model = props.model?.trim() || CLAUDE_FOOD_IMAGE_DEFAULT_MODEL;
  }

  /** @param foodName Name of the dish, e.g. "Süßkartoffelpfanne mit Kürbiskernen und Tomaten" */
  async generateImage(foodName: string): Promise<Buffer<ArrayBuffer>> {
    const svg = await this.generateSvg(foodName);
    return await PuppeteerGenerator.renderSvgToPng(svg, IMAGE_SIZE);
  }

  async generateSvg(foodName: string): Promise<string> {
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      output_config: {effort: 'low'},
      // On a refusal the API retries with a fallback model in the same call
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: SYSTEM_PROMPT,
      messages: [{role: 'user', content: `Draw this dish: ${foodName}`}],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error(`Claude declined to draw "${foodName}": ${response.stop_details?.explanation ?? 'no explanation'}`);
    }
    if (response.stop_reason === 'max_tokens') {
      throw new Error(`The SVG for "${foodName}" was cut off (max_tokens)`);
    }
    const text = response.content.map(block => (block.type === 'text' ? block.text : '')).join('');
    return ImageRawGeneratorClaudeSvg.extractSvg(text);
  }

  /** Takes the SVG out of the answer and removes everything that could run code or load something. */
  static extractSvg(text: string): string {
    const match = /<svg[\s\S]*<\/svg>/i.exec(text);
    if (!match) {
      throw new Error('Claude returned no SVG');
    }
    const removals: { find: string; replace: string }[] = [
      {find: String.raw`<script[\s\S]*?<\/script>`, replace: ''},
      {find: String.raw`<foreignObject[\s\S]*?<\/foreignObject>`, replace: ''},
      {find: String.raw`\son\w+\s*=\s*("[^"]*"|'[^']*')`, replace: ''},
      // Only references inside the SVG (href="#gradient") stay, nothing is loaded from outside
      {find: String.raw`(href\s*=\s*)("|')(?!#)[^"']*\2`, replace: '$1$2#$2'},
    ];
    return removals.reduce((svg, removal) => StringHelper.replaceAllWithOptions({str: svg, find: removal.find, replace: removal.replace, flags: 'gi'}), match[0]);
  }
}
