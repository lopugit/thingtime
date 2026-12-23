import assert from 'node:assert/strict';
import test from 'node:test';
import { loadsForOwner } from './pageDelegation';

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
