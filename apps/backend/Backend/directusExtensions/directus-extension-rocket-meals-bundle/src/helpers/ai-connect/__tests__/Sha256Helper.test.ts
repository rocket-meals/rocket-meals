import { Sha256Helper } from '../Sha256Helper';

describe('Sha256Helper', () => {
  it('matches the FIPS 180-4 test vectors', () => {
    expect(Sha256Helper.hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(Sha256Helper.hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(Sha256Helper.hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe('248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1');
  });

  it('handles multi-block and unicode input', () => {
    expect(Sha256Helper.hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
    expect(Sha256Helper.hex('Grünkohl 🥬')).toHaveLength(64);
  });

  it('computes the PKCE S256 challenge of RFC 7636 appendix B', () => {
    expect(Sha256Helper.base64Url('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('encodes base64url without padding', () => {
    expect(Sha256Helper.toBase64Url(new Uint8Array([0xfb, 0xff]))).toBe('-_8');
    expect(Sha256Helper.toBase64Url(new Uint8Array([1, 2, 3]))).toBe('AQID');
  });
});
