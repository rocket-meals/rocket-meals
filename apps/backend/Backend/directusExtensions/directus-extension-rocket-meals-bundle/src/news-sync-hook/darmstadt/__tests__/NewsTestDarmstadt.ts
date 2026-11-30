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

// WordPress REST API answers saved on 30.11.2026: events, press releases, "Aktuelles" of the Studienfinanzierung
const events = JSON.parse(fs.readFileSync(path.resolve(__dirname, './Veranstaltungen.json'), 'utf8'));
const pressReleases = JSON.parse(fs.readFileSync(path.resolve(__dirname, './Pressemitteilungen.json'), 'utf8'));
const financingPage = JSON.parse(fs.readFileSync(path.resolve(__dirname, './StudienfinanzierungAktuelles.json'), 'utf8'));

describe('NewsTestDarmstadt WordPress pages', () => {
  it('reads every event page as a dated news with text and image', () => {
    const news = StudierendenwerkDarmstadtNewsParser.parseWordpressPages(events, 'darmstadt_event_');
    expect(news.length).toBe(events.length);
    const skating = news.find(item => item.translations[DE]?.title === 'Schlittschuhlaufen in Darmstadt')!;
    expect(skating.translations[DE]?.content).toContain('Eissporthalle Darmstadt');
    expect(skating.translations[DE]?.content).not.toContain('Alexanderstraße 4');
    expect(skating.basicNews.date).toBe('2026-10-02T05:01:22.000Z');
    expect(skating.basicNews.image_remote_url).toMatch(/Eislaufen.*\.jpg$/);
    expect(skating.basicNews.external_identifier).toMatch(/^darmstadt_event_\d+$/);
  });

  it('reads the press releases with decoded titles', () => {
    const news = StudierendenwerkDarmstadtNewsParser.parseWordpressPages(pressReleases, 'darmstadt_press_');
    expect(news).toHaveLength(10);
    news.forEach(item => {
      expect(item.translations[DE]?.title).not.toMatch(/&#\d+;/);
      expect(String(item.translations[DE]?.content ?? '').length).toBeGreaterThan(20);
    });
  });

  it('reads only the dated sections of the Studienfinanzierung news', () => {
    const news = StudierendenwerkDarmstadtNewsParser.parseFinancingNews(financingPage);
    const titles = news.map(item => String(item.translations[DE]?.title));
    expect(titles).toContain('Weihnachtspause');
    expect(titles.some(title => title.startsWith('Online Infoveranstaltung'))).toBe(true);
    expect(titles).not.toContain('persönliche Sprechzeiten');
    const money = news.find(item => String(item.translations[DE]?.title).startsWith('Online Infoveranstaltung'))!;
    expect(money.basicNews.image_remote_url).toMatch(/Infoscreem_SB_money.*\.jpg$/);
  });
});
