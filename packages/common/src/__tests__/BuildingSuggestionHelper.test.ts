import { BuildingSuggestionAction, BuildingSuggestionError, BuildingSuggestionHelper } from '../BuildingSuggestionHelper';

const PHOTO = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';

describe('BuildingSuggestionHelper.validate', () => {
  it('needs a name for a new building', () => {
    expect(BuildingSuggestionHelper.validate({ url: 'https://uni.de' })).toEqual({ ok: false, error: BuildingSuggestionError.NAME_MISSING });
    expect(BuildingSuggestionHelper.validate({ alias: '   ' })).toEqual({ ok: false, error: BuildingSuggestionError.NAME_MISSING });
  });

  it('accepts a new building with name, position, website and photo', () => {
    const result = BuildingSuggestionHelper.validate({ alias: ' Hörsaalzentrum ', latitude: 52.28, longitude: 8.02, url: 'www.uni-osnabrueck.de', image: PHOTO, comment: ' neu ' });
    expect(result).toEqual({
      ok: true,
      input: {
        building: null,
        alias: 'Hörsaalzentrum',
        url: 'https://www.uni-osnabrueck.de',
        coordinates: { type: 'Point', coordinates: [8.02, 52.28] },
        image: PHOTO,
        comment: 'neu',
      },
    });
  });

  it('a change to an existing building needs at least one value or a comment', () => {
    expect(BuildingSuggestionHelper.validate({ building: 'b1' })).toEqual({ ok: false, error: BuildingSuggestionError.NOTHING_SUGGESTED });
    const onlyPhoto = BuildingSuggestionHelper.validate({ building: 'b1', image: PHOTO });
    expect(onlyPhoto.ok).toBe(true);
    const onlyComment = BuildingSuggestionHelper.validate({ building: 'b1', comment: 'Der Eingang ist jetzt hinten' });
    expect(onlyComment.ok).toBe(true);
  });

  it('rejects broken websites, positions and photos', () => {
    expect(BuildingSuggestionHelper.validate({ alias: 'A', url: 'javascript:alert(1)' })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_URL });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', url: 'kein link' })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_URL });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', latitude: 91, longitude: 8 })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_COORDINATES });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', latitude: 'x', longitude: 8 })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_COORDINATES });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', image: 'data:text/html;base64,PGgxPg==' })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_IMAGE });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', image: 'https://example.com/a.jpg' })).toEqual({ ok: false, error: BuildingSuggestionError.INVALID_IMAGE });
  });

  it('rejects texts that are too long', () => {
    expect(BuildingSuggestionHelper.validate({ alias: 'x'.repeat(BuildingSuggestionHelper.NAME_MAX_LENGTH + 1) })).toEqual({ ok: false, error: BuildingSuggestionError.TEXT_TOO_LONG });
    expect(BuildingSuggestionHelper.validate({ alias: 'A', comment: 'x'.repeat(BuildingSuggestionHelper.COMMENT_MAX_LENGTH + 1) })).toEqual({ ok: false, error: BuildingSuggestionError.TEXT_TOO_LONG });
  });
});

describe('BuildingSuggestionHelper changes', () => {
  it('stores only the values that were suggested, the photo as file id', () => {
    expect(BuildingSuggestionHelper.toChanges({ alias: null, url: null, coordinates: null }, 'file-1')).toEqual({ image: 'file-1' });
    expect(BuildingSuggestionHelper.toChanges({ alias: 'A', url: 'https://a.de', coordinates: { type: 'Point', coordinates: [8, 52] } }, null)).toEqual({
      alias: 'A',
      url: 'https://a.de',
      coordinates: { type: 'Point', coordinates: [8, 52] },
    });
  });

  it('reads stored changes back and drops broken values', () => {
    expect(BuildingSuggestionHelper.readChanges(null)).toEqual({});
    expect(BuildingSuggestionHelper.readChanges({ changes: { alias: ' B ', coordinates: { type: 'Point', coordinates: [8, 99] }, image: 5, status: 'published' } })).toEqual({ alias: 'B' });
    expect(BuildingSuggestionHelper.readChanges({ changes: { coordinates: { type: 'Point', coordinates: [8, 52] } } })).toEqual({ coordinates: { type: 'Point', coordinates: [8, 52] } });
  });

  it('knows its actions', () => {
    expect(BuildingSuggestionHelper.isAction(BuildingSuggestionAction.PUBLISH_BUILDING)).toBe(true);
    expect(BuildingSuggestionHelper.isAction('reply')).toBe(false);
  });
});

describe('BuildingSuggestionHelper.maySuggestAnother', () => {
  it('allows a limited number of suggestions per day', () => {
    const now = new Date('2026-12-03T12:00:00Z');
    const recent = Array.from({ length: BuildingSuggestionHelper.MAX_SUGGESTIONS_PER_DAY }, () => '2026-12-03T10:00:00Z');
    expect(BuildingSuggestionHelper.maySuggestAnother(recent, now)).toBe(false);
    expect(BuildingSuggestionHelper.maySuggestAnother(recent.slice(1), now)).toBe(true);
    expect(BuildingSuggestionHelper.maySuggestAnother(['2026-12-01T10:00:00Z', null], now)).toBe(true);
  });
});
