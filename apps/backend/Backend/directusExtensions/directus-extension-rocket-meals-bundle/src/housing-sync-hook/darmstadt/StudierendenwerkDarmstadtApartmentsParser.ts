import { load as cheerioLoad } from 'cheerio';
import { ApartmentParserInterface, ApartmentsForParser } from '../ApartmentParserInterface';
import { FetchHelper } from '../../helpers/FetchHelper';

/**
 * Reads the dormitories of the Studierendenwerk Darmstadt from studierendenwerkdarmstadt.de. The
 * page "Wohnheime" links (in its menu) to one page per dormitory. A page with sub pages (Karlshof)
 * is only an overview, its sub pages are the dormitories. Each page has the name as title, the
 * address in the first lines and the facts as text, from which the flags are read.
 */
export class StudierendenwerkDarmstadtApartmentsParser implements ApartmentParserInterface {
  static readonly BASE_URL = 'https://studierendenwerkdarmstadt.de/wohnservice/wohnheime/';

  async getApartmentList(): Promise<ApartmentsForParser[]> {
    const indexHtml = await FetchHelper.fetchPage(StudierendenwerkDarmstadtApartmentsParser.BASE_URL);
    const apartments: ApartmentsForParser[] = [];
    for (const url of StudierendenwerkDarmstadtApartmentsParser.getDormitoryUrls(indexHtml)) {
      const html = await FetchHelper.fetchPage(url); // NOSONAR S9382 - sequential on purpose: one request after the other to the website of the Studierendenwerk
      const apartment = StudierendenwerkDarmstadtApartmentsParser.parseDormitoryPage(url, html);
      if (apartment) {
        apartments.push(apartment);
      }
    }
    return apartments;
  }

  /** Links to dormitory pages, without overview pages that have sub pages. */
  static getDormitoryUrls(indexHtml: string): string[] {
    const $ = cheerioLoad(indexHtml);
    const urls = new Set<string>();
    $('a[href]').each((_index, element) => {
      const href = ($(element).attr('href') ?? '').split('?')[0]!.split('#')[0]!;
      if (href.startsWith(StudierendenwerkDarmstadtApartmentsParser.BASE_URL) && href.length > StudierendenwerkDarmstadtApartmentsParser.BASE_URL.length) {
        urls.add(href.endsWith('/') ? href : href + '/');
      }
    });
    const all = [...urls];
    return all.filter(url => !all.some(other => other !== url && other.startsWith(url))).sort();
  }

  static getSlug(url: string): string {
    return url.substring(StudierendenwerkDarmstadtApartmentsParser.BASE_URL.length).split('/').filter(part => part.length > 0).join('_');
  }

  static parseDormitoryPage(url: string, html: string): ApartmentsForParser | null {
    const $ = cheerioLoad(html);
    const name = $('h1.page-title').first().text().trim();
    if (!name) {
      return null;
    }
    const main = $('section.main');
    const text = main.text().split(/\s+/).filter(part => part.length > 0).join(' ');
    const slider = main.find('img.slider-img').first();
    const imageUrl = [slider.attr('src'), slider.attr('data-src')].find(candidate => !!candidate && candidate.startsWith('http'))?.split('?')[0] ?? undefined;
    const slug = StudierendenwerkDarmstadtApartmentsParser.getSlug(url);
    return {
      basicData: {
        external_identifier: 'darmstadt_apartment_' + slug,
        available_from: null,
        handicapped_accessible: /rollstuhlgerecht|barrierefrei/i.test(text),
        family_friendly: /familienwohnung/i.test(text),
        singleflat: /einzelapp?artement/i.test(text),
      },
      buildingData: {
        external_identifier: 'darmstadt_building_' + slug,
        url: url,
        alias: name,
        image_remote_url: imageUrl,
        year_of_construction: StudierendenwerkDarmstadtApartmentsParser.getYearOfConstruction(text),
      },
    };
  }

  /** "Erstbezug 2013" on the page, the year the dormitory was built (or first moved into). */
  static getYearOfConstruction(text: string): number | null {
    const match = /Erstbezug\s+(\d{4})/i.exec(text);
    return match ? Number(match[1]) : null;
  }
}
