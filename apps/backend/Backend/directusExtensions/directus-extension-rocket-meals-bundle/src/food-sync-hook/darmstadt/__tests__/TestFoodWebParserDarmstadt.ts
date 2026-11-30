import {describe, expect, it} from '@jest/globals';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {FoodAndMarkingWebParserDarmstadt, FoodWebParserDarmstadtReadHtmlFiles} from '../FoodAndMarkingWebParserDarmstadt';
import {DarmstadtMenuPage, FoodWebParserDarmstadtParseHtml} from '../FoodWebParserDarmstadtParseHtml';
import {LanguageCodes} from 'repo-depkit-common';

// Saved excerpts of the website from 30.11.2026 (menu part only, SVG icons removed)
class SavedPagesReader implements FoodWebParserDarmstadtReadHtmlFiles {
  getMenuPages(): Promise<DarmstadtMenuPage[]> {
    const read = (file: string) => readFileSync(join(__dirname, '..', 'speiseplaene', file), 'utf-8');
    return Promise.resolve([
      {pageKey: 'stadtmitte', pageName: 'Stadtmitte', html: read('stadtmitte.html')},
      {pageKey: 'lichtwiese', pageName: 'Lichtwiese', html: read('lichtwiese.html')},
    ]);
  }
}

async function getParser(): Promise<FoodAndMarkingWebParserDarmstadt> {
  const parser = new FoodAndMarkingWebParserDarmstadt(new SavedPagesReader());
  await parser.createNeededData();
  return parser;
}

describe('FoodAndMarkingWebParserDarmstadt', () => {
  it('finds one canteen per location', async () => {
    const canteens = await (await getParser()).getCanteensList();
    expect(canteens).toEqual([
      {external_identifier: 'darmstadt_stadtmitte_otto_berndt_halle', alias: 'Stadtmitte Otto-Berndt-Halle'},
      {external_identifier: 'darmstadt_lichtwiese_mensa', alias: 'Lichtwiese Mensa'},
      {external_identifier: 'darmstadt_lichtwiese_bistro_bistro', alias: 'Lichtwiese Bistro'},
    ]);
  });

  it('parses the foodoffers of the whole week with date, price and markings', async () => {
    const foodoffers = await (await getParser()).getFoodoffersForParser();
    expect(foodoffers.length).toBeGreaterThan(100);

    const pizza = foodoffers.find(offer => offer.basicFoodofferData.alias === 'Pizza Marinara mit Tomatensauce');
    expect(pizza).toBeDefined();
    expect(pizza!.date).toEqual({day: 30, month: 11, year: 2026});
    expect(pizza!.basicFoodofferData.price_student).toBe(2.1);
    expect(pizza!.canteen_external_identifier).toBe('darmstadt_stadtmitte_otto_berndt_halle');
    expect(pizza!.marking_external_identifiers).toEqual(['darmstadt_A1', 'darmstadt_A4', 'darmstadt_category_2']);
    expect(pizza!.translations?.[LanguageCodes.DE]?.name).toBe('Pizza Marinara mit Tomatensauce');

    const dates = new Set(foodoffers.map(offer => `${offer.date?.day}.${offer.date?.month}`));
    expect([...dates]).toEqual(['30.11', '1.12', '2.12', '3.12', '4.12']);
  });

  it('gives the same dish the same food on every day', async () => {
    const parser = await getParser();
    const foodoffers = await parser.getFoodoffersForParser();
    const foods = await parser.getFoodsListForParser();
    expect(foods.length).toBeLessThan(foodoffers.length);
    expect(foods.every(food => food.basicFoodData.id.startsWith('darmstadt_'))).toBe(true);
  });

  it('creates the allergen, additive and category markings in German and English', async () => {
    const markings = await (await getParser()).getMarkingsJSONList();
    const wheat = markings.find(marking => marking.external_identifier === 'darmstadt_A1');
    expect(wheat?.short_code).toBe('A1');
    expect(wheat?.translations[LanguageCodes.EN]?.name).toBe('Wheat');
    const vegan = markings.find(marking => marking.external_identifier === 'darmstadt_category_2');
    expect(vegan?.translations[LanguageCodes.DE]?.name).toBe('Vegan');
    expect(vegan?.translations[LanguageCodes.EN]?.name).toBe('Vegan');
  });

  it('only removes brackets that hold marking codes', () => {
    expect(FoodWebParserDarmstadtParseHtml.splitTitleAndMarkingCodes('Süßkartoffelpfanne (H1,L,3) mit Dip (G)')).toEqual({name: 'Süßkartoffelpfanne mit Dip', codes: ['H1', 'L', '3', 'G']});
    expect(FoodWebParserDarmstadtParseHtml.splitTitleAndMarkingCodes('Bowl (vegan) mit Tofu')).toEqual({name: 'Bowl (vegan) mit Tofu', codes: []});
  });
});
