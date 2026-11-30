import { CheerioAPI, load as cheerioLoad } from 'cheerio';
import { ContentTranslationHelper } from '../../helpers/ContentTranslationHelper';
import { NewsParserInterface, NewsTypeForParser } from '../NewsParserInterface';
import { DatabaseTypes } from 'repo-depkit-common';
import { WorkflowRunLogger } from '../../workflows-runs-hook/WorkflowRunJobInterface';
import { FetchHelper } from '../../helpers/FetchHelper';
import { HashHelper } from '../../helpers/HashHelper';

/** A page from the WordPress REST API (only the fields that are requested). */
export type DarmstadtWordpressPage = {
  id: number;
  date_gmt: string;
  link: string;
  title: { rendered: string };
  content: { rendered: string };
};

/**
 * The Studierendenwerk Darmstadt has no news list (no blog posts). Its news are spread over:
 * - the slider on the start page (image, caption, link),
 * - the "Aktuelles" page of the Hochschulgastronomie (one text that is replaced from time to time),
 * - the "Aktuelles" page of the Studienfinanzierung (sections divided by lines, only the ones
 *   with a date like a closing time or an info event are news),
 * - the events of the intercultural team (one page per event) and the press releases (one page
 *   each), both read as child pages through the WordPress REST API.
 */
export class StudierendenwerkDarmstadtNewsParser implements NewsParserInterface {
  static readonly baseUrl = 'https://studierendenwerkdarmstadt.de';
  static readonly startPageUrl = `${StudierendenwerkDarmstadtNewsParser.baseUrl}/`;
  static readonly gastronomyNewsUrl = `${StudierendenwerkDarmstadtNewsParser.baseUrl}/hochschulgastronomie/aktuelles/`;

  static readonly wordpressPagesApiUrl = `${StudierendenwerkDarmstadtNewsParser.baseUrl}/wp-json/wp/v2/pages`;
  static readonly WORDPRESS_PAGE_FIELDS = '_fields=id,date_gmt,link,title,content';
  /** Parent page "Interkulturelles > Veranstaltungen", every event is a child page. */
  static readonly EVENTS_PARENT_PAGE_ID = 4932;
  /** Parent page "Presse > Beiträge > Archiv", every press release is a child page. */
  static readonly PRESS_PARENT_PAGE_ID = 72854;
  static readonly PRESS_RELEASES_LIMIT = 10;
  /** Page "Studienfinanzierung > Aktuelles". */
  static readonly FINANCING_NEWS_PAGE_ID = 70198;
  static readonly CONTENT_MAX_LENGTH = 2000;

  /** Slider entries that advertise something else than news (another menu app). */
  static readonly IGNORED_LINK_PARTS = ['/app-in-die-mensa'];

  async getNewsItems(_workflowRun?: DatabaseTypes.WorkflowsRuns, logger?: WorkflowRunLogger): Promise<NewsTypeForParser[]> {
    void logger?.appendLog('Fetching news from Studierendenwerk Darmstadt');
    const startPageHtml = await FetchHelper.fetchPage(StudierendenwerkDarmstadtNewsParser.startPageUrl);
    const gastronomyHtml = await FetchHelper.fetchPage(StudierendenwerkDarmstadtNewsParser.gastronomyNewsUrl);
    const news = StudierendenwerkDarmstadtNewsParser.parseNews(startPageHtml, gastronomyHtml);

    const P = StudierendenwerkDarmstadtNewsParser;
    const events = await P.fetchWordpressJson<DarmstadtWordpressPage[]>(`${P.wordpressPagesApiUrl}?parent=${P.EVENTS_PARENT_PAGE_ID}&per_page=20&orderby=date&order=desc&${P.WORDPRESS_PAGE_FIELDS}`, logger);
    const pressReleases = await P.fetchWordpressJson<DarmstadtWordpressPage[]>(`${P.wordpressPagesApiUrl}?parent=${P.PRESS_PARENT_PAGE_ID}&per_page=${P.PRESS_RELEASES_LIMIT}&orderby=date&order=desc&${P.WORDPRESS_PAGE_FIELDS}`, logger);
    const financingPage = await P.fetchWordpressJson<DarmstadtWordpressPage>(`${P.wordpressPagesApiUrl}/${P.FINANCING_NEWS_PAGE_ID}?${P.WORDPRESS_PAGE_FIELDS}`, logger);

    return [...news, ...P.parseWordpressPages(events ?? [], 'darmstadt_event_'), ...P.parseWordpressPages(pressReleases ?? [], 'darmstadt_press_'), ...(financingPage ? P.parseFinancingNews(financingPage) : [])];
  }

  /** One source failing (e.g. a page was moved) must not stop the other news. */
  static async fetchWordpressJson<T>(url: string, logger?: WorkflowRunLogger): Promise<T | null> {
    try {
      return JSON.parse(await FetchHelper.fetchPage(url)) as T;
    } catch (error) {
      void logger?.appendLog(`Could not load ${url}: ${String(error)}`);
      return null;
    }
  }

  /** Each page (event or press release) becomes one news, dated with the page's publish date. */
  static parseWordpressPages(pages: DarmstadtWordpressPage[], identifierPrefix: string): NewsTypeForParser[] {
    return pages.flatMap(page => {
      const $ = cheerioLoad(page.content.rendered);
      // The title is HTML ("&#8211;"), cheerio decodes it
      const title = StudierendenwerkDarmstadtNewsParser.cleanText(cheerioLoad(page.title.rendered).root().text());
      const editor = $('.widget-editor').first();
      const blocks = StudierendenwerkDarmstadtNewsParser.collectTextBlocks($, editor.length > 0 ? editor.children().toArray() : $.root().children().toArray());
      if (!title) {
        return [];
      }
      const news = StudierendenwerkDarmstadtNewsParser.toNews({
        external_identifier: identifierPrefix + page.id,
        title,
        content: StudierendenwerkDarmstadtNewsParser.limitLength(blocks.join('\n\n')),
        url: page.link,
        imageUrl: StudierendenwerkDarmstadtNewsParser.getImageUrl($, editor.length > 0 ? editor.find('img').first() : $('img').first()),
      });
      news.basicNews.date = StudierendenwerkDarmstadtNewsParser.toIsoDate(page.date_gmt);
      return [news];
    });
  }

  /**
   * The page is divided into sections by lines (<hr> or a heading of underscores). Sections with
   * a full date like 21.12.2026 (a closing time, an info event) are news, the others are lasting info (office hours,
   * links to the FAQ) and are left out. The first sentence or bold line is the title.
   */
  static parseFinancingNews(page: DarmstadtWordpressPage): NewsTypeForParser[] {
    const $ = cheerioLoad(page.content.rendered);
    const editor = $('.widget-editor').first();
    const sections: ReturnType<CheerioAPI>[][] = [[]];
    editor.children().each((_index, element) => {
      const isDivider = element.type === 'tag' && (element.name === 'hr' || /^_{5,}$/.test(StudierendenwerkDarmstadtNewsParser.cleanText($(element).text())));
      if (isDivider) {
        sections.push([]);
        return;
      }
      sections[sections.length - 1]!.push($(element));
    });
    return sections.flatMap(section => {
      const blocks = StudierendenwerkDarmstadtNewsParser.collectTextBlocks($, section.map(element => element.get(0)!));
      const text = blocks.join(' ');
      if (blocks.length === 0 || !/\d{1,2}\.\d{1,2}\.\d{4}/.test(text)) {
        return [];
      }
      const { title, content } = StudierendenwerkDarmstadtNewsParser.splitTitle(blocks, 'Aktuelles aus der Studienfinanzierung');
      const images = section.map(element => element.find('img').addBack('img').first()).filter(image => image.length > 0);
      return [
        StudierendenwerkDarmstadtNewsParser.toNews({
          external_identifier: 'darmstadt_financing_' + HashHelper.hashFromObject({ title, content }),
          title,
          content,
          url: page.link,
          imageUrl: images.length > 0 ? StudierendenwerkDarmstadtNewsParser.getImageUrl($, images[0]!) : null,
        }),
      ];
    });
  }

  /** Text of paragraphs, headings and list items, lists as "- item". Empty blocks are skipped. */
  static collectTextBlocks($: CheerioAPI, elements: any[]): string[] {
    const blocks: string[] = [];
    elements.forEach(element => {
      if (!element || element.type !== 'tag') {
        return;
      }
      if (element.name === 'ul' || element.name === 'ol') {
        $(element)
          .find('li')
          .each((_liIndex, li) => {
            const text = StudierendenwerkDarmstadtNewsParser.cleanText($(li).text());
            if (text) blocks.push('- ' + text);
          });
        return;
      }
      const text = StudierendenwerkDarmstadtNewsParser.cleanText($(element).text());
      if (text) blocks.push(text);
    });
    return blocks;
  }

  /** First sentence (or the whole first block if it is short) as title, the rest as content. */
  static splitTitle(blocks: string[], fallbackTitle: string): { title: string; content: string } {
    const firstBlock = blocks[0]!;
    if (firstBlock.length <= 100) {
      return { title: firstBlock, content: blocks.slice(1).join('\n\n') };
    }
    const sentenceEnd = firstBlock.search(/[!.?](\s|$)/);
    if (sentenceEnd > 0 && sentenceEnd < 100) {
      return { title: firstBlock.slice(0, sentenceEnd + 1), content: [firstBlock.slice(sentenceEnd + 1).trim(), ...blocks.slice(1)].filter(block => block.length > 0).join('\n\n') };
    }
    return { title: fallbackTitle, content: blocks.join('\n\n') };
  }

  static limitLength(text: string): string {
    const max = StudierendenwerkDarmstadtNewsParser.CONTENT_MAX_LENGTH;
    return text.length <= max ? text : text.slice(0, max).trimEnd() + ' …';
  }

  /** WordPress gives date_gmt without a time zone ("2026-10-02T05:01:22"), it is UTC. */
  static toIsoDate(dateGmt: string | undefined): string | null {
    if (!dateGmt) {
      return null;
    }
    const date = new Date(dateGmt.endsWith('Z') ? dateGmt : dateGmt + 'Z');
    return Number.isNaN(date.getTime()) ? null : date.toISOString();
  }

  static parseNews(startPageHtml: string, gastronomyHtml: string): NewsTypeForParser[] {
    return [...StudierendenwerkDarmstadtNewsParser.parseStartPageSlider(startPageHtml), ...StudierendenwerkDarmstadtNewsParser.parseGastronomyNews(gastronomyHtml)];
  }

  static parseStartPageSlider(html: string): NewsTypeForParser[] {
    const $ = cheerioLoad(html);
    const news: NewsTypeForParser[] = [];
    $('ul.news-slider > li').each((_index, element) => {
      const link = $(element).find('a.ns-wrap').first();
      const url = link.attr('href')?.trim();
      const title = StudierendenwerkDarmstadtNewsParser.cleanText(link.find('.ns-caption').text());
      if (!url || !title || StudierendenwerkDarmstadtNewsParser.IGNORED_LINK_PARTS.some(part => url.includes(part))) {
        return;
      }
      const image = link.find('img').first();
      news.push(
        StudierendenwerkDarmstadtNewsParser.toNews({
          external_identifier: 'darmstadt_slider_' + HashHelper.hashFromObject({ url, title }),
          title,
          content: '',
          url,
          imageUrl: StudierendenwerkDarmstadtNewsParser.getImageUrl($, image),
        })
      );
    });
    return news;
  }

  /**
   * The page has one text block: its first sentence ("Waffelhaft lecker!") is the title, the rest
   * the content. A new text gets a new identifier, so it becomes a new news and the old one stays.
   */
  static parseGastronomyNews(html: string): NewsTypeForParser[] {
    const $ = cheerioLoad(html);
    const editor = $('section.main .widget-editor').first();
    if (editor.length === 0) {
      return [];
    }
    const blocks = StudierendenwerkDarmstadtNewsParser.collectTextBlocks($, editor.children().toArray());
    if (blocks.length === 0) {
      return [];
    }
    const firstBlock = blocks[0]!;
    const sentenceEnd = firstBlock.search(/[!.?](\s|$)/);
    const title = sentenceEnd > 0 && sentenceEnd < 80 ? firstBlock.slice(0, sentenceEnd + 1) : 'Aktuelles aus der Hochschulgastronomie';
    const firstBlockRest = sentenceEnd > 0 && sentenceEnd < 80 ? firstBlock.slice(sentenceEnd + 1).trim() : firstBlock;
    const content = [firstBlockRest, ...blocks.slice(1)].filter(block => block.length > 0).join('\n\n');
    return [
      StudierendenwerkDarmstadtNewsParser.toNews({
        external_identifier: 'darmstadt_gastronomie_' + HashHelper.hashFromObject({ title, content }),
        title,
        content,
        url: StudierendenwerkDarmstadtNewsParser.gastronomyNewsUrl,
        imageUrl: StudierendenwerkDarmstadtNewsParser.getImageUrl($, editor.find('img').first()),
      }),
    ];
  }

  /** Lazy loaded images keep the real address in data-src, src is then a placeholder. */
  static getImageUrl($: CheerioAPI, image: ReturnType<CheerioAPI>): string | null {
    const candidates = [image.attr('data-src'), image.attr('src')];
    const url = candidates.find(candidate => !!candidate && candidate.startsWith('http'));
    return url ? url.split('?')[0]! : null;
  }

  static cleanText(text: string | undefined): string {
    return (text ?? '').split(/\s+/).filter(part => part.length > 0).join(' ');
  }

  static toNews(props: { external_identifier: string; title: string; content: string; url: string; imageUrl: string | null }): NewsTypeForParser {
    return {
      basicNews: {
        external_identifier: props.external_identifier,
        alias: props.title,
        url: props.url,
        image_remote_url: props.imageUrl,
      },
      translations: {
        [ContentTranslationHelper.LANGUAGE_CODE_DE]: {
          title: props.title,
          content: props.content,
          be_source_for_translations: true,
          let_be_translated: false,
        },
      },
    };
  }
}
