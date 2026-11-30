import { describe, expect, it } from '@jest/globals';
import path from 'path';
import fs from 'fs';
import { StudierendenwerkDarmstadtApartmentsParser as Parser } from '../StudierendenwerkDarmstadtApartmentsParser';

// Pages saved on 30.11.2026
const read = (name: string) => fs.readFileSync(path.resolve(__dirname, name), 'utf8');

describe('StudierendenwerkDarmstadtApartmentsParser', () => {
  it('finds every dormitory, the Karlshof overview only by its sub pages', () => {
    const urls = Parser.getDormitoryUrls(read('./Wohnheime.html'));
    const slugs = urls.map(url => Parser.getSlug(url));
    expect(slugs).toContain('berliner-allee');
    expect(slugs).toContain('alfred-messel-weg-karlshof_karlshof-6-10');
    expect(slugs).toContain('wohnheim-lux');
    expect(slugs).not.toContain('alfred-messel-weg-karlshof');
    expect(urls.length).toBeGreaterThanOrEqual(10);
  });

  it('reads name, image and flags of a dormitory page', () => {
    const lab = Parser.parseDormitoryPage(Parser.BASE_URL + 'berliner-allee/', read('./BerlinerAllee.html'))!;
    expect(lab.buildingData.alias).toBe('Berliner Allee „LAB“');
    expect(lab.buildingData.image_remote_url).toBe('https://studierendenwerkdarmstadt.de/wp-content/uploads/2024/01/LAB-1024x634.jpg');
    expect(lab.basicData.external_identifier).toBe('darmstadt_apartment_berliner-allee');
    expect(lab.basicData.handicapped_accessible).toBe(true);
    expect(lab.basicData.family_friendly).toBe(false);

    const karlshof = Parser.parseDormitoryPage(Parser.BASE_URL + 'alfred-messel-weg-karlshof/karlshof-6-10/', read('./Karlshof610.html'))!;
    expect(karlshof.basicData.family_friendly).toBe(true);
    expect(karlshof.basicData.handicapped_accessible).toBe(true);

    const post = Parser.parseDormitoryPage(Parser.BASE_URL + 'poststrasse/', read('./Poststrasse.html'))!;
    expect(post.basicData.singleflat).toBe(true);
    expect(post.basicData.family_friendly).toBe(true);
  });

  it('reads the year of the first move in', () => {
    expect(Parser.getYearOfConstruction('Allgemeines: Erstbezug 2013, Rollstuhlgerechte Zimmer')).toBe(2013);
    expect(Parser.getYearOfConstruction('Allgemeines: Fußbodenheizung')).toBeNull();
  });
});
