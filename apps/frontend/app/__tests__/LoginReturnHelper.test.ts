import { LoginReturnHelper } from '@/helper/LoginReturnHelper';

describe('LoginReturnHelper', () => {
	it('returns the remembered path once', () => {
		LoginReturnHelper.remember('/public/ai-connect?request=abc');
		expect(LoginReturnHelper.consume()).toBe('/public/ai-connect?request=abc');
		expect(LoginReturnHelper.consume()).toBeNull();
	});

	it('ignores paths outside the app', () => {
		LoginReturnHelper.remember('//evil.example.com');
		LoginReturnHelper.remember('https://evil.example.com');
		expect(LoginReturnHelper.consume()).toBeNull();
	});
});
