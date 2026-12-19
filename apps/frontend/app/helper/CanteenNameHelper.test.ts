import { CanteenNameHelper } from './CanteenNameHelper';

describe('CanteenNameHelper.getShortName', () => {
	it('removes the prefix "Mensa" and the spaces around it', () => {
		expect(CanteenNameHelper.getShortName('Mensa Westerberg')).toBe('Westerberg');
		expect(CanteenNameHelper.getShortName('  mensa   Schloss  ')).toBe('Schloss');
	});

	it('keeps names without the prefix', () => {
		expect(CanteenNameHelper.getShortName('Schlossmensa')).toBe('Schlossmensa');
		expect(CanteenNameHelper.getShortName('Mensateria Campus')).toBe('Mensateria Campus');
		expect(CanteenNameHelper.getShortName(' Bistro ')).toBe('Bistro');
	});

	it('keeps a name that is only the prefix', () => {
		expect(CanteenNameHelper.getShortName('Mensa')).toBe('Mensa');
	});

	it('returns an empty text for a missing name', () => {
		expect(CanteenNameHelper.getShortName(undefined)).toBe('');
		expect(CanteenNameHelper.getShortName(null)).toBe('');
	});
});
