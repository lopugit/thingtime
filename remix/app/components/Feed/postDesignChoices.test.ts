import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesCommittedPostCreate } from '../Attachments/attachmentUiCore';
import { postDesignScope } from './postDesign';
import { designArgSpecs, designCopy, designSource, draftPost, isPostDesign, presentationFields, presentationSummary, withRenderArg } from './postDesignChoices';

const crystal = {
	name: 'Poster',
	version: 3,
	source: { action: 'x' },
	args: [{ name: 'tone', type: 'string', default: 'calm' }, { name: 'size', type: 'number', default: 1 }],
	savedArgs: { tone: 'loud' },
	render: { tag: 'article', children: ['{post.title}'] }
};

test('a Component is a post design by category, part anchor or post binding', () => {
	const plain = { category: 'cards', render: { tag: 'p', children: ['Our post. Read it.'] } };
	assert.equal(isPostDesign(plain), false);
	assert.equal(isPostDesign({ ...plain, category: 'post' }), true);
	assert.equal(isPostDesign({ render: { tag: 'div', children: [{ tag: 'div', props: { 'data-user-post-part': 'text' } }] } }), true);
	assert.equal(isPostDesign({ render: { tag: 'div', props: { 'data-user-post-part': 'header' } } }), true);
	assert.equal(isPostDesign({ render: { tag: 'p', children: ['{post.author.name}'] } }), true);
	assert.equal(isPostDesign({ render: { ttIf: { arg: 'post.title', then: 'x' } } }), true);
});

test('a kept copy stores only name, args and render, and still looks like the saved Component', () => {
	const copy = designCopy(crystal) as Record<string, any>;
	assert.deepEqual(Object.keys(copy).sort(), ['args', 'name', 'render']);
	assert.equal(copy.args[0].default, 'loud');
	assert.deepEqual(Object.keys(designCopy({ render: 'x' })).sort(), ['name', 'render']);
});

test('the source of a design is found by id or by unchanged content', () => {
	const rows = [{ id: 'a', crystal }, { id: 'b', crystal }];
	assert.equal(designSource({ id: 'b' }, rows)?.id, 'b');
	assert.equal(designSource(designCopy(crystal), rows)?.id, 'a');
	assert.equal(designSource(designCopy(crystal), rows, 'b')?.id, 'b');
	assert.equal(designSource(designCopy(crystal), [{ id: 'a', crystal: { ...crystal, render: 'edited' } }]), null);
	assert.equal(designSource(null, rows), null);
});

test('argument values equal to the drawn default are not stored', () => {
	const [tone, size] = designArgSpecs(crystal);
	assert.equal(withRenderArg(null, tone, 'loud'), null);
	assert.deepEqual(withRenderArg(null, tone, 'calm'), { tone: 'calm' });
	assert.deepEqual(withRenderArg({ tone: 'calm', size: 4 }, size, undefined), { tone: 'calm' });
	assert.deepEqual(withRenderArg(null, tone, ''), { tone: '' });
	assert.equal(withRenderArg({ size: 4 }, size, 1), null);
});

test('payload fields: nothing chosen sends nothing, a removed choice sends null', () => {
	assert.deepEqual(presentationFields({}), {});
	assert.deepEqual(presentationFields({ width: 'full', renderArgs: {} }), { width: 'full' });
	// Standard on a post that has no design says nothing about the design
	assert.deepEqual(presentationFields({ renderComponent: null, renderArgs: null, thingFrame: 'bare' }, { width: null }), { thingFrame: 'bare' });
	assert.deepEqual(presentationFields({ width: null }, { width: 'full', renderComponent: { id: 'a' } }), { width: null, renderComponent: null });
});

test('the summary names the design and the options', () => {
	assert.equal(presentationSummary({}), 'Standard');
	assert.equal(presentationSummary({ renderComponent: designCopy(crystal), width: 'full' }), 'Poster · Full width');
	assert.equal(presentationSummary({ renderComponent: { id: 'a' }, thingFrame: 'bare' }, 'Card'), 'Card · Borderless Things');
	assert.equal(presentationSummary({ renderComponent: { id: 'a' } }), 'Linked Component');
});

test('a lost create response still matches when the server completes the kept design', () => {
	const copy = designCopy(crystal);
	const expected = { shareId: 'p', ownerId: 'u', tags: [], visibility: 'public', attachmentIds: [], crystal: { text: 'Hi', width: 'full', renderComponent: copy } };
	const response = (stored: Record<string, unknown>) => ({
		thing: { id: 'p', author: { id: 'u' }, thingtime: ['post'], targetId: null, tags: [], crystal: { text: 'Hi', width: 'full', ...stored } },
		post: { id: 'p', author: { id: 'u' }, isShare: false, tags: [], visibility: 'public', attachments: [] }
	});
	assert.equal(matchesCommittedPostCreate(response({ renderComponent: { ...copy, category: 'general' } }), expected as any), true);
	assert.equal(matchesCommittedPostCreate(response({ renderComponent: { ...copy, render: 'other' } }), expected as any), false);
	assert.equal(matchesCommittedPostCreate(response({}), expected as any), false);
});

test('a post being written previews with its own fields and no counts', () => {
	const scope = postDesignScope(
		draftPost({ id: '', type: 'text', title: 'Hi', text: 'Body', tags: ['a'], author: null, attachments: [], images: ['x.png'], thing: null, createdAt: '2026-01-01T00:00:00.000Z' }),
		''
	);
	assert.deepEqual([scope.title, scope.text, scope.tags, scope.hasMedia, scope.hasThings, scope.isShare, scope.isComment], ['Hi', 'Body', ['a'], true, false, false, false]);
	assert.deepEqual(scope.counts, { reactions: 0, comments: 0, shares: 0, views: 0 });
});
