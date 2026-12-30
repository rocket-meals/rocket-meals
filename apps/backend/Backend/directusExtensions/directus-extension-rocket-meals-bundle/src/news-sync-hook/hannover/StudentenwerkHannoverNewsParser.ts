//import axios from "axios";
import { CheerioAPI, load as cheerioLoad } from 'cheerio';
import type { Element as CheerioElement } from 'domhandler';
import { ContentTranslationHelper } from '../../helpers/ContentTranslationHelper';
import { NewsParserInterface, NewsTypeForParser } from './../NewsParserInterface';
//import undici, {Agent} from 'undici';
import { DatabaseTypes, DateHelper, StringHelper } from 'repo-depkit-common';
import { WorkflowRunLogger } from '../../workflows-runs-hook/WorkflowRunJobInterface';
import { FetchHelper } from '../../helpers/FetchHelper';

//const agent = new Agent({ maxHeaderSize: 32 * 1024 });

export class StudentenwerkHannoverNewsParser implements NewsParserInterface {
  static readonly baseUrl = 'https://www.studentenwerk-hannover.de';
  static readonly newsUrl = `${StudentenwerkHannoverNewsParser.baseUrl}/unternehmen/news`;
  static readonly newsDetailArticleUrlStart = '/unternehmen/news';


  async getNewsItems(workflowRun?: DatabaseTypes.WorkflowsRuns, logger?: WorkflowRunLogger, limitAmountNews?: number): Promise<NewsTypeForParser[]> {
    let realNewsItems = await this.getRealNewsItems(logger, limitAmountNews);
    return [...realNewsItems];
  }

  async getRealNewsItems(logger?: WorkflowRunLogger, limitAmountNews?: number): Promise<NewsTypeForParser[]> {
    if (logger) {
      void logger.appendLog('Fetching news from Studentenwerk Hannover');
    }

    try {
      let response = await this.fetchNewsPage();
      return StudentenwerkHannoverNewsParser.parseNewsItems(response, logger, limitAmountNews);
    } catch (error: any) {
      if (logger) {
        void logger.appendLog('Error fetching or parsing news page: ' + error.toString());
      }
      console.error('Error fetching or parsing news page:', error);
      throw new Error(`Failed to fetch or parse news page: ${error.toString()}`);
    }
  }

  async fetchNewsPage() {
    return await FetchHelper.fetchPage(StudentenwerkHannoverNewsParser.newsUrl);
  }

  static async fetchArticlePage(articleUrl: string) {
    return await FetchHelper.fetchPage(articleUrl);
  }

  static async parseNewsItems(html: string, logger?: WorkflowRunLogger, limitAmountNews?: number): Promise<NewsTypeForParser[]> {
    if (logger) {
      void logger.appendLog('Parsing news items from HTML');
    }

    const $newsIndexArticle = cheerioLoad(html);

    let data: NewsTypeForParser[] = [];
    let articleItems = $newsIndexArticle('div.article');
    let limit = limitAmountNews ? Math.min(limitAmountNews, articleItems.length) : articleItems.length;

    if (logger) {
      void logger.appendLog(`Found ${articleItems.length} articles, limiting to ${limit}`);
    }

    for (let index = 0; index < articleItems.length && index < limit; index++) {
      if (logger) {
        void logger.appendLog(`Processing article at index ${index}`);
      }

      let element: CheerioElement | undefined = articleItems[index];

      let imageUrl = StudentenwerkHannoverNewsParser.extractImageUrl($newsIndexArticle, element);
      let header = $newsIndexArticle(element).find('h3').text().trim();

      if (!header) {
        if (logger) {
          void logger.appendLog(`Skipping article at index ${index} due to missing header`);
        }
        continue; // Skip this article if header is missing
      }

      let content = $newsIndexArticle(element).find('div.news_slider-content_teaser').text().trim();
      let articleUrl = StudentenwerkHannoverNewsParser.extractArticleUrl($newsIndexArticle, element);

      let date = await StudentenwerkHannoverNewsParser.fetchArticleDate(articleUrl); // NOSONAR S9382 - sequential on purpose: one HTTP request per article to the external Studentenwerk website, avoid hammering it

      let categories = StudentenwerkHannoverNewsParser.extractCategories($newsIndexArticle, element);

      data.push({
        basicNews: {
          external_identifier: 'news_' + StringHelper.replaceAllWithOptions({ str: header, find: String.raw`\W+`, replace: '_' }),
          image_remote_url: imageUrl,
          alias: header,
          date: date,
          url: articleUrl,
          categories: categories,
        },
        translations: {
          [ContentTranslationHelper.LANGUAGE_CODE_DE]: {
            title: header,
            content: content,
            be_source_for_translations: true,
            let_be_translated: false,
          },
        },
      });
    }

    if (logger) {
      void logger.appendLog(`Parsed ${data.length} news items`);
    }

    StudentenwerkHannoverNewsParser.fillMissingDates(data);
    data.reverse(); // latest news are on top
    return data;
  }

  static extractImageUrl($: CheerioAPI, element: CheerioElement | undefined): string {
    let imageStyle = $(element).find('div.news-slider-image').attr('style');
    let imageUrlMatch = imageStyle ? imageStyle.match(/url\(['"]?(.*?)['"]?\)/) : null;
    return imageUrlMatch ? StudentenwerkHannoverNewsParser.baseUrl + imageUrlMatch[1] : '';
  }

  static extractArticleUrl($: CheerioAPI, element: CheerioElement | undefined): string | undefined {
    let articleUrl = $(element).find('a.articleLink').attr('href');
    if (articleUrl?.startsWith(StudentenwerkHannoverNewsParser.newsDetailArticleUrlStart)) {
      return StudentenwerkHannoverNewsParser.baseUrl + articleUrl;
    }
    return undefined;
  }

  /**
   * Some articles show no date on the website. The list is sorted by date (latest first), so such
   * an article gets the date of the next older one. Articles whose page could not be loaded
   * (`undefined`) are left alone, their stored date stays.
   */
  static fillMissingDates(newsLatestFirst: NewsTypeForParser[]): void {
    const state: { olderDate: string | null } = { olderDate: null };
    for (const { basicNews } of [...newsLatestFirst].reverse()) {
      if (basicNews.date === null && state.olderDate) {
        basicNews.date = state.olderDate;
      }
      state.olderDate = basicNews.date ?? state.olderDate;
    }
  }

  /** `null`: the article shows no date. `undefined`: the article could not be loaded or read. */
  static async fetchArticleDate(articleUrl?: string): Promise<string | null | undefined> {
    if (!articleUrl) return undefined;
    try {
      let articleResponse = await this.fetchArticlePage(articleUrl);
      const $articleDetails = cheerioLoad(articleResponse);

      // .news-list-date > time:nth-child(2)
      let datePublishedText = $articleDetails('.news-list-date').text().trim();
      if (!datePublishedText) return null;
      let dateAsDate = DateHelper.parseDD_MM_YYYY(datePublishedText);
      dateAsDate.setHours(12, 0, 0, 0);
      return dateAsDate.toISOString();
    } catch (error) {
      console.error('Error fetching article page: ' + articleUrl, error);
      return undefined;
    }
  }

  static extractCategories($: CheerioAPI, element: CheerioElement | undefined): { [key: string]: string } {
    let categories: { [key: string]: string } = {};
    $(element)
      .find('div.news_slider-content_categorie')
      .each((index, el) => {
        let categoryName = $(el).text().trim();
        if (categoryName) {
          categories[categoryName] = categoryName;
        }
      });
    return categories;
  }
}
