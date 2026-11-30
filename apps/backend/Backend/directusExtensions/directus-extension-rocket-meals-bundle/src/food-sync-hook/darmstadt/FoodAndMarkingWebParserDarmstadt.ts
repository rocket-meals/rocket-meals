import {CanteensTypeForParser, FoodoffersTypeForParser, FoodParserHelper, FoodParserInterface, FoodsInformationTypeForParser} from '../FoodParserInterface';
import {MarkingParserInterface, MarkingsTypeForParser} from '../MarkingParserInterface';
import {DarmstadtMenuPage, FoodWebParserDarmstadtParseHtml} from './FoodWebParserDarmstadtParseHtml';

export interface FoodWebParserDarmstadtReadHtmlFiles {
  getMenuPages(): Promise<DarmstadtMenuPage[]>;
}

/**
 * Reads the menu pages of the Studierendenwerk Darmstadt website. Each page lists the current
 * week (Monday to Friday) of one location, the location of every dish is part of the dish
 * (e.g. "Mensa" or "Bistro - Bistro" at the Lichtwiese).
 */
export class FoodWebParserDarmstadtWebReader implements FoodWebParserDarmstadtReadHtmlFiles {
  static readonly BASE_URL = 'https://studierendenwerkdarmstadt.de/hochschulgastronomie/speisen/';
  static readonly PAGES: { pageKey: string; pageName: string }[] = [
    {pageKey: 'stadtmitte', pageName: 'Stadtmitte'},
    {pageKey: 'lichtwiese', pageName: 'Lichtwiese'},
    {pageKey: 'schoefferstrasse', pageName: 'Schöfferstraße'},
    {pageKey: 'schoeffers', pageName: 'Schöffers'},
    {pageKey: 'dieburg', pageName: 'Dieburg'},
  ];

  async getMenuPages(): Promise<DarmstadtMenuPage[]> {
    const pages: DarmstadtMenuPage[] = [];
    for (const page of FoodWebParserDarmstadtWebReader.PAGES) {
      const html = await this.fetchPage(page.pageKey); // NOSONAR S9382 - sequential on purpose: one HTTP request per page to the Studierendenwerk website, avoid hammering the external server
      if (html) {
        pages.push({...page, html});
      }
    }
    return pages;
  }

  private async fetchPage(pageKey: string): Promise<string | undefined> {
    const url = FoodWebParserDarmstadtWebReader.BASE_URL + pageKey + '/';
    try {
      const response = await fetch(url);
      if (!response.ok) {
        console.log(`Darmstadt food parser: failed to fetch ${url}, status: ${response.status}`);
        return undefined;
      }
      return await response.text();
    } catch (error) {
      console.log(`Darmstadt food parser: error fetching ${url}: ${error}`);
      return undefined;
    }
  }
}

export class FoodAndMarkingWebParserDarmstadt implements FoodParserInterface, MarkingParserInterface {
  private readonly reader: FoodWebParserDarmstadtReadHtmlFiles;
  private readonly state: { pages: DarmstadtMenuPage[] } = {pages: []};

  constructor(reader?: FoodWebParserDarmstadtReadHtmlFiles) {
    this.reader = reader ?? new FoodWebParserDarmstadtWebReader();
  }

  async createNeededData(_markingsJSONList?: MarkingsTypeForParser[]): Promise<void> {
    if (this.state.pages.length === 0) {
      this.state.pages = await this.reader.getMenuPages();
    }
  }

  getCanteensList(): Promise<CanteensTypeForParser[]> {
    return Promise.resolve(FoodWebParserDarmstadtParseHtml.getCanteens(this.state.pages));
  }

  async getFoodsListForParser(): Promise<FoodsInformationTypeForParser[]> {
    return FoodParserHelper.getFoodsListFromFoodoffersList(await this.getFoodoffersForParser());
  }

  getFoodoffersForParser(): Promise<FoodoffersTypeForParser[]> {
    return Promise.resolve(FoodWebParserDarmstadtParseHtml.getFoodoffers(this.state.pages));
  }

  shouldCreateNewMarkingsWhenTheyDoNotExistYet(): boolean {
    return true;
  }

  getMarkingsJSONList(): Promise<MarkingsTypeForParser[]> {
    return Promise.resolve(FoodWebParserDarmstadtParseHtml.getMarkingsJSONList(this.state.pages));
  }
}
