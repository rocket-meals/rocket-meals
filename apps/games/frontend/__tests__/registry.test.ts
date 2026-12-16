import { getRouteHref } from '../games/registry';

describe('getRouteHref', () => {
	it('maps the collection to the root', () => {
		expect(getRouteHref('index')).toBe('/');
	});

	it('drops the index of a game route', () => {
		expect(getRouteHref('lineup/index')).toBe('/lineup');
	});

	it('keeps other routes absolute', () => {
		expect(getRouteHref('lineup/rules')).toBe('/lineup/rules');
	});
});
