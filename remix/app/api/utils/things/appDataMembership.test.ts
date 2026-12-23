import assert from 'node:assert/strict';
import test from 'node:test';

import { thingUniqueKey } from '../mongodb/uniqueKeys';
import { appDataThingIds } from './appDataMembership';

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
