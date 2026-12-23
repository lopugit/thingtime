import assert from 'node:assert/strict';
import test from 'node:test';
import type { ShareItem } from '~/api/utils/things/shareItems';
import { audienceText, blockedSubjects, customNotice, includedText, levelTick, ruleText, runTick, saveInParts, setLevel, setRun, shareChanges } from './shareItemsCore';

const helpers = 'tt:group/helpers', bob = 'tt:user/bob';
const item = (entries: string[], patch: Partial<ShareItem> = {}): ShareItem => ({
	id: 'a', kind: 'action', name: 'Create task', source: 'dependency', usedBy: null, neededToRender: false, includedByRoot: false, includedBy: [], mayBeIncluded: false, canShare: true,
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

test('View is ticked for what someone can really open, and says why', () => {
	const open = item(['tt:all']);
	assert.equal(audienceText(open), 'Everyone can open it.');
	assert.deepEqual(levelTick(open, undefined, [bob, helpers], 'read'), { checked: true, mixed: false, locked: true, why: 'Everyone can already open it' });
	assert.equal(levelTick(open, undefined, [bob], 'comment').checked, false);
	assert.equal(audienceText(item(['tt:user', 'tt:hidden', 'tt:userFriends'])), 'Anyone with the link can open it. Your friends can open it.');
	assert.equal(audienceText(item(['tt:user', bob])), null);
	assert.equal(levelTick(item(['tt:user', bob]), undefined, [bob], 'read').locked, false);
});

test('an exclusion on the Thing is shown and never ticked over', () => {
	const thing = item(['tt:user', '-tt:user/bob', 'tt:user/bob']);
	assert.deepEqual(levelTick(thing, undefined, [bob], 'read'), { checked: false, mixed: false, locked: true, why: 'Blocked on the Thing itself' });
	assert.equal(levelTick(thing, undefined, [bob], 'write').locked, true);
	assert.deepEqual(blockedSubjects(thing), [bob]);
	assert.deepEqual(changesOf(thing, setLevel(thing, undefined, [bob], 'write', true)), []);
	const both = setLevel(thing, undefined, [bob, helpers], 'read', true);
	assert.deepEqual(changesOf(thing, both)[0].audience!.add, [helpers]);
	assert.deepEqual(levelTick(thing, both, [bob, helpers], 'read'), { checked: true, mixed: true, locked: false }, 'one click still clears it');
	assert.equal(levelTick(item(['tt:all', '-tt:user/bob']), undefined, [bob], 'read').checked, false);
});

test('a part another shared page uses is locked for the people who can open that page', () => {
	const thing = item(['tt:user'], { source: 'folder', includedBy: [{ id: 'p', name: 'Board', entries: ['tt:user', helpers] }] });
	assert.deepEqual(levelTick(thing, undefined, [helpers], 'read'), { checked: true, mixed: false, locked: true, why: 'Included because “Board” uses it' });
	assert.equal(levelTick(thing, undefined, [bob], 'read').checked, false);
	assert.match(includedText(thing)!, /^Included because “Board” uses it/);
	assert.match(includedText(item(['tt:user'], { mayBeIncluded: true }))!, /^May be included/);
	assert.equal(includedText(item(['tt:user'])), null);
});

test('saving in parts counts what was saved before a part failed', async () => {
	const changes = Array.from({ length: 45 }, (_, index) => ({ id: String(index) }));
	const sent: number[] = [];
	assert.deepEqual(await saveInParts(changes, 20, async (part) => { if (sent.length === 1) throw new Error('lost'); sent.push(part.length); }), { saved: 20, failure: new Error('lost') });
	assert.deepEqual(await saveInParts(changes, 20, async (part) => { sent.push(part.length); }), { saved: 45 });
	assert.deepEqual(sent, [20, 20, 20, 5]);
});
