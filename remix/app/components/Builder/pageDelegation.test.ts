import assert from 'node:assert/strict';
import test from 'node:test';
import { agreedNow, loadsForOwner, pressIsSettled } from './pageDelegation';

const action = { id: 'a', name: 'List', refs: ['a', 'list-key'], ready: true, load: true };
const page = (patch = {}, entry = {}) => ({ owner: 'olive', agreed: true, actions: [{ ...action, ...entry }], ...patch });

test('an automatic source asks for the owner’s rows only after every yes', () => {
	assert.equal(loadsForOwner(page(), 'a'), true);
	assert.equal(loadsForOwner(page(), 'list-key'), true, 'by any name the page uses');
	assert.equal(loadsForOwner(page(), 'other'), false);
	assert.equal(loadsForOwner(page({ agreed: false }), 'a'), false);
	assert.equal(loadsForOwner(page({}, { load: false }), 'a'), false);
	assert.equal(loadsForOwner(page({}, { ready: false }), 'a'), false);
	assert.equal(loadsForOwner(null, 'a'), false);
});

test('a choice belongs to one account on one page', () => {
	const chosen = { viewer: 'mia', page: 'p', agreed: true }, fresh = page({ agreed: false });
	assert.equal(agreedNow(fresh, chosen, 'mia', 'p'), true);
	assert.equal(agreedNow(fresh, chosen, 'sam', 'p'), false, 'another account on the same page');
	assert.equal(agreedNow(fresh, chosen, 'mia', 'q'), false);
	assert.equal(agreedNow(page(), { ...chosen, agreed: false }, 'mia', 'p'), false);
});

test('a press keeps its request id while its result is unknown', () => {
	assert.equal(pressIsSettled(409, 'result-unknown'), false);
	assert.equal(pressIsSettled(502), false);
	for (const reason of [undefined, 'already-ran', 'request-id-reused']) assert.equal(pressIsSettled(409, reason), true);
	assert.equal(pressIsSettled(200), true);
});
