import assert from 'node:assert/strict';
import test from 'node:test';

import { buildThingCommentRequestPayload, buildThingCreateRequestPayload } from './thingsRequestPayload.ts';

const richText = {
	kind: 'rich-text',
	blocks: [
		{ type: 'header', data: { text: 'Posts', level: 2 } },
		{ type: 'paragraph', data: { text: 'Are  now<br>Working' }, tunes: { style: { color: '#8f6fff', size: 24, align: 'right' } } }
	]
};

test('legacy post creation transports the complete native Editor.js document', () => {
	const payload = buildThingCreateRequestPayload({
		type: 'text',
		text: 'Posts\n\nAre  now\nWorking',
		richText,
		visibility: 'public',
		shareId: 'post-rich-text-transport'
	});

	assert.deepEqual(payload.richText, richText);
	assert.equal(payload.text, 'Posts\n\nAre  now\nWorking');
});

test('subspace post creation preserves the destination, headline and flair through JSON transport', () => {
	for (const type of ['text', 'image', 'thingtime']) {
		const payload = JSON.parse(JSON.stringify(buildThingCreateRequestPayload({
			type,
			text: 'A subspace post',
			title: 'My headline',
			subspaceId: 'chosen-subspace',
			flairId: 'discussion',
			viewerCanModerate: true
		})));
		assert.equal(payload.subspaceId, 'chosen-subspace');
		assert.equal(payload.title, 'My headline');
		assert.equal(payload.flairId, 'discussion');
		assert.equal('viewerCanModerate' in payload, false);
	}
});

test('ordinary posts do not acquire a subspace destination', () => {
	const payload = JSON.parse(JSON.stringify(buildThingCreateRequestPayload({ type: 'text', text: 'Outside subspaces' })));
	assert.equal('subspaceId' in payload, false);
	assert.equal('flairId' in payload, false);
});

test('unified posts keep subspace fields in the canonical crystal', () => {
	const crystal = { type: 'text', text: 'A subspace post', title: 'Headline', subspaceId: 'chosen-subspace', flairId: 'discussion' };
	const payload = buildThingCreateRequestPayload({ thingtime: ['post'], crystal, subspaceId: 'wrong-subspace', title: 'Wrong', flairId: 'wrong' });
	assert.deepEqual(payload.crystal, crystal);
	for (const key of ['subspaceId', 'title', 'flairId']) assert.equal(key in payload, false);
});

test('rich comments transport the complete native Editor.js document', () => {
	const payload = buildThingCommentRequestPayload({
		id: 'parent-post',
		type: 'text',
		text: 'Posts\n\nAre  now\nWorking',
		richText,
		shareId: 'comment-rich-text-transport'
	});

	assert.deepEqual(payload.richText, richText);
});

test('unified creation keeps rich text inside its crystal without a second top-level copy', () => {
	const payload = buildThingCreateRequestPayload({
		thingtime: ['post'],
		crystal: { type: 'text', text: 'Posts', richText },
		richText: { should: 'not leak outside crystal' }
	});

	assert.deepEqual(payload.crystal, { type: 'text', text: 'Posts', richText });
	assert.equal('richText' in payload, false);
});


test('geo is opt-in and retained by both post transport forms', () => {
  for (const base of [{ type: 'text' }, { thingtime: ['post'], crystal: { type: 'text' } }]) {
    assert.equal('geo' in buildThingCreateRequestPayload(base), false);
    assert.deepEqual(buildThingCreateRequestPayload({ ...base, geo: { lat: 0, lng: 0 } }).geo, { lat: 0, lng: 0 });
  }
});

test('unified typed post and comment creation transport explicit presentation metadata', () => {
  for (const thingtime of [['post'], ['post', 'comment'], ['comment']]) {
    const crystal = { type: 'text', text: 'body', renderComponent: { id: 'saved-component' } };
    const payload = buildThingCreateRequestPayload({ thingtime, crystal, targetId: 'parent' });
    assert.deepEqual(payload.crystal, crystal);
    assert.deepEqual(payload.thingtime, thingtime);
  }
});

test('post creation carries the design choice, sends null to clear and omits what is unset', () => {
	const design = { renderComponent: { id: 'saved-component' }, renderArgs: { accent: 'teal' }, thingFrame: 'bare' };
	const send = (args: Record<string, unknown>) => JSON.parse(JSON.stringify(buildThingCreateRequestPayload({ type: 'text', text: 'A post', ...args })));
	const { renderComponent, renderArgs, thingFrame } = send(design);
	assert.deepEqual({ renderComponent, renderArgs, thingFrame }, design);
	assert.equal(send({ renderArgs: null }).renderArgs, null);
	assert.equal(send({ renderComponent: null }).renderComponent, null);
	for (const key of Object.keys(design)) assert.equal(key in send({}), false);
	// an own undefined renderComponent key would read as a malformed declaration
	assert.equal('renderComponent' in buildThingCreateRequestPayload({ type: 'text' }), false);
});

test('post creation carries the full-width choice', () => {
	const payload = JSON.parse(JSON.stringify(buildThingCreateRequestPayload({ type: 'text', text: 'A wide game', width: 'full' })));
	assert.equal(payload.width, 'full');
	assert.equal('width' in JSON.parse(JSON.stringify(buildThingCreateRequestPayload({ type: 'text', text: 'A post' }))), false);
});

test('a create names the Component that its content was made from', () => {
	const args = { thingtime: ['component'], crystal: { name: 'Part' }, madeFrom: 'source' };
	const send = (value: Record<string, unknown>) => JSON.parse(JSON.stringify(buildThingCreateRequestPayload(value)));
	assert.equal(send(args).madeFrom, 'source');
	assert.equal('madeFrom' in send(args).crystal, false);
	assert.equal('madeFrom' in send({ ...args, madeFrom: undefined }), false);
});

test('a create says that its content waits for a review', () => {
	const send = (needsReview?: boolean) => JSON.parse(JSON.stringify(buildThingCreateRequestPayload({ thingtime: ['webpage'], crystal: { name: 'Page' }, needsReview })));
	assert.equal(send(true).needsReview, true);
	assert.equal('needsReview' in send(), false);
});
