import { describe, expect, it } from '@jest/globals';
import path from 'path';
import fs from 'fs';
import { StudierendenwerkDarmstadtNewsParser } from '../StudierendenwerkDarmstadtNewsParser';
import { ContentTranslationHelper } from '../../../helpers/ContentTranslationHelper';

const DE = ContentTranslationHelper.LANGUAGE_CODE_DE;

// Pages saved on 30.11.2026: start page (news slider) and "Aktuelles" of the Hochschulgastronomie
const startPageHtml = fs.readFileSync(path.resolve(__dirname, './Startseite.html'), 'utf8');
const gastronomyHtml = fs.readFileSync(path.resolve(__dirname, './HochschulgastronomieAktuelles.html'), 'utf8');

describe('NewsTestDarmstadt', () => {
  it('reads the slider of the start page without the ad for another menu app', () => {
    const news = StudierendenwerkDarmstadtNewsParser.parseStartPageSlider(startPageHtml);
    expect(news.map(item => item.translations[DE]?.title)).toEqual(['BAföG-Sprechstunde']);
    expect(news[0]!.basicNews.url).toBe('https://studierendenwerkdarmstadt.de/studienfinanzierung/aktuelles/');
    expect(news[0]!.basicNews.image_remote_url).toMatch(/^https:\/\/studierendenwerkdarmstadt\.de\/wp-content\/uploads\/.+\.(jpe?g|png)$/);
  });

  it('reads the gastronomy news with the first sentence as title', () => {
    const news = StudierendenwerkDarmstadtNewsParser.parseGastronomyNews(gastronomyHtml);
    expect(news).toHaveLength(1);
    const item = news[0]!;
    expect(item.translations[DE]?.title).toBe('Waffelhaft lecker!');
    expect(item.translations[DE]?.content).toContain('Ab Montag (02.11.) gibt es wieder unsere hausgemachten Waffeln.');
    expect(item.translations[DE]?.content).toContain('- Mensa Schöfferstraße');
    expect(item.basicNews.image_remote_url).toBe('https://studierendenwerkdarmstadt.de/wp-content/uploads/2026/10/waffeln-web.jpg');
    expect(item.basicNews.external_identifier).toMatch(/^darmstadt_gastronomie_/);
  });

  it('keeps the identifiers stable for the same content', () => {
    const first = StudierendenwerkDarmstadtNewsParser.parseNews(startPageHtml, gastronomyHtml).map(item => item.basicNews.external_identifier);
    const second = StudierendenwerkDarmstadtNewsParser.parseNews(startPageHtml, gastronomyHtml).map(item => item.basicNews.external_identifier);
    expect(second).toEqual(first);
    expect(new Set(first).size).toBe(first.length);
  });
});
