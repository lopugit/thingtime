import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { appDataMarks, appDataThingIds, trustedOwnData } from './appDataMembership';

const folder = (shareId: string, folderId: string | null, key?: string, crystal = {}) => ({ shareId, folderId, thingtime: ['folder'], crystal, uniqueKeys: key ? [thingUniqueKey(key as any, 'hash')] : [] });
const rows = [
	folder('app', null, 'viewerAppData'), folder('deep', 'app'), folder('deeper', 'deep'),
	folder('labelled', null, undefined, { metadata: { appData: true } }), folder('loop-a', 'loop-b'), folder('loop-b', 'loop-a')
];
const store = (seen: string[][] = []) => ({ find: (query: any) => ({ toArray: async () => { seen.push(query.shareId.$in); return rows.filter((row) => query.shareId.$in.includes(row.shareId)); } }) });
const data = (shareId: string, folderId: string | null, thingtime = ['data']) => ({ shareId, folderId, thingtime });

test('every data Thing at any depth of an app data folder is found, whoever is looking', async () => {
	const found = await appDataThingIds(store(), [data('a', 'app'), data('b', 'deeper'), data('c', 'labelled'), data('d', 'loop-a'), data('e', 'missing'), data('f', null), data('g', 'app', ['folder'])]);
	assert.deepEqual([...found].sort(), ['a', 'b'], 'the editable label counts for nothing, and a loop ends');
});

test('a page reads each folder level once, and nothing for Things outside folders', async () => {
	const seen: string[][] = [];
	await appDataThingIds(store(seen), Array.from({ length: 50 }, (_, index) => data(`t${index}`, 'deeper')));
	assert.deepEqual(seen, [['deeper'], ['deep'], ['app']]);
	await appDataThingIds(store(seen), [data('loose', null), data('page', 'app', ['webpage'])]);
	assert.equal(seen.length, 3);
});

test('a Thing that an app wrote is found wherever it is, without a read', async () => {
	const seen: string[][] = [];
	const found = await appDataThingIds(store(seen), [{ ...data('moved', null), appWritten: { rootId: 'app' } }, { ...data('imported', 'labelled'), appWritten: {} }, data('own', null)]);
	assert.deepEqual([...found], ['moved', 'imported']);
	assert.equal(seen.length, 0);
	assert.deepEqual(trustedOwnData(), { appWritten: { $exists: false } });
});

test('data Things that act as folders count, and wide or deep trees are read in bounded batches', async () => {
	const wide = Array.from({ length: 1200 }, (_, index) => folder(`w${index}`, 'typed'));
	const deep = Array.from({ length: 3000 }, (_, index) => folder(`d${index}`, index ? `d${index - 1}` : 'app'));
	const all = new Map([...rows, { ...folder('typed', 'app', undefined, { type: 'folder' }), thingtime: ['data'] }, ...wide, ...deep].map((entry) => [entry.shareId, entry]));
	const sizes: number[] = [];
	const things = { find: (query: any) => ({ toArray: async () => {
		assert.ok(query.$or.some((part: any) => part.thingtime === 'folder') && JSON.stringify(query.$or).includes('crystal.type'), 'the shared folder match');
		sizes.push(query.shareId.$in.length);
		return query.shareId.$in.map((id: string) => all.get(id)).filter(Boolean);
	} }) };
	assert.equal((await appDataThingIds(things, [data('t', 'typed'), ...wide.map((entry, index) => data(`t${index}`, entry.shareId))])).size, 1201);
	assert.deepEqual([Math.max(...sizes), sizes.length], [500, 4], 'the app folder itself is read with the last level');
	assert.equal((await appDataThingIds(things, deep.map((entry, index) => data(`x${index}`, entry.shareId)))).size, 3000);
});

test('every reader that treats a person’s own data Thing as authority leaves out what an app wrote', () => {
	const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
	// Each query for such a row, by the text that starts it. A new one needs the same rule.
	const readers: [string, RegExp][] = [
		['lopu/userVault.ts', /thingtime: 'data',.*'crystal\.systemType'/g], ['lopu/voice.ts', /thingtime: 'data',.*'crystal\.systemType'/g],
		['ai/savedWaterfalls.ts', /thingtime: 'data',.*'crystal\.systemType'/g], ['serviceWorkspaces/access.ts', /thingtime: 'data',.*'crystal\.workspaceId'/g],
		['things/things.ts', /thingtime: 'data',.*'crystal\.schemaId': schema\.id/g], ['actions/delegatedRun.ts', /thingtime: 'data', ownerId: owner\.id/g],
		['things/shareItems.ts', /thingtime: 'data', \$and: \[ORDINARY.*/g]
	];
	for (const [path, query] of readers) {
		const lines = source(path).split('\n').filter((line) => new RegExp(query.source).test(line));
		assert.ok(lines.length, `${path} still has this query`);
		for (const line of lines) assert.match(line, /trustedOwnData\(\)/, `${path}: ${line.trim()}`);
	}
	assert.match(source('things/things.ts'), /includes\('data'\) \|\| isAppWritten\(doc\)/, 'webpage activation');
});

test('a read says which app wrote a row to its owner only', async () => {
	const row: any = { shareId: 'a', ownerId: 'me', thingtime: ['data'], appWritten: { rootId: 'app', rootOwnerId: 'them' } }, own: any = { shareId: 'b', ownerId: 'me', thingtime: ['data'] };
	const none = { find: () => ({ toArray: async () => [] }) };
	const mine = await appDataMarks(none, [row, own], 'me'), theirs = await appDataMarks(none, [row], 'them');
	assert.deepEqual([mine(row), mine(own), theirs(row)], [{ appData: true, appWritten: { rootId: 'app' } }, {}, { appData: true }]);
});
