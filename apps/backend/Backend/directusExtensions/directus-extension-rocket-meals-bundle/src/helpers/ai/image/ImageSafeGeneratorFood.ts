import {ImageGeneratorProps, ImageSafeGenerator} from "./ImageSafeGenerator";

export class ImageSafeGeneratorFood extends ImageSafeGenerator{

  constructor(props: ImageGeneratorProps) {
    super(props);
  }

  /**
   * The model used to turn every name into a full plate ("Erbsen" got a schnitzel and potatoes,
   * "Pizza Kebab" got fries). The prompt now asks for exactly what the name says and nothing else.
   */
  static buildPrompt(foodName: string): string {
    return [
      `A realistic photo of exactly this university canteen food item: "${foodName.trim()}".`,
      'Show ONLY what the name describes. Do not add anything that is not in the name: no side dishes, no extra vegetables, no fries, no salad, no sauce, no bread, no drinks, no garnish, no cutlery.',
      'If the name is a single component (for example "Erbsen" or "Pommes Frites"), show only that one component as a canteen portion. If the name lists components (with "mit", "und", "dazu", "an"), show exactly those components.',
      'Serve it the way a canteen would: on a plain white plate, soups and stews in a white bowl, desserts in a small glass or bowl, drinks in a glass.',
      'Neutral light background, natural daylight, soft shadows, realistic textures and colors, natural portion size, slightly imperfect presentation, viewed from above at a 45 degree angle.',
      'No text, no labels, no people, no hands, no logos.',
    ].join(' ');
  }

  public async generateImage(food_description: string): Promise<Buffer<ArrayBuffer>> {
    return super.generateImage(ImageSafeGeneratorFood.buildPrompt(food_description));
  }

}
