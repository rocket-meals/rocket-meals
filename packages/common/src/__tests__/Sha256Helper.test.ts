import { createHash } from 'node:crypto';
import { Sha256Helper } from '../sync/Sha256Helper';

describe('Sha256Helper', () => {
	it('matches the reference implementation around all block borders and for all UTF-8 lengths', async () => {
		const texts = [...Array.from({ length: 200 }, (_, length) => 'a'.repeat(length)), 'äöüß€', '🎲🐫 Würfel', '\ud800 allein', 'ü'.repeat(70000)];
		for (const text of texts) {
			expect(Sha256Helper.hex(text)).toBe(createHash('sha256').update(text, 'utf8').digest('hex'));
			expect(Sha256Helper.base64Url(text)).toBe(createHash('sha256').update(text, 'utf8').digest('base64url'));
			expect(await Sha256Helper.hexInSteps(text)).toBe(Sha256Helper.hex(text));
		}
	});

	it('creates the PKCE challenge of RFC 7636', () => {
		expect(Sha256Helper.base64Url('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
	});
});
