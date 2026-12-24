import assert from 'node:assert/strict';
import test from 'node:test';
import { copiedPartIds, isPartIds, lendsAudience, recordsPart } from './sharedParts';

test('a document without a record lends to every part', () => {
	assert.equal(lendsAudience({}, { shareId: 'a' }), true);
	assert.equal(recordsPart({}, 'a'), true);
});

test('a record lends to its parts and to what its tokens created', () => {
	const naming = { sharedPartIds: ['a'], sharedPartTokens: ['token'] };
	assert.equal(lendsAudience(naming, { shareId: 'a' }), true);
	assert.equal(lendsAudience(naming, { shareId: 'b' }), false);
	assert.equal(lendsAudience(naming, { shareId: 'b', limitedCreator: 'token' }), true);
	assert.equal(lendsAudience(naming, { shareId: 'b', limitedCreator: 'other' }), false);
	assert.equal(lendsAudience({ sharedPartIds: [] }, { shareId: 'b' }), false);
});

test('a copy records the new ids', () => {
	assert.deepEqual(copiedPartIds(['a', 'b', 'a'], new Map([['a', 'c']])), ['c', 'b']);
	for (const wrong of [null, 'a', [''], [1], ['x'.repeat(201)]]) assert.equal(isPartIds(wrong), false);
	assert.equal(isPartIds([]), true);
});
