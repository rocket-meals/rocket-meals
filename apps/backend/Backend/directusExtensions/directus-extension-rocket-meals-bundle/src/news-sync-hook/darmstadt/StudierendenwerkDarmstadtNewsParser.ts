import { CheerioAPI, load as cheerioLoad } from 'cheerio';
import { ContentTranslationHelper } from '../../helpers/ContentTranslationHelper';
import { NewsParserInterface, NewsTypeForParser } from '../NewsParserInterface';
import { DatabaseTypes } from 'repo-depkit-common';
import { WorkflowRunLogger } from '../../workflows-runs-hook/WorkflowRunJobInterface';
import { FetchHelper } from '../../helpers/FetchHelper';
import { HashHelper } from '../../helpers/HashHelper';

/**
 * The Studierendenwerk Darmstadt has no news list. Its news are the slider on the start page
 * (image, caption, link) and the "Aktuelles" page of the Hochschulgastronomie (one text that is
 * replaced from time to time, e.g. "Waffelhaft lecker! Ab Montag ..."). Both become news.
 */
export class StudierendenwerkDarmstadtNewsParser implements NewsParserInterface {
  static readonly baseUrl = 'https://studierendenwerkdarmstadt.de';
  static readonly startPageUrl = `${StudierendenwerkDarmstadtNewsParser.baseUrl}/`;
  static readonly gastronomyNewsUrl = `${StudierendenwerkDarmstadtNewsParser.baseUrl}/hochschulgastronomie/aktuelles/`;

  /** Slider entries that advertise something else than news (another menu app). */
  static readonly IGNORED_LINK_PARTS = ['/app-in-die-mensa'];

  async getNewsItems(_workflowRun?: DatabaseTypes.WorkflowsRuns, logger?: WorkflowRunLogger): Promise<NewsTypeForParser[]> {
    void logger?.appendLog('Fetching news from Studierendenwerk Darmstadt');
    const startPageHtml = await FetchHelper.fetchPage(StudierendenwerkDarmstadtNewsParser.startPageUrl);
    const gastronomyHtml = await FetchHelper.fetchPage(StudierendenwerkDarmstadtNewsParser.gastronomyNewsUrl);
    return StudierendenwerkDarmstadtNewsParser.parseNews(startPageHtml, gastronomyHtml);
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
    const blocks: string[] = [];
    editor.children().each((_index, element) => {
      if (element.type !== 'tag') {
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
