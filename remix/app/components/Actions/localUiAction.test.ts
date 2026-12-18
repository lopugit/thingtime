import { DEFAULT_FEATURE_LIMITS } from '../../api/utils/subscriptions/featureLimits';
import assert from 'node:assert/strict';
import test from 'node:test';
import { modifierSelectionInput, reducePageSelection, type PageSelection, reduceLocalUi } from './localUiAction';

test('local choices and counters change only this instance and respect bounds', () => {
	const defaults = { active: '1', on: true, count: 3 };
	let state = reduceLocalUi({}, defaults, { op: 'set', key: 'active', value: '2' });
	state = reduceLocalUi(state, defaults, { op: 'toggle', key: 'on' });
	state = reduceLocalUi(state, defaults, { op: 'increment', key: 'count', step: 10, max: 5 });
	assert.deepEqual(state, { active: '2', on: false, count: 5 });
	assert.deepEqual(defaults, { active: '1', on: true, count: 3 });
	assert.deepEqual(reduceLocalUi(state, defaults, { op: 'reset' }), {});
});

test('local actions cannot replace runtime authority, and a finite tier bounds their state', () => {
	const state = { active: '1' };
	for (const key of ['__proto__', 'constructor', 'prototype', 'viewer', 'query', 'last', 'result', 'installAvailable', 'pending', 'pendingAction', 'page', 'a.b']) {
		assert.equal(reduceLocalUi(state, {}, { op: 'set', key, value: 'injected' }), state);
	}
	for (const value of [NaN, Infinity, {}, []]) assert.equal(reduceLocalUi(state, {}, { op: 'set', key: 'active', value }), state);
	const full = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`k${i}`, i]));
	const finite = { ...DEFAULT_FEATURE_LIMITS, stateValues: 32, stateValueChars: 2000 };
	assert.equal(reduceLocalUi(state, {}, { op: 'set', key: 'active', value: 'x'.repeat(2001) }, finite), state);
	assert.equal(reduceLocalUi(full, {}, { op: 'set', key: 'extra', value: 1 }, finite), full);
	assert.equal(reduceLocalUi(full, {}, { op: 'set', key: 'k1', value: 9 }, finite).k1, 9);
	assert.equal(Object.keys(reduceLocalUi(full, {}, { op: 'set', key: 'extra', value: 'x'.repeat(50_000) })).length, 33);
});

test('cycles operate on a bounded declared set', () => {
	assert.deepEqual(reduceLocalUi({}, { tab: 'last' }, { op: 'cycle', key: 'tab', values: ['first', 'last'] }), { tab: 'first' });
	assert.deepEqual(reduceLocalUi({}, {}, { op: 'cycle', key: 'tab', values: [] }), {});
});

test('selection patches are atomic and typing can clear related draft fields', () => {
	const state = { address: 'Old road', place: 'old-place' };
	const selected = reduceLocalUi(state, {}, { op: 'patch', values: { address: 'New road', place: 'new-place' } });
	assert.deepEqual(selected, { address: 'New road', place: 'new-place' });
	assert.deepEqual(reduceLocalUi(selected, {}, { op: 'set', key: 'address', value: '', clear: ['place'] }), { address: '', place: '' });
	for (const values of [{ address: 'new', viewer: 'forged' }, { address: 'new', bad: {} }, JSON.parse('{"__proto__":"bad"}'), Array(3).fill('x')])
		assert.equal(reduceLocalUi(state, {}, { op: 'patch', values }), state);
	const full = Object.fromEntries(Array.from({ length: 32 }, (_, i) => [`k${i}`, i]));
	assert.equal(reduceLocalUi(full, {}, { op: 'patch', values: { extra: 1 } }, { ...DEFAULT_FEATURE_LIMITS, stateValues: 32 }), full);
	for (const clear of [['viewer'], ['address'], ['x.y'], { place: '' }])
		assert.equal(reduceLocalUi(state, {}, { op: 'set', key: 'address', value: 'new', clear }), state);
});

test('query navigation encodes values and stays on the current page', async () => {
	const { localQueryHref } = await import('./localUiAction');
	assert.equal(localQueryHref('page-1', { q: 'A&B #?', page: 2 }), '/p/page-1?q=A%26B+%23%3F&page=2');
	for (const params of [{ mode: 'edit' }, { key: 'secret' }, { x: {} }, { x: [false] }, JSON.parse('{"__proto__":"x"}')])
		assert.equal(localQueryHref('page-1', params), null);
	assert.equal(localQueryHref('https://evil.example', {}), null);
	assert.equal(localQueryHref(null, {}), null);
});

test('query forms carry exact selections and explicit clears', async () => {
	const { localQueryFormInput, localQueryParams } = await import('./localUiAction');
	const projectIds = Array.from({ length: 8 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
	const { params } = localQueryFormInput({ op: 'query', form: true, params: { projectIds: '', statuses: 'active' } }, { projectIds, statuses: [] });
	const query = localQueryParams(params);
	assert.equal(query?.get('projectIds'), JSON.stringify(projectIds));
	assert.equal(query?.get('statuses'), '[]');
	assert.equal(localQueryParams({ statuses: [' In review, external ', 'active'] })?.get('statuses'), '[" In review, external ","active"]');
});


test('in-page query selection preserves literal values and rejects route authority atomically', async () => {
	const { localQueryParams } = await import('./localUiAction');
	const selected = localQueryParams({ view: 'favourite', id: 'A&B #?', show: false, count: 0 });
	assert.ok(selected);
	assert.deepEqual(Object.fromEntries(selected), { view: 'favourite', id: 'A&B #?', show: 'false', count: '0' });
	assert.deepEqual(Object.fromEntries(localQueryParams({})!), {});
	for (const invalid of [{ view: 'favourite', mode: 'edit' }, { view: 'favourite', key: 'bearer' }, { view: 'favourite', nested: {} }, JSON.parse('{"view":"favourite","__proto__":"bad"}')]) {
		assert.equal(localQueryParams(invalid), null);
	}
});


test('query forms collect only declared names, preserve exclusions and require opt-in', async () => {
	const { localQueryFormInput, localQueryHref } = await import('./localUiAction');
	const input = { op: 'query', form: true, params: { q: 'old', language: 'html', absent: 'kept' } };
	const next = localQueryFormInput(input, { q: '', language: 'css', secret: 'not declared' });
	assert.deepEqual(next.params, { q: '', language: 'css', absent: 'kept' });
	assert.equal(localQueryHref('page', next.params), '/p/page?q=&language=css&absent=kept');
	assert.deepEqual(input.params, { q: 'old', language: 'html', absent: 'kept' });
	const plain = { op: 'query', params: { q: 'old' } };
	assert.equal(localQueryFormInput(plain, { q: 'new' }), plain);
	const reserved = localQueryFormInput({ op: 'query', form: true, params: { mode: '' } }, { mode: 'edit' });
	assert.equal(localQueryHref('page', reserved.params), null);
});

test('page selection keeps unique scalar items in gesture order and fences groups', () => {
	const update = (state: PageSelection, value: unknown, context = 'group-a') =>
		reducePageSelection(state, { op: 'toggle-member', key: 'pick', value, context });
	let selection = update({}, 'a');
	selection = update(selection, 'b');
	assert.deepEqual(selection.pick, { items: ['a', 'b'], count: 2, context: 'group-a' });
	selection = update(selection, 'a');
	assert.deepEqual(selection.pick, { items: ['b'], count: 1, context: 'group-a' });
	assert.equal(update(selection, {}), selection);
	assert.equal(reducePageSelection(selection, { op: 'toggle-member', key: 'constructor', value: 'a' }), selection);
	assert.equal(reducePageSelection(selection, { op: 'clear-selection', key: 'pick', context: 'group-b' }), selection);
	const other = update(selection, 'c', 'group-b');
	assert.deepEqual(other.pick, { items: ['c'], count: 1, context: 'group-b' });
	assert.deepEqual(reducePageSelection(other, { op: 'clear-selection', key: 'pick' }), {});
	assert.deepEqual(reduceLocalUi({}, {}, { op: 'set', key: 'selection', value: 'legacy' }), { selection: 'legacy' });
	assert.deepEqual(reduceLocalUi({}, {}, { op: 'set', key: 'collections', value: 'legacy' }), { collections: 'legacy' });
});

test('only an opted-in primary modifier gesture yields a page selection operation', () => {
	const click = { type: 'click', button: 0, detail: 1, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false };
	const input = { op: 'toggle-member', scope: 'page', key: 'pick', value: 'first', context: 'group-a' };
	const serialized = JSON.stringify({ ...input, extra: 'ignored' });
	assert.deepEqual(modifierSelectionInput({ ...click, metaKey: true }, serialized), input);
	assert.deepEqual(modifierSelectionInput({ ...click, ctrlKey: true }, serialized), input);
	assert.deepEqual(modifierSelectionInput({ ...click, type: 'contextmenu', detail: 0, ctrlKey: true }, serialized), input);
	for (const event of [click, { ...click, ctrlKey: true, detail: 0 }, { ...click, metaKey: true, button: 1 },
		{ ...click, type: 'contextmenu', ctrlKey: true, button: 2 }, { ...click, ctrlKey: true, altKey: true }]) {
		assert.equal(modifierSelectionInput(event, serialized), null);
	}
	assert.equal(modifierSelectionInput({ ...click, metaKey: true }, JSON.stringify({ ...input, op: 'native' })), null);
});
