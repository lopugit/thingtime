import assert from 'node:assert/strict';
import test from 'node:test';

import { ITEM_STATES, reduceLocalUi, reducePageState } from './localUiAction';
import { MAX_BATCH_STEPS, batchSteps, isLocalEffect, isPageInput } from './localUiEffects';
import { revealRequested, scrollBehavior, scrollBlock, targetId } from '../Kinds/reveal';

test('$ui batch runs its steps in order, never nested, with a bounded count', () => {
	assert.equal(batchSteps({ op: 'set', key: 'a' }), null);
	assert.deepEqual(batchSteps({ op: 'batch' }), []);
	const steps = batchSteps({ op: 'batch', steps: [{ op: 'set', scope: 'page', key: 'limit', value: 'all' }, { op: 'batch', steps: [] }, 'bad', { op: 'scroll', target: 'results' }] });
	assert.deepEqual(steps, [{ op: 'set', scope: 'page', key: 'limit', value: 'all' }, { op: 'scroll', target: 'results' }]);
	assert.equal(batchSteps({ op: 'batch', steps: Array.from({ length: 100 }, () => ({ op: 'toggle', key: 'x' })) })!.length, MAX_BATCH_STEPS);
});

test('scroll and focus are page effects; page state changes run as transitions', () => {
	assert.ok(isLocalEffect({ op: 'scroll', target: 'top' }));
	assert.ok(isLocalEffect({ op: 'scrollTo', target: '#results' }));
	assert.ok(isLocalEffect({ op: 'focus', target: 'search' }));
	assert.ok(!isLocalEffect({ op: 'set', key: 'x' }));
	assert.ok(isPageInput({ op: 'set', scope: 'page', key: 'sort' }));
	assert.ok(isPageInput({ op: 'patch', scope: 'page', values: { a: '1' } }));
	assert.ok(isPageInput({ op: 'query', scope: 'page', params: { view: 'map' }, merge: true }));
	assert.ok(isPageInput({ op: 'toggle-member', scope: 'page', key: 'picked', value: 'a' }));
	assert.ok(isPageInput({ op: 'set-members', scope: 'page', key: 'picked', values: ['a'] }));
	assert.ok(!isPageInput({ op: 'set', key: 'local' }), 'component-local state stays urgent');
	assert.ok(!isPageInput({ op: 'query', params: { view: 'map' } }), 'URL navigation is not page state');
});

test('item: "{itemKey}" keeps one row’s own state, like useState per card', () => {
	let state: Record<string, unknown> = { other: 'kept' };
	state = reduceLocalUi(state, {}, { op: 'toggle', key: 'open', item: 'van-1' });
	state = reduceLocalUi(state, {}, { op: 'set', key: 'tab', value: 'specs', item: 'van-2' });
	state = reduceLocalUi(state, {}, { op: 'increment', key: 'photo', item: 'van-1', max: 3 });
	assert.deepEqual(state, { other: 'kept', [ITEM_STATES]: { 'van-1': { open: true, photo: 1 }, 'van-2': { tab: 'specs' } } });
	state = reduceLocalUi(state, {}, { op: 'reset', item: 'van-1' });
	assert.deepEqual(state[ITEM_STATES], { 'van-1': {}, 'van-2': { tab: 'specs' } });
	for (const item of ['__proto__', 'constructor', '', { id: 1 }]) assert.equal(reduceLocalUi(state, {}, { op: 'toggle', key: 'open', item }), state, `refuses ${JSON.stringify(item)}`);
	assert.equal(reduceLocalUi(state, {}, { op: 'set', key: ITEM_STATES, value: 'x' }), state, 'the store itself cannot be overwritten');
	assert.equal(Object.getPrototypeOf(state[ITEM_STATES]), Object.prototype);
	assert.deepEqual(reducePageState({ a: '1' }, { op: 'set', scope: 'page', key: 'open', value: true, item: 'van-1' }), { a: '1' }, 'item state is per component instance, never page state');
});

test('scroll helpers: ids, behaviours and reveal values', () => {
	assert.equal(targetId('#results'), 'results');
	assert.equal(targetId('results'), 'results');
	assert.equal(targetId('#sec%C3%A7%C3%A3o'), 'secção', 'percent-encoded ids decode');
	assert.equal(targetId('#'), null);
	assert.equal(targetId('a b'), null);
	assert.equal(targetId(5), null);
	assert.equal(scrollBehavior('auto'), 'auto');
	assert.equal(scrollBehavior(undefined), 'smooth');
	assert.equal(scrollBlock('center', 'start'), 'center');
	assert.equal(scrollBlock('sideways', 'start'), 'start');
	for (const value of ['abc', 0, 3, true, '0']) assert.ok(revealRequested(value), String(value));
	for (const value of ['', 'false', false, null, undefined, NaN]) assert.ok(!revealRequested(value), String(value));
});
