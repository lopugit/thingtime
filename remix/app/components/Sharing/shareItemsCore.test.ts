import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShareItem } from '~/api/utils/things/shareItems';
import { customNotice, levelTick, ruleText, runTick, setLevel, setRun, shareChanges } from './shareItemsCore';

const helpers = 'tt:group/helpers', bob = 'tt:user/bob';
const item = (entries: string[], patch: Partial<ShareItem> = {}): ShareItem => ({
	id: 'a', kind: 'action', name: 'Create task', source: 'dependency', usedBy: null, neededToRender: false, includedByRoot: false, canShare: true,
	audience: { entries, revision: 'r1' }, run: { entries: [], revision: null, ready: true }, ...patch
});
const changesOf = (thing: ShareItem, draft: any) => shareChanges(new Map([[thing.id, thing]]), { [thing.id]: draft });

test('Edit shows View and Comment ticked and locked; Run is never implied', () => {
	const thing = item(['tt:custom', 'tt:user', `${helpers}/write`]);
	for (const option of ['read', 'comment'] as const) assert.deepEqual([levelTick(thing, undefined, [helpers], option).checked, levelTick(thing, undefined, [helpers], option).locked], [true, true]);
	assert.deepEqual(levelTick(thing, undefined, [helpers], 'write'), { checked: true, mixed: false, locked: false });
	assert.equal(runTick(thing, undefined, [helpers]).checked, false);
	assert.equal(levelTick(thing, undefined, [helpers, bob], 'write').mixed, true);
	assert.equal(levelTick(thing, undefined, [], 'write').checked, false);
});

test('a part the page uses is ticked and locked for View, whoever is chosen', () => {
	const tick = levelTick(item(['tt:user'], { includedByRoot: true }), undefined, [], 'read');
	assert.deepEqual([tick.checked, tick.locked, tick.why], [true, true, 'Included because this page uses it']);
});

test('ticking and unticking leaves nothing behind', () => {
	const thing = item(['tt:user']);
	const on = setLevel(thing, undefined, [helpers], 'write', true);
	assert.deepEqual(changesOf(thing, on), [{ id: 'a', audience: { add: ['tt:custom', `${helpers}/write`], remove: [], expectedRevision: 'r1' } }]);
	assert.deepEqual(changesOf(thing, setLevel(thing, on, [helpers], 'write', false)), []);
	const editor = item(['tt:custom', 'tt:user', `${helpers}/write`]);
	assert.deepEqual(changesOf(editor, setLevel(editor, undefined, [helpers], 'write', false))[0].audience, { add: [helpers], remove: [`${helpers}/write`], expectedRevision: 'r1' });
	assert.deepEqual(changesOf(thing, setRun(undefined, [helpers, bob], true)), [{ id: 'a', run: { add: [helpers, bob], remove: [], expectedRevision: null } }]);
});

test('a first Comment or Edit says what it does to everyone else', () => {
	const open = item(['tt:all', 'tt:user']), closed = item(['tt:user']);
	assert.match(customNotice(open, setLevel(open, undefined, [bob], 'comment', true))!, /everyone else .* only be able to read/);
	assert.match(customNotice(closed, setLevel(closed, undefined, [bob], 'comment', true))!, /Nobody else/);
	assert.equal(customNotice(open, setLevel(open, undefined, [bob], 'read', true)), null);
	const custom = item(['tt:custom', 'tt:user']);
	assert.equal(customNotice(custom, setLevel(custom, undefined, [bob], 'write', true)), null);
});

test('rules read as a sentence', () => {
	assert.equal(ruleText({ operation: 'read', schema: 'Task', folder: 'Board data', ids: null, fields: ['title'], count: 12 }), 'Its runs can read all “Task” in “Board data”: only title. 12 now.');
	assert.equal(ruleText({ operation: 'create', schema: 'Task', folder: null, ids: null, fields: '*', count: null }), 'Its runs can create “Task”: every field.');
});
