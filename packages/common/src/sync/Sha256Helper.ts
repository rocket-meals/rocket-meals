const ROUND_CONSTANTS = new Uint32Array([
	0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa,
	0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3,
	0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const BASE64URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const rotateRight = (value: number, bits: number): number => (value >>> bits) | (value << (32 - bits));

/**
 * SHA-256 in plain JavaScript, so neither the app nor the backend needs a native crypto
 * module for it. Used to name synced files by their content and for the PKCE challenge of
 * the Google sign in.
 */
export class Sha256Helper {
	/** UTF-8 bytes of a text, padded to whole SHA-256 blocks. */
	private static paddedUtf8(text: string): Uint8Array {
		const buffer = new Uint8Array(text.length * 3 + 72);
		const state = { length: 0 };
		const push = (byte: number) => {
			buffer[state.length] = byte;
			state.length += 1;
		};
		for (const character of text) {
			const code = character.codePointAt(0) ?? 0;
			// A lone surrogate has no UTF-8 form, encoders replace it with U+FFFD.
			const point = code >= 0xd800 && code <= 0xdfff ? 0xfffd : code;
			if (point < 0x80) {
				push(point);
			} else if (point < 0x800) {
				push(0xc0 | (point >> 6));
				push(0x80 | (point & 63));
			} else if (point < 0x10000) {
				push(0xe0 | (point >> 12));
				push(0x80 | ((point >> 6) & 63));
				push(0x80 | (point & 63));
			} else {
				push(0xf0 | (point >> 18));
				push(0x80 | ((point >> 12) & 63));
				push(0x80 | ((point >> 6) & 63));
				push(0x80 | (point & 63));
			}
		}
		const byteLength = state.length;
		push(0x80);
		const total = Math.ceil((byteLength + 9) / 64) * 64;
		const view = new DataView(buffer.buffer);
		view.setUint32(total - 8, Math.floor(byteLength / 0x20000000));
		view.setUint32(total - 4, (byteLength << 3) >>> 0);
		return buffer.subarray(0, total);
	}

	/** Blocks (64 bytes each) hashed in one go by `hexInSteps`, a few milliseconds on a phone. */
	private static readonly BLOCKS_PER_STEP = 256;

	private static start(text: string): { blocks: number; process: (from: number, to: number) => void; finish: () => Uint8Array } {
		const bytes = Sha256Helper.paddedUtf8(text);
		const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
		const hash = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
		const words = new Uint32Array(64);
		const work = new Uint32Array(8);
		return {
			blocks: bytes.length / 64,
			process: (from, to) => {
				for (const block of Array.from({ length: to - from }, (_, index) => from + index)) {
					Sha256Helper.processBlock(view, block * 64, hash, words, work);
				}
			},
			finish: () => {
				const result = new Uint8Array(32);
				const resultView = new DataView(result.buffer);
				hash.forEach((value, index) => resultView.setUint32(index * 4, value));
				return result;
			},
		};
	}

	static digest(text: string): Uint8Array {
		const { blocks, process, finish } = Sha256Helper.start(text);
		process(0, blocks);
		return finish();
	}

	private static processBlock(view: DataView, offset: number, hash: Uint32Array, words: Uint32Array, work: Uint32Array): void {
		// Indices below are always in range: 64 words, 8 state values.
		for (const index of WORD_INDICES) {
			if (index < 16) {
				words[index] = view.getUint32(offset + index * 4);
			} else {
				const w15 = words[index - 15]!;
				const w2 = words[index - 2]!;
				const s0 = rotateRight(w15, 7) ^ rotateRight(w15, 18) ^ (w15 >>> 3);
				const s1 = rotateRight(w2, 17) ^ rotateRight(w2, 19) ^ (w2 >>> 10);
				words[index] = words[index - 16]! + s0 + words[index - 7]! + s1;
			}
		}
		work.set(hash);
		// Instead of moving all eight values (a to h) one place per round, their start moves.
		// After 64 rounds everything is back in its place.
		for (const index of WORD_INDICES) {
			const start = 64 - index;
			const a = work[start & 7]!;
			const e = work[(start + 4) & 7]!;
			const s1 = rotateRight(e, 6) ^ rotateRight(e, 11) ^ rotateRight(e, 25);
			const choice = (e & work[(start + 5) & 7]!) ^ (~e & work[(start + 6) & 7]!);
			const temp1 = work[(start + 7) & 7]! + s1 + choice + ROUND_CONSTANTS[index]! + words[index]!;
			const s0 = rotateRight(a, 2) ^ rotateRight(a, 13) ^ rotateRight(a, 22);
			const b = work[(start + 1) & 7]!;
			const c = work[(start + 2) & 7]!;
			const majority = (a & b) ^ (a & c) ^ (b & c);
			const d = (start + 3) & 7;
			work[d] = work[d]! + temp1;
			work[(start + 7) & 7] = temp1 + s0 + majority;
		}
		hash.forEach((value, index) => {
			hash[index] = value + work[index]!;
		});
	}

	private static toHex(bytes: Uint8Array): string {
		return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
	}

	static hex(text: string): string {
		return Sha256Helper.toHex(Sha256Helper.digest(text));
	}

	/** Same result as `hex`, with pauses in between, so a long text does not freeze the app. */
	static async hexInSteps(text: string): Promise<string> {
		const { blocks, process, finish } = Sha256Helper.start(text);
		const size = Sha256Helper.BLOCKS_PER_STEP;
		for (const step of Array.from({ length: Math.ceil(blocks / size) }, (_, index) => index)) {
			if (step > 0) await new Promise<void>(resolve => setTimeout(resolve, 0));
			process(step * size, Math.min(blocks, (step + 1) * size));
		}
		return Sha256Helper.toHex(finish());
	}

	/** Digest as base64url without padding, as PKCE wants it. */
	static base64Url(text: string): string {
		const bytes = Sha256Helper.digest(text);
		const bits = Array.from(bytes, byte => byte.toString(2).padStart(8, '0')).join('');
		return (bits.match(/.{1,6}/g) ?? []).map(chunk => BASE64URL_ALPHABET.charAt(Number.parseInt(chunk.padEnd(6, '0'), 2))).join('');
	}
}

const WORD_INDICES: readonly number[] = Array.from({ length: 64 }, (_, index) => index);
