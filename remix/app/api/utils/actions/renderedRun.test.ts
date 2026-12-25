import assert from 'node:assert/strict';
import test from 'node:test';
import { runWithMongoEndpoint } from '../mongodb/endpoint';
import { drawnAsApproved, renderedRunRefusal, signDrawn } from './renderedRun';

const HASH = 'a'.repeat(64);

test('a statement holds for its person, document, content, root and database only', () => {
	const statement = signDrawn('ana', 'card', HASH, 'page')!;
	assert.equal(drawnAsApproved(statement, 'ana', 'card', 'page'), true);
	for (const [why, value, viewer, id, root] of [
		['person', statement, 'ben', 'card', 'page'], ['document', statement, 'ana', 'other', 'page'], ['root', statement, 'ana', 'card', 'home'],
		['content', `${'b'.repeat(64)}${statement.slice(64)}`, 'ana', 'card', 'page'], ['length', statement.slice(0, -1), 'ana', 'card', 'page'],
		['none', null, 'ana', 'card', 'page'], ['a list', [statement], 'ana', 'card', 'page']
	] as const) assert.equal(drawnAsApproved(value, viewer, id, root), false, why);
	assert.equal(runWithMongoEndpoint({ url: 'mongodb://other.test:27017/other', savedId: null }, () => drawnAsApproved(statement, 'ana', 'card', 'page')), false, 'database');
});

test('a document that was read by itself counts in each root', () => {
	const statement = signDrawn('ana', 'card', HASH, 'card');
	assert.equal(drawnAsApproved(statement, 'ana', 'card', 'page'), true);
	assert.equal(drawnAsApproved(statement, 'ana', 'other', 'page'), false);
});

test('what a run says about its content', async () => {
	const viewer = { id: 'ana' }, page = 'page', card = signDrawn('ana', 'card', HASH, page), root = signDrawn('ana', page, HASH, page);
	const refusal = async (body: Record<string, unknown>) => {
		const found = await renderedRunRefusal(viewer, body);
		return found && [found.status, 'review' in found ? found.review.documents : null];
	};
	assert.equal(await refusal({}), null);
	assert.equal(await refusal({ page }), null, 'a run that does not come from content');
	assert.equal(await refusal({ source: 'component' }), null, 'an older client without a page');
	assert.deepEqual(await refusal({ source: 'component', executionVersion: '1.55.0' }), [400, null]);
	assert.deepEqual(await refusal({ source: 'component', page, executionVersion: '1.60.0' }), [400, null]);
	for (const drawn of [null, 'page', [], {}, { root: page }, { root: page, documents: [] }, { root: '', documents: {} }, { root: 'x'.repeat(129), documents: {} }])
		assert.deepEqual(await refusal({ source: 'component', page, drawn }), [400, null], JSON.stringify(drawn));
	assert.equal(await refusal({ source: 'component', page, drawn: { root: page, documents: { page: root, card } } }), null);
	assert.deepEqual(await refusal({ source: 'component', page, drawn: { root: page, documents: { page: root, card: null } } }), [409, ['card']]);
	assert.deepEqual(await refusal({ appData: true, page, drawn: { root: page, documents: { page: null } } }), [409, ['page']]);
});
