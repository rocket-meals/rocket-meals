/**
 * SHA-256 in reinem TypeScript (FIPS 180-4).
 *
 * Das Bundle darf `node:crypto` nicht importieren (siehe „Verbotene Pakete“ im README). Für den
 * OAuth-Server von `ai-connect` brauchen wir SHA-256 aber zweimal:
 * - PKCE mit `S256` (RFC 7636): `BASE64URL(SHA256(code_verifier)) == code_challenge`
 * - Tokens werden nur als Hash gespeichert, nie im Klartext.
 *
 * Für ein paar kurze Strings pro Anfrage ist eine eigene Umsetzung schnell genug.
 */

const ROUND_CONSTANTS = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const INITIAL_HASH = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function rotateRight(value: number, bits: number): number {
  return (value >>> bits) | (value << (32 - bits));
}

function range(length: number): number[] {
  return Array.from({ length }, (_, index) => index);
}

function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Hängt das Padding an: eine 1, Nullen und die Länge in Bits als 64-Bit-Zahl (big endian). */
function pad(message: Uint8Array): Uint8Array {
  const bitLength = message.length * 8;
  const paddedLength = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLength - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(paddedLength - 4, bitLength >>> 0);
  return padded;
}

function compressBlock(hash: Uint32Array, view: DataView, blockOffset: number): void {
  const words = new Uint32Array(64);
  for (const index of range(16)) {
    words[index] = view.getUint32(blockOffset + index * 4);
  }
  for (const index of range(48).map((value) => value + 16)) {
    const w15 = words[index - 15]!;
    const w2 = words[index - 2]!;
    const s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3);
    const s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10);
    words[index] = (words[index - 16]! + s0 + words[index - 7]! + s1) >>> 0;
  }

  // a..h als Array, damit keine Variable neu zugewiesen werden muss.
  const state = Uint32Array.from(hash);
  for (const index of range(64)) {
    const [a, b, c, d, e, f, g, h] = [state[0]!, state[1]!, state[2]!, state[3]!, state[4]!, state[5]!, state[6]!, state[7]!];
    const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
    const choose = (e & f) ^ (~e & g);
    const temp1 = (h + s1 + choose + ROUND_CONSTANTS[index]! + words[index]!) >>> 0;
    const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    const temp2 = (s0 + majority) >>> 0;
    state.set([(temp1 + temp2) >>> 0, a, b, c, (d + temp1) >>> 0, e, f, g]);
  }
  for (const index of range(8)) {
    hash[index] = (hash[index]! + state[index]!) >>> 0;
  }
}

export class Sha256Helper {
  /** SHA-256 der UTF-8-Bytes des Textes, 32 Bytes. */
  static digest(text: string): Uint8Array {
    const padded = pad(utf8Bytes(text));
    const view = new DataView(padded.buffer);
    const hash = new Uint32Array(INITIAL_HASH);
    for (const blockIndex of range(padded.length / 64)) {
      compressBlock(hash, view, blockIndex * 64);
    }
    const result = new Uint8Array(32);
    const resultView = new DataView(result.buffer);
    for (const index of range(8)) {
      resultView.setUint32(index * 4, hash[index]!);
    }
    return result;
  }

  static hex(text: string): string {
    return Array.from(Sha256Helper.digest(text), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }

  /** Base64url ohne Padding (RFC 4648 Abschnitt 5), wie PKCE es verlangt. */
  static base64Url(text: string): string {
    return Sha256Helper.toBase64Url(Sha256Helper.digest(text));
  }

  static toBase64Url(bytes: Uint8Array): string {
    const groups = range(Math.ceil(bytes.length / 3)).map((groupIndex) => {
      const offset = groupIndex * 3;
      const available = Math.min(3, bytes.length - offset);
      const value = (bytes[offset]! << 16) | ((bytes[offset + 1] ?? 0) << 8) | (bytes[offset + 2] ?? 0);
      const chars = [18, 12, 6, 0].map((shift) => BASE64URL_ALPHABET[(value >> shift) & 63]!);
      return chars.slice(0, available + 1).join('');
    });
    return groups.join('');
  }
}
