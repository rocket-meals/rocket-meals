import { getSyncIndexName, SYNC_KEEP_OLD_VERSIONS_MS, SyncEngine } from '../sync/SyncEngine';
import type { SyncLocalList, SyncMark, SyncMarkStore, SyncRemoteFile, SyncRemoteStore, SyncStateStore, SyncSummary } from '../sync/SyncEngine';
import { SyncError } from '../sync/SyncError';
import type { SyncRecord } from '../sync/SyncMergeHelper';

const APP = 'probe';
const INDEX = getSyncIndexName(APP);

/** Google Drive in memory. */
class FakeDrive implements SyncRemoteStore {
	files: (SyncRemoteFile & { text: string })[] = [];
	time = Date.parse('2026-01-01T00:00:00Z');
	private counter = 0;
	/** Runs before a call, to throw or to act as another device. */
	before: (call: string, name: string) => Promise<void> | void = () => undefined;

	private stamp(): string {
		this.time += 1000;
		return new Date(this.time).toISOString();
	}

	private get(id: string) {
		const file = this.files.find(candidate => candidate.id === id);
		if (!file) throw new SyncError('google', '404');
		return file;
	}

	async list() {
		await this.before('list', '');
		return this.files.map(({ text: _text, ...file }) => file);
	}

	async read(id: string) {
		await this.before('read', this.get(id).name);
		return this.get(id).text;
	}

	async create(name: string, text: string) {
		await this.before('create', name);
		this.counter += 1;
		const stamp = this.stamp();
		const file = { id: `f${this.counter}`, name, createdTime: stamp, modifiedTime: stamp };
		this.files.push({ ...file, text });
		return file;
	}

	async update(id: string, text: string) {
		await this.before('update', this.get(id).name);
		Object.assign(this.get(id), { text, modifiedTime: this.stamp() });
	}

	async remove(id: string) {
		await this.before('remove', this.get(id).name);
		this.files = this.files.filter(file => file.id !== id);
	}

	text(name: string): string {
		return this.files.find(file => file.name === name)?.text ?? '';
	}
}

/** A device with its own storage. Everything the app would keep in SQLite. */
class Device implements SyncMarkStore, SyncStateStore {
	items = new Map<string, string>();
	marks = new Map<string, SyncMark>();
	state: string | null = null;
	clock = 1000;
	private counter = 0;
	/** Runs right before the sync writes an entry, to simulate the user being faster. */
	beforeWrite: (id: string) => void = () => undefined;
	readonly drive: FakeDrive;

	constructor(drive: FakeDrive) {
		this.drive = drive;
	}

	// What the user does
	set(id: string, value: SyncRecord, at = (this.clock += 1)) {
		this.items.set(id, JSON.stringify({ id, ...value }));
		this.mark(id, 'changed', at);
	}
	edit(id: string, value: SyncRecord, at?: number) {
		this.set(id, { ...this.get(id), ...value }, at);
	}
	delete(id: string, at = (this.clock += 1)) {
		this.items.delete(id);
		this.mark(id, 'deleted', at);
	}
	get(id: string): SyncRecord {
		return JSON.parse(this.items.get(id) ?? '{}') as SyncRecord;
	}
	get ids(): string {
		return [...this.items.keys()].sort((a, b) => a.localeCompare(b)).join();
	}
	private mark(id: string, kind: 'changed' | 'deleted', at: number): SyncMark {
		this.counter += 1;
		const mark: SyncMark = { list: 'things', id, kind, at, token: `m${this.counter}` };
		this.marks.set(id, mark);
		return mark;
	}

	// SyncMarkStore and SyncStateStore
	async load(): Promise<never> {
		throw new Error('see engine()');
	}
	async put(mark: Omit<SyncMark, 'token'>) {
		return this.mark(mark.id, mark.kind, mark.at);
	}
	async clear(marks: readonly SyncMark[]) {
		for (const mark of marks) {
			if (this.marks.get(mark.id)?.token === mark.token) this.marks.delete(mark.id);
		}
	}
	async save(text: string, expected: unknown) {
		if (this.state !== expected) return false;
		this.state = text;
		return true;
	}

	engine(): SyncEngine {
		const list: SyncLocalList = {
			name: 'things',
			rules: { independentFields: ['rating', 'note'], setFields: ['members'] },
			listIds: async () => [...this.items.keys()],
			read: async id => {
				const token = this.items.get(id);
				return token === undefined ? null : { value: token === 'damaged' ? null : (JSON.parse(token) as SyncRecord), token };
			},
			write: async (id, value, expected) => {
				this.beforeWrite(id);
				if ((this.items.get(id) ?? null) !== expected) return false;
				this.items.set(id, JSON.stringify(value));
				return true;
			},
			remove: async (id, expected) => {
				this.beforeWrite(id);
				if (this.items.get(id) !== expected) return false;
				this.items.delete(id);
				return true;
			},
			isValid: (id, value) => value.id === id,
		};
		return new SyncEngine({
			app: APP,
			lists: [list],
			remote: this.drive,
			marks: { load: async () => [...this.marks.values()], put: mark => this.put(mark), clear: marks => this.clear(marks) },
			state: { load: async () => ({ text: this.state, token: this.state }), save: (text, expected) => this.save(text, expected) },
			createStoreId: () => `store-${Math.random()}`,
			now: () => this.clock,
		});
	}

	sync(): Promise<SyncSummary> {
		return this.engine().run();
	}
}

function setup() {
	const drive = new FakeDrive();
	return { drive, a: new Device(drive), b: new Device(drive) };
}

/** Both devices with the same entry, already synced. */
async function setupShared(value: SyncRecord = { track: [1, 2], rating: null }) {
	const devices = setup();
	devices.a.set('x', value);
	await devices.a.sync();
	await devices.b.sync();
	return devices;
}

describe('SyncEngine', () => {
	it('brings the entries of both devices together', async () => {
		const { a, b } = setup();
		a.set('a1', { n: 1 });
		b.set('b1', { n: 2 });
		await a.sync();
		const summary = await b.sync();
		await a.sync();
		expect(a.ids).toBe('a1,b1');
		expect(b.ids).toBe('a1,b1');
		expect(summary.pulled).toEqual([{ list: 'things', id: 'a1', isNew: true }]);
	});

	it('changes nothing when nothing changed', async () => {
		const { drive, a, b } = await setupShared();
		const files = JSON.stringify(drive.files);
		await a.sync();
		await b.sync();
		expect(JSON.stringify(drive.files)).toBe(files);
		expect(a.marks.size).toBe(0);
	});

	it('passes an edit and a deletion on', async () => {
		const { a, b } = await setupShared();
		a.edit('x', { rating: 5 });
		await a.sync();
		await b.sync();
		expect(b.get('x').rating).toBe(5);
		b.delete('x');
		await b.sync();
		const summary = await a.sync();
		expect(a.ids).toBe('');
		expect(summary.removed).toEqual([{ list: 'things', id: 'x' }]);
	});

	it('passes a value on that goes back to an earlier one', async () => {
		const { a, b } = await setupShared({ rating: 1 });
		for (const rating of [2, 1, 2, 1]) {
			a.edit('x', { rating });
			await a.sync();
			await b.sync();
			expect(b.get('x').rating).toBe(rating);
		}
	});

	it('never takes a missing entry for a deleted one', async () => {
		const { a, b } = await setupShared();
		a.items.clear();
		await a.sync();
		expect(a.ids).toBe('x');
		await b.sync();
		expect(b.ids).toBe('x');
	});

	it('does not touch the store when the local list cannot be read', async () => {
		const { drive, a } = await setupShared();
		const files = JSON.stringify(drive.files);
		const items = a.items;
		a.items = { keys: () => { throw new Error('database locked'); } } as unknown as Map<string, string>;
		await expect(a.sync()).rejects.toThrow('database locked');
		a.items = items;
		expect(JSON.stringify(drive.files)).toBe(files);
	});

	it('merges independent changes of both devices to one entry', async () => {
		const { a, b } = await setupShared({ track: [1], rating: null, note: null, members: ['m1', 'm2'] });
		a.edit('x', { rating: 4, members: ['m1', 'm2', 'm3'] });
		b.edit('x', { note: 'rain', members: ['m1', 'm4'] });
		await a.sync();
		await b.sync();
		await a.sync();
		expect(a.get('x')).toEqual({ id: 'x', track: [1], rating: 4, note: 'rain', members: ['m1', 'm4', 'm3'] });
		expect(b.get('x')).toEqual(a.get('x'));
	});

	it('takes the later change when both changed the same field and keeps both versions in the store', async () => {
		const { drive, a, b } = await setupShared({ rating: 1 });
		a.edit('x', { rating: 5 }, 5000);
		b.edit('x', { rating: 2 }, 4000);
		await a.sync();
		await b.sync();
		await a.sync();
		expect([a.get('x').rating, b.get('x').rating]).toEqual([5, 5]);
		expect(drive.files.some(file => file.text.includes('"rating":2'))).toBe(true);
	});

	it('lets a change win over a deletion on the other device, in both orders', async () => {
		const first = await setupShared();
		first.a.delete('x', 9000);
		first.b.edit('x', { rating: 3 }, 2000);
		await first.a.sync();
		await first.b.sync();
		await first.a.sync();
		expect([first.a.get('x').rating, first.b.get('x').rating]).toEqual([3, 3]);

		const second = await setupShared();
		second.a.delete('x', 9000);
		second.b.edit('x', { rating: 3 }, 2000);
		await second.b.sync();
		await second.a.sync();
		expect(second.a.get('x').rating).toBe(3);
	});

	it('joins two devices that already hold different versions of the same entry', async () => {
		const { a, b } = setup();
		// Both restored from the same exported backup, no common sync state, no marks.
		a.items.set('x', JSON.stringify({ id: 'x', rating: 4, note: null }));
		b.items.set('x', JSON.stringify({ id: 'x', rating: null, note: 'sun' }));
		await a.sync();
		await b.sync();
		await a.sync();
		expect(a.get('x')).toEqual({ id: 'x', rating: 4, note: 'sun' });
		expect(b.get('x')).toEqual(a.get('x'));
	});

	it('repairs a table of contents that another device overwrote at the same moment', async () => {
		const { drive, a, b } = await setupShared({ rating: 1 });
		const before = drive.text(INDEX);
		a.edit('x', { rating: 5 });
		a.set('y', { n: 1 });
		await a.sync();
		// b had read the old table before and writes it back now.
		Object.assign(drive.files.find(file => file.name === INDEX) ?? {}, { text: before });
		await b.sync();
		expect(b.get('x').rating).toBe(1);
		await a.sync();
		expect(a.get('x').rating).toBe(5);
		expect(a.ids).toBe('x,y');
		await b.sync();
		expect(b.get('x').rating).toBe(5);
		expect(b.ids).toBe('x,y');
	});

	it('merges when another device built on the overwritten version', async () => {
		const { drive, a, b } = await setupShared({ rating: 1, note: null });
		const before = drive.text(INDEX);
		a.edit('x', { rating: 5 });
		await a.sync();
		Object.assign(drive.files.find(file => file.name === INDEX) ?? {}, { text: before });
		b.edit('x', { note: 'wind' });
		await b.sync();
		await a.sync();
		await b.sync();
		expect(a.get('x')).toEqual({ id: 'x', rating: 5, note: 'wind' });
		expect(b.get('x')).toEqual(a.get('x'));
	});

	it('starts over when another device writes during the run', async () => {
		const { drive, a, b } = await setupShared();
		a.set('from-a', { n: 1 });
		b.set('from-b', { n: 2 });
		const state = { done: false };
		drive.before = async (call, name) => {
			if (state.done || call !== 'create' || !name.includes('item')) return;
			state.done = true;
			await b.sync();
		};
		await a.sync();
		await b.sync();
		expect(a.ids).toBe('from-a,from-b,x');
		expect(b.ids).toBe('from-a,from-b,x');
	});

	it('joins two tables of contents that were created at the same time', async () => {
		const { drive, a, b } = setup();
		const other = new FakeDrive();
		a.set('a1', { n: 1 });
		b.set('b1', { n: 1 });
		await a.sync();
		await new Proxy(b, { get: (target, key) => (key === 'drive' ? other : Reflect.get(target, key)) as unknown }).sync();
		drive.files.push(...other.files.map(file => ({ ...file, id: `other-${file.id}` })));
		await a.sync();
		await b.sync();
		await a.sync();
		expect(a.ids).toBe('a1,b1');
		expect(b.ids).toBe('a1,b1');
	});

	it('keeps what the user changes while the sync is writing', async () => {
		const { a, b } = await setupShared({ rating: 1, note: null });
		b.edit('x', { note: 'fog' });
		await b.sync();
		const state = { done: false };
		a.beforeWrite = () => {
			if (state.done) return;
			state.done = true;
			a.edit('x', { rating: 5 });
		};
		const summary = await a.sync();
		expect(summary.again).toBe(true);
		expect(a.get('x').rating).toBe(5);
		await a.sync();
		await b.sync();
		expect(a.get('x')).toEqual({ id: 'x', rating: 5, note: 'fog' });
		expect(b.get('x')).toEqual(a.get('x'));
	});

	it('does not bring back what the user deletes while the sync is running', async () => {
		const { drive, a, b } = await setupShared();
		const state = { done: false };
		drive.before = call => {
			if (state.done || call !== 'list') return;
			state.done = true;
			a.delete('x');
		};
		expect((await a.sync()).again).toBe(true);
		expect(a.ids).toBe('');
		await a.sync();
		await b.sync();
		expect(b.ids).toBe('');
	});

	it('survives a stop at any point', async () => {
		for (const stopAt of Array.from({ length: 14 }, (_, index) => index)) {
			const { drive, a, b } = await setupShared({ rating: 1, note: null });
			a.edit('x', { rating: 5 });
			a.set('a1', { n: 1 });
			b.edit('x', { note: 'ice' });
			b.set('b1', { n: 1 });
			await b.sync();
			const state = { calls: 0 };
			drive.before = () => {
				state.calls += 1;
				if (state.calls > stopAt) throw new SyncError('offline');
			};
			await a.sync().catch((error: unknown) => expect(SyncError.codeOf(error)).toBe('offline'));
			drive.before = () => undefined;
			await a.sync();
			await b.sync();
			expect(a.ids).toBe('a1,b1,x');
			expect(b.ids).toBe('a1,b1,x');
			expect(a.get('x')).toEqual({ id: 'x', rating: 5, note: 'ice' });
			expect(b.get('x')).toEqual(a.get('x'));
		}
	});

	it('leaves everything alone when a file is damaged or newer', async () => {
		for (const [text, code] of [
			['xx', 'format'],
			['{"app":"other","version":1,"store":"s","lists":{}}', 'format'],
			['{"app":"probe","version":1,"store":"s","lists":{"things":{"x":{"v":1}}}}', 'format'],
			['{"app":"probe","version":2,"store":"s","lists":{}}', 'newer'],
		] as const) {
			const { drive, a } = await setupShared();
			Object.assign(drive.files.find(file => file.name === INDEX) ?? {}, { text });
			await a.sync().then(
				() => { throw new Error('must fail'); },
				(error: unknown) => expect(SyncError.codeOf(error)).toBe(code)
			);
			expect(drive.text(INDEX)).toBe(text);
			expect(a.ids).toBe('x');
		}
	});

	it('skips a damaged or missing version, keeps the rest working and heals later', async () => {
		const { drive, a, b } = setup();
		a.set('good', { n: 1 });
		a.set('bad', { n: 2 });
		await a.sync();
		const bad = drive.files.find(file => file.text.includes('"n":2'));
		drive.files = drive.files.filter(file => file !== bad);
		const summary = await b.sync();
		expect(summary.skipped).toBe(1);
		expect(b.ids).toBe('good');
		await a.sync();
		await b.sync();
		expect(b.ids).toBe('bad,good');
	});

	it('does not upload or overwrite an entry that is damaged on the device', async () => {
		const { drive, a } = await setupShared();
		a.items.set('x', 'damaged');
		const files = drive.files.length;
		expect((await a.engine().run({ fullScan: true })).skipped).toBe(1);
		expect(a.items.get('x')).toBe('damaged');
		expect(drive.files.length).toBe(files);
	});

	it('uploads everything again after the user emptied the store, and deletes nothing', async () => {
		const { drive, a, b } = await setupShared();
		a.delete('x');
		a.set('y', { n: 1 });
		await a.sync();
		drive.files = [];
		await b.sync();
		await a.sync();
		await b.sync();
		expect(a.ids).toBe('x,y');
		expect(b.ids).toBe('x,y');
	});

	it('finds unmarked changes with a full scan', async () => {
		const { a, b } = await setupShared({ rating: 1 });
		a.edit('x', { rating: 2 });
		a.marks.clear();
		await a.engine().run({ fullScan: true });
		await b.sync();
		expect(b.get('x').rating).toBe(2);
	});

	it('does not save its state over a restored backup', async () => {
		const { drive, a } = await setupShared();
		a.set('y', { n: 1 });
		drive.before = call => {
			if (call === 'create') a.state = 'restored';
		};
		await expect(a.sync()).rejects.toMatchObject({ code: 'busy' });
		expect(a.state).toBe('restored');
	});

	it('removes old versions only after the safety period', async () => {
		const { drive, a } = await setupShared({ rating: 1 });
		const versions = () => drive.files.filter(file => file.name !== INDEX).length;
		a.clock = drive.time;
		a.edit('x', { rating: 2 });
		a.set('gone', { n: 1 });
		await a.sync();
		a.delete('gone');
		await a.sync();
		expect(versions()).toBe(3);
		drive.time += SYNC_KEEP_OLD_VERSIONS_MS / 2;
		a.clock = drive.time;
		a.set('z', { n: 1 });
		await a.sync();
		await a.sync();
		expect(versions()).toBe(4);
		drive.time += SYNC_KEEP_OLD_VERSIONS_MS;
		a.clock = drive.time;
		a.set('z2', { n: 1 });
		await a.sync();
		await a.sync();
		expect(drive.files.map(file => file.text).filter(text => text.startsWith('{"id"') || text.startsWith('{"n"') || text.includes('"rating"')).length).toBe(3);
		expect(a.ids).toBe('x,z,z2');
		const fresh = new Device(drive);
		await fresh.sync();
		expect(fresh.ids).toBe('x,z,z2');
	});

	it('keeps lists a newer app version added', async () => {
		const { drive, a } = await setupShared();
		const index = JSON.parse(drive.text(INDEX)) as { lists: Record<string, unknown> };
		index.lists.future = { f: { v: 'v', t: 1, a: [] } };
		Object.assign(drive.files.find(file => file.name === INDEX) ?? {}, { text: JSON.stringify(index) });
		a.set('y', { n: 1 });
		await a.sync();
		expect(drive.text(INDEX)).toContain('"future":{"f":');
	});

	it('converges and loses nothing in a long random run with three devices', async () => {
		const seed = { value: 42 };
		const random = (limit: number) => {
			seed.value = (seed.value * 1103515245 + 12345) % 2147483648;
			return Math.floor((seed.value / 2147483648) * limit);
		};
		for (const _round of Array.from({ length: 40 })) {
			const { drive, a, b } = setup();
			const devices = [a, b, new Device(drive)];
			const deleted = new Set<string>();
			const created = new Set<string>();
			for (const step of Array.from({ length: 60 }, (_, index) => index)) {
				const device = devices[random(3)]!;
				device.clock = 10000 + step * 10 + random(2000);
				const ids = [...device.items.keys()];
				const id = ids[random(ids.length)];
				const action = random(10);
				if (action < 2 || !id) {
					created.add(`i${step}`);
					device.set(`i${step}`, { rating: null, track: [step] });
				} else if (action < 5) {
					device.edit(id, { rating: random(5) });
				} else if (action < 6) {
					device.delete(id);
					deleted.add(id);
				} else {
					const failAt = random(30);
					const state = { calls: 0 };
					drive.before = () => {
						state.calls += 1;
						if (failAt < 10 && state.calls > failAt) throw new SyncError('offline');
					};
					await device.sync().catch(() => undefined);
					drive.before = () => undefined;
				}
			}
			for (const device of [...devices, ...devices, ...devices]) await device.sync();
			const contents = devices.map(device => JSON.stringify([...device.items.keys()].sort((x, y) => x.localeCompare(y)).map(id => Object.entries(device.get(id)).sort(([x], [y]) => x.localeCompare(y)))));
			expect(new Set(contents).size).toBe(1);
			for (const id of created) {
				if (!deleted.has(id)) expect(a.items.has(id)).toBe(true);
			}
		}
	});
});
