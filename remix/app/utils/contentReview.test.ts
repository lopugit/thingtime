import assert from 'node:assert/strict';
import test from 'node:test';

import { createApiFailure } from '~/hooks/apiFailure';
import { connectionsWithoutRuns, GONE, namedActions, plainText, readWaiting, reviewRefusal, saidBy, reviewTitle, stillWaiting, waitText } from './contentReview';

test('a refusal names what waits, thrown or answered, and nothing else is one', () => {
	const body = { error: 'Look at it', reason: 'review_needed', review: { path: '/thing/page', documents: ['page', 7, 'part'] } };
	assert.deepEqual(reviewRefusal(createApiFailure({ status: 409, payload: body })), ['page', 'part']);
	assert.deepEqual(reviewRefusal({ status: 'error', ...body }), ['page', 'part']);
	assert.deepEqual(reviewRefusal({ reason: 'review_needed' }), []);
	for (const other of [null, 'x', { reason: 'activation-page-changed' }, createApiFailure({ status: 409, payload: { ...body, reason: 'other' } })]) assert.equal(reviewRefusal(other), null);
	assert.equal(createApiFailure({ status: 409, payload: { ...body, reason: 'activation-page-changed' } }).review, undefined);
});

test('after a new read only what it did not find approved, and what it does not hold, may wait', () => {
	assert.deepEqual(stillWaiting(['page', 'action'], { page: 'statement', part: null }), ['part', 'action']);
	assert.deepEqual(stillWaiting(['page'], { page: 'statement' }), []);
	assert.deepEqual(stillWaiting(['page'], {}), ['page']);
});

test('the review names the Actions that load by themselves and those that a control starts', () => {
	const content = {
		blocks: [{ props: { source: { action: 'list-rows', inputs: { action: 'x' } } }, children: [{ ttAction: 'save-row' }, { ttAction: '$ui' }, { ttAction: '$refresh' }, { ttAction: '$install' }, { ttAction: '$other' }] }],
		activationAction: { action: 'open-day' }
	};
	assert.deepEqual(namedActions(content), { loads: ['list-rows', 'open-day'], runs: ['x', 'save-row', '$other'] });
	assert.deepEqual(namedActions(null), { loads: [], runs: [] });
});

test('the second way out names only an own connection that may not run Actions', () => {
	const read = (own: boolean, savedBy: any) => ({ id: 'a', kind: 'webpage', name: 'A', own, approved: false, hash: 'h', content: null, savedBy });
	const connection = { by: 'connection', name: 'Notes app', runsActions: false };
	assert.deepEqual(connectionsWithoutRuns([read(true, connection), read(true, connection)] as any), ['Notes app']);
	assert.deepEqual(connectionsWithoutRuns([read(false, connection), read(true, { ...connection, runsActions: true }), read(true, { by: 'connection' }), read(true, { by: 'person', name: 'kim' })] as any), []);
	assert.equal(reviewTitle([{ name: 'Home', kind: 'webpage' }]), '“Home” changed');
	assert.equal(reviewTitle([{ name: 'A\u202eB', kind: 'webpage' }]), '“A\\u202eB” changed');
	assert.equal(saidBy({ by: 'person', name: 'k\u200bim' }), '@k\\u200bim saved last.');
	assert.equal(plainText('Zoë 日本\n\t👩‍💻'), 'Zoë 日本\n\t👩‍💻');
	assert.equal(reviewTitle([{ name: '', kind: 'action' }]), '“Untitled action” changed');
});

test('what the notice shows: what waits, that nothing does, or that no review can show it', async () => {
	const document = (id: string, approved: boolean): any => ({ id, approved });
	const read = (documents: any[], things: Record<string, string[]> = {}) => readWaiting({
		review: async (ids) => ({ documents, missing: documents.length < ids.length }),
		get: async ({ id }) => { if (!things[id]) throw new Error('Thing not found'); return { thing: { id, thingtime: things[id] } }; }
	}, ['page', 'part']);
	assert.deepEqual(await read([document('page', true), document('part', false)]), [document('part', false)]);
	assert.equal(await read([document('page', true), document('part', true)]), 'approved');
	assert.deepEqual(await read([document('page', false)], { part: ['data'] }), [document('page', false)], 'what can be approved comes first');
	assert.equal(await read([document('page', true)], { part: ['data'] }), 'no-review');
	// Gone, or the page of another person.
	for (const things of [{}, { part: ['webpage'] }, { page: ['data'] }] as Record<string, string[]>[]) await assert.rejects(read([document('page', true)], things), { message: GONE });
});

test('the notice and the review name what waits', () => {
	assert.equal(waitText().notice, 'This page’s Actions wait until you approve the changes.');
	assert.equal(waitText('component').notice, 'This Component’s Actions wait until you approve the changes.');
	assert.equal(waitText('action').review, 'This Action runs as you, so it waits until you approve this content. Approve only what you know.');
});
