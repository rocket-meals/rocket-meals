import {CheerioAPI, load} from 'cheerio';
import {FoodofferDateType, FoodoffersTypeForParser, FoodofferTypeWithBasicData} from '../FoodParserInterface';
import {MarkingsTypeForParser} from '../MarkingParserInterface';
import {LanguageCodes, StringHelper} from 'repo-depkit-common';
import {MarkingTranslationFields} from '../MarkingTranslationFields';
import {HashHelper} from '../../helpers/HashHelper';

/**
 * One menu page of the Studierendenwerk Darmstadt website, e.g.
 * https://studierendenwerkdarmstadt.de/hochschulgastronomie/speisen/stadtmitte/
 */
export type DarmstadtMenuPage = {
  /** Last path segment of the page, e.g. "stadtmitte" */
  pageKey: string;
  /** Readable name of the location, e.g. "Stadtmitte" */
  pageName: string;
  html: string;
};

export type DarmstadtCanteen = {
  external_identifier: string;
  alias: string;
};

/**
 * Prefix for every external identifier this parser creates (canteens, foods, markings), so
 * Darmstadt data never collides with the data of another parser on the same server.
 */
export const DARMSTADT_EXTERNAL_IDENTIFIER_PREFIX = 'darmstadt_';

type MarkingLegendEntry = { de: string; en: string };

/**
 * Allergens and additives from the legend of the weekly menu PDF ("Allergene und Zusatzstoffe").
 * The HTML page only shows the codes, e.g. "Pizza Marinara mit Tomatensauce (A1,A4)".
 */
const MARKING_LEGEND: Record<string, MarkingLegendEntry> = {
  A: {de: 'Glutenhaltiges Getreide', en: 'Gluten containing grains'},
  A1: {de: 'Weizen', en: 'Wheat'},
  A2: {de: 'Dinkel', en: 'Spelt'},
  A3: {de: 'Roggen', en: 'Rye'},
  A4: {de: 'Gerste', en: 'Barley'},
  A5: {de: 'Hafer', en: 'Oats'},
  B: {de: 'Krebstiere und Krebstiererzeugnisse', en: 'Crustaceans and crustacean products'},
  C: {de: 'Eier und Eierzeugnisse', en: 'Eggs and egg products'},
  D: {de: 'Fisch und Fischerzeugnisse', en: 'Fish and fish products'},
  E: {de: 'Erdnüsse und Erdnusserzeugnisse', en: 'Peanuts and peanut products'},
  F: {de: 'Soja und Sojaerzeugnisse', en: 'Soybeans'},
  G: {de: 'Milch und Milcherzeugnisse', en: 'Milk and milk products'},
  H: {de: 'Schalenfrüchte', en: 'Nuts'},
  H1: {de: 'Mandeln', en: 'Almonds'},
  H2: {de: 'Haselnüsse', en: 'Hazelnuts'},
  H3: {de: 'Walnüsse', en: 'Walnuts'},
  H4: {de: 'Cashewnüsse', en: 'Cashew nuts'},
  H5: {de: 'Pekannüsse', en: 'Pecan nuts'},
  H6: {de: 'Paranüsse', en: 'Brazil nuts'},
  H7: {de: 'Pistazien', en: 'Pistachio nuts'},
  H8: {de: 'Macadamianüsse', en: 'Macadamia nuts'},
  I: {de: 'Sellerie und Sellerieerzeugnisse', en: 'Celery and celery products'},
  J: {de: 'Senf und Senferzeugnisse', en: 'Mustard and mustard products'},
  K: {de: 'Sesamsamen und Sesamsamenerzeugnisse', en: 'Sesame and sesame products'},
  L: {de: 'Schwefeldioxid und Sulfite', en: 'Sulfur dioxides and sulfides'},
  M: {de: 'Lupinen und Lupinenerzeugnisse', en: 'Lupines'},
  N: {de: 'Weichtiere (Mollusken)', en: 'Molluscs'},
  '1': {de: 'Lebensmittelfarbe', en: 'Food colouring'},
  '2': {de: 'Konservierungsstoffe', en: 'Preservatives'},
  '3': {de: 'Antioxidationsmittel', en: 'Antioxidants'},
  '4': {de: 'Geschmacksverstärker', en: 'Flavour enhancer'},
  '5': {de: 'Geschwefelt', en: 'Sulfides'},
  '6': {de: 'Geschwärzt', en: 'Blackened'},
  '7': {de: 'Gewachst', en: 'Waxed'},
  '8': {de: 'Phosphat', en: 'Phosphates'},
  '9': {de: 'Süßungsmittel', en: 'Sweeteners'},
  '10': {de: 'Phenylalaninquelle', en: 'Phenylalanine'},
};

/**
 * English names of the food categories ("data-cat" of a menu item). The German names are read
 * from the filter list of the page, these are only used for the English translation.
 */
const CATEGORY_NAMES_EN: Record<string, string> = {
  Vegan: 'Vegan',
  Vegetarisch: 'Vegetarian',
  Fisch: 'Fish',
  Wild: 'Deer',
  'Geflügel / Fisch': 'Poultry / Fish',
  Geflügel: 'Poultry',
  'Schwein / Fisch': 'Pork / Fish',
  'Schwein / Geflügel': 'Pork / Poultry',
  'Vegan / Schwein': 'Vegan / Pork',
  Schwein: 'Pork',
  'Rind / Schwein': 'Beef / Pork',
  Rind: 'Beef',
  'Lamm / Schaf': 'Lamb / Sheep',
  Kalb: 'Veal',
};

/** One code inside the brackets of a title, e.g. "A1", "H", "3" or "10". */
const MARKING_CODE_PATTERN = /^(?:[A-N]\d?|\d{1,2})$/;
/** A bracket group that only holds marking codes, e.g. "(H1,L,3)". */
const MARKING_BRACKET_PATTERN = /\(([A-N0-9,\s]{1,60})\)/g;

export class FoodWebParserDarmstadtParseHtml {
  static getMarkingExternalIdentifierForCode(code: string): string {
    return DARMSTADT_EXTERNAL_IDENTIFIER_PREFIX + code;
  }

  static getMarkingExternalIdentifierForCategory(categoryId: string): string {
    return DARMSTADT_EXTERNAL_IDENTIFIER_PREFIX + 'category_' + categoryId;
  }

  static getCanteenExternalIdentifier(pageKey: string, location: string): string {
    return DARMSTADT_EXTERNAL_IDENTIFIER_PREFIX + pageKey + '_' + FoodWebParserDarmstadtParseHtml.slugify(location);
  }

  /**
   * Canteen name shown in the app: the page name, plus the location when it says more than
   * "Mensa", e.g. "Stadtmitte Otto-Berndt-Halle", "Lichtwiese Mensa", "Lichtwiese Bistro"
   * (the website calls the bistro "Bistro - Bistro").
   */
  static getCanteenAlias(pageName: string, location: string): string {
    const locationParts = location.split(' - ').map(part => part.trim()).filter(part => part.length > 0);
    const uniqueParts = locationParts.filter((part, index) => locationParts.indexOf(part) === index);
    return `${pageName} ${uniqueParts.join(' ')}`.trim();
  }

  static getMarkingsJSONList(pages: DarmstadtMenuPage[]): MarkingsTypeForParser[] {
    const markings: MarkingsTypeForParser[] = [];
    for (const code of Object.keys(MARKING_LEGEND)) {
      const legendEntry = MARKING_LEGEND[code]!;
      markings.push({
        external_identifier: FoodWebParserDarmstadtParseHtml.getMarkingExternalIdentifierForCode(code),
        alias: legendEntry.de,
        short_code: code,
        translations: {
          [LanguageCodes.DE]: {[MarkingTranslationFields.TRANSLATION_FIELD_NAME]: legendEntry.de},
          [LanguageCodes.EN]: {[MarkingTranslationFields.TRANSLATION_FIELD_NAME]: legendEntry.en},
        },
        excluded_by_markings: [],
      });
    }

    const categories = FoodWebParserDarmstadtParseHtml.getCategoryNames(pages);
    for (const categoryId of Object.keys(categories)) {
      const nameDe = categories[categoryId]!;
      markings.push({
        external_identifier: FoodWebParserDarmstadtParseHtml.getMarkingExternalIdentifierForCategory(categoryId),
        alias: nameDe,
        short_code: nameDe,
        translations: {
          [LanguageCodes.DE]: {[MarkingTranslationFields.TRANSLATION_FIELD_NAME]: nameDe},
          [LanguageCodes.EN]: {[MarkingTranslationFields.TRANSLATION_FIELD_NAME]: CATEGORY_NAMES_EN[nameDe] ?? nameDe},
        },
        excluded_by_markings: [],
      });
    }
    return markings;
  }

  /** Category id ("data-cat") to German name, read from the filter list of the pages. */
  static getCategoryNames(pages: DarmstadtMenuPage[]): Record<string, string> {
    const categories: Record<string, string> = {};
    for (const page of pages) {
      const $ = load(page.html);
      $('.fmc-filter-items li[data-cat]').each((_index, element) => {
        const categoryId = $(element).attr('data-cat')?.trim();
        const name = $(element).find('.fmc-filter-name').text().trim();
        if (categoryId && name && !categories[categoryId]) {
          categories[categoryId] = name;
        }
      });
    }
    return categories;
  }

  static getCanteens(pages: DarmstadtMenuPage[]): DarmstadtCanteen[] {
    const canteens: DarmstadtCanteen[] = [];
    const seen = new Set<string>();
    for (const page of pages) {
      const $ = load(page.html);
      $('li.fmc-item .fmc-item-location').each((_index, element) => {
        const location = $(element).text().trim();
        const external_identifier = FoodWebParserDarmstadtParseHtml.getCanteenExternalIdentifier(page.pageKey, location);
        if (location && !seen.has(external_identifier)) {
          seen.add(external_identifier);
          canteens.push({external_identifier, alias: FoodWebParserDarmstadtParseHtml.getCanteenAlias(page.pageName, location)});
        }
      });
    }
    return canteens;
  }

  static getFoodoffers(pages: DarmstadtMenuPage[]): FoodoffersTypeForParser[] {
    const foodoffers: FoodoffersTypeForParser[] = [];
    for (const page of pages) {
      foodoffers.push(...FoodWebParserDarmstadtParseHtml.getFoodoffersForPage(page));
    }
    return foodoffers;
  }

  static getFoodoffersForPage(page: DarmstadtMenuPage): FoodoffersTypeForParser[] {
    const $ = load(page.html);
    const foodoffers: FoodoffersTypeForParser[] = [];
    $('section.fmc-day').each((_dayIndex, dayElement) => {
      const day = $(dayElement);
      const date = FoodWebParserDarmstadtParseHtml.parseDate(day.find('.fmc-head').first().text());
      if (!date) {
        return;
      }
      day.find('li.fmc-item').each((_itemIndex, itemElement) => {
        const foodoffer = FoodWebParserDarmstadtParseHtml.createFoodoffer($, itemElement, page, date);
        if (foodoffer) {
          foodoffers.push(foodoffer);
        }
      });
    });
    return foodoffers;
  }

  private static createFoodoffer($: CheerioAPI, itemElement: any, page: DarmstadtMenuPage, date: FoodofferDateType): FoodoffersTypeForParser | null {
    const item = $(itemElement);
    const rawTitle = FoodWebParserDarmstadtParseHtml.normalizeWhitespace(item.find('.fmc-item-title').first().text());
    const location = item.find('.fmc-item-location').first().text().trim();
    if (!rawTitle || !location) {
      return null;
    }

    const {name, codes} = FoodWebParserDarmstadtParseHtml.splitTitleAndMarkingCodes(rawTitle);
    if (!name) {
      return null;
    }

    const markingExternalIdentifiers = codes.map(code => FoodWebParserDarmstadtParseHtml.getMarkingExternalIdentifierForCode(code));
    const categoryId = item.attr('data-cat')?.trim();
    if (categoryId) {
      markingExternalIdentifiers.push(FoodWebParserDarmstadtParseHtml.getMarkingExternalIdentifierForCategory(categoryId));
    }

    const price = FoodWebParserDarmstadtParseHtml.parsePrice(item.find('.fmc-item-price').first().text());
    // The website only shows the student price, guests and employees pay more
    // (https://studierendenwerkdarmstadt.de/hochschulgastronomie/preise-fuer-nicht-studierende/).
    const basicFoodofferData: FoodofferTypeWithBasicData = {
      alias: name,
      price_student: price,
      price_employee: null,
      price_guest: null,
      foodoffer_components: [],
    };

    return {
      basicFoodofferData,
      attribute_values: [],
      marking_external_identifiers: [...new Set(markingExternalIdentifiers)],
      category_external_identifier: null,
      date,
      canteen_external_identifier: FoodWebParserDarmstadtParseHtml.getCanteenExternalIdentifier(page.pageKey, location),
      food_id: FoodWebParserDarmstadtParseHtml.getFoodId(name),
      components: [],
      translations: {
        [LanguageCodes.DE]: {name},
      },
    };
  }

  /**
   * Splits "Süßkartoffelpfanne mit Kürbiskernen und Tomaten (H1,L,3)" into the name and the codes
   * ["H1", "L", "3"]. Brackets that are part of the name (e.g. "(vegan)") stay in the name.
   */
  static splitTitleAndMarkingCodes(title: string): { name: string; codes: string[] } {
    const codes: string[] = [];
    const name = StringHelper.replaceAllWithCallback({str: title, find: MARKING_BRACKET_PATTERN, replace: (bracket: string, content: string) => {
      const parts = content.split(',').map(part => part.trim()).filter(part => part.length > 0);
      if (parts.length === 0 || !parts.every(part => MARKING_CODE_PATTERN.test(part))) {
        return bracket;
      }
      for (const part of parts) {
        if (!codes.includes(part)) {
          codes.push(part);
        }
      }
      return ' ';
    }});
    return {name: FoodWebParserDarmstadtParseHtml.normalizeWhitespace(name), codes};
  }

  /** The same dish gets the same food (and with that its ratings and image) on every day and in every canteen. */
  static getFoodId(name: string): string {
    return DARMSTADT_EXTERNAL_IDENTIFIER_PREFIX + HashHelper.hashFromObject({name: name.toLowerCase()});
  }

  static parsePrice(text: string): number | null {
    const match = /(\d{1,3}),(\d{2})/.exec(text);
    if (!match) {
      return null;
    }
    const price = Number.parseFloat(`${match[1]}.${match[2]}`);
    return Number.isNaN(price) ? null : price;
  }

  static parseDate(text: string): FoodofferDateType | null {
    const match = /(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
    if (!match) {
      return null;
    }
    return {
      day: Number.parseInt(match[1]!, 10),
      month: Number.parseInt(match[2]!, 10),
      year: Number.parseInt(match[3]!, 10),
    };
  }

  private static normalizeWhitespace(text: string): string {
    return StringHelper.replaceAllWithOptions({str: text, find: String.raw`\s+`, replace: ' '}).trim();
  }

  private static slugify(text: string): string {
    const lower = text.toLowerCase();
    const umlautsReplaced = [['ä', 'ae'], ['ö', 'oe'], ['ü', 'ue'], ['ß', 'ss']].reduce(
      (current, [find, replace]) => StringHelper.replaceAllLiteralWithOptions({str: current, find: find!, replace: replace!}),
      lower
    );
    const slug = StringHelper.replaceAllWithOptions({str: umlautsReplaced, find: '[^a-z0-9]+', replace: '_'});
    return StringHelper.replaceAllWithOptions({str: slug, find: '^_+|_+$', replace: ''});
  }
}
