import { SyncMergeHelper } from '../sync/SyncMergeHelper';

const rules = { independentFields: ['name', 'color'], setFields: ['ids'] };

describe('SyncMergeHelper', () => {
	it('writes equal data as equal text', () => {
		expect(SyncMergeHelper.canonicalJson({ b: [1, { d: undefined, c: 'ä' }], a: null })).toBe('{"a":null,"b":[1,{"c":"ä"}]}');
		expect(SyncMergeHelper.canonicalJson(JSON.parse('{"b":1,"a":[null,1.5,true]}'))).toBe(SyncMergeHelper.canonicalJson({ a: [undefined, 1.5, true], b: 1 }));
		const text = '{"__proto__":{"x":1},"constructor":2}';
		expect(SyncMergeHelper.canonicalJson(JSON.parse(text))).toBe(text);
	});

	it('keeps the changes of both sides when a common version is known', () => {
		const base = { name: 'A', color: 'red', rounds: [1], ids: ['1', '2'] };
		const merged = SyncMergeHelper.merge({ base, local: { ...base, name: 'B', ids: ['1', '2', '3'] }, remote: { ...base, color: 'blue', rounds: [1, 2], ids: ['2'] }, localIsNewer: false, rules });
		expect(merged).toEqual({ name: 'B', color: 'blue', rounds: [1, 2], ids: ['2', '3'] });
	});

	it('lets a field be cleared when only one side touched it', () => {
		const base = { name: 'A', color: 'red' };
		expect(SyncMergeHelper.merge({ base, local: { name: 'A' }, remote: { name: 'C', color: 'red' }, localIsNewer: false, rules })).toEqual({ name: 'C' });
	});

	it('never mixes fields that belong together', () => {
		const base = { players: ['a'], scores: [1] };
		const local = { players: ['a', 'b'], scores: [1] };
		const remote = { players: ['a'], scores: [2] };
		expect(SyncMergeHelper.merge({ base, local, remote, localIsNewer: true, rules })).toEqual(local);
		expect(SyncMergeHelper.merge({ base, local, remote, localIsNewer: false, rules })).toEqual(remote);
	});

	it('does not give up a value for an empty one when nobody knows what changed', () => {
		expect(SyncMergeHelper.merge({ local: { name: null, color: 'red' }, remote: { name: 'A' }, localIsNewer: true, rules })).toEqual({ name: 'A', color: 'red' });
	});
});
