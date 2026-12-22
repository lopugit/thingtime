import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { allowsAuthoredHtmlAttribute } from '../Kinds/htmlRenderPolicy';
import { DisplayOnlyComponent } from '../Thingtime/ThingRenderComponent';
import type { PublicPost } from './feedTypes';
import { EXAMPLE_POST_DESIGN_SCOPE, POST_LIMIT_SX, POST_PART_ATTRIBUTE, POST_PART_NAMES, POST_REQUIRED_PARTS, postDesignParts, postDesignPlaces, postDesignScope, withoutPostPartFallbacks } from './postDesign';
import { BARE_TITLE_ROW_SX } from './PostLinkedThings';
import { POST_DESIGN_PREFERENCE_KEY, readFullWidthPosts, readPostDesigns, writePostDesigns } from './postWidth';

const anchor = (part: string, ...children: unknown[]) => ({ tag: 'div', props: { [POST_PART_ATTRIBUTE]: part }, children });
const root = (...children: unknown[]) => ({ tag: 'section', children });

test('a design places a part wherever its anchor sits, conditions included', () => {
	const design = root({ ttIf: { arg: 'post.hasMedia' }, then: anchor('media') }, { tag: 'p', children: ['menu'] });
	assert.equal(postDesignPlaces(design, ['media']), true);
	assert.equal(postDesignPlaces(design, POST_REQUIRED_PARTS.menu), false);
	assert.equal(postDesignPlaces(root(anchor('header')), POST_REQUIRED_PARTS.menu), true);
	assert.equal(postDesignPlaces(root(anchor('unknown')), POST_PART_NAMES), false);
});

test('a whole part keeps its pieces, so nothing mounts twice', () => {
	assert.deepEqual([...postDesignParts(root(anchor('menu'), anchor('header'), anchor('body'), anchor('text'), anchor('title')))], ['header', 'title', 'body']);
	assert.deepEqual([...postDesignParts(root(anchor('avatar'), anchor('text')))], ['avatar', 'text']);
});

test('a live card empties known anchors and leaves the rest of the template alone', () => {
	const design = root(anchor('body', 'fallback', anchor('actions')), anchor('unknown', 'kept'), { tag: 'p', children: ['{post.text}'] });
	const live = withoutPostPartFallbacks(design);
	assert.doesNotMatch(JSON.stringify(live), /fallback|actions/);
	assert.match(JSON.stringify(live), /kept.*\{post\.text\}/);
	assert.match(JSON.stringify(design), /fallback/);
	// an anchor lost with a fallback does not count as placed
	assert.equal(postDesignPlaces(live, POST_REQUIRED_PARTS.actions), false);
});

test('part anchors survive the authored HTML policy and the display-only renderer', () => {
	assert.equal(allowsAuthoredHtmlAttribute(POST_PART_ATTRIBUTE, 'div'), true);
	for (const node of [anchor('menu', 'x'), { chakra: 'Box', props: { [POST_PART_ATTRIBUTE]: 'menu' }, children: ['x'] }])
		assert.match(renderToStaticMarkup(React.createElement(DisplayOnlyComponent, { node, scope: {} })), /data-user-post-part="menu"/);
});

const post = {
	id: 'p1', type: 'image', text: 'hello', title: null, thingtime: ['post'], createdAt: new Date().toISOString(), tags: ['a'], images: ['x.png'], attachments: [], thing: null,
	author: { id: 'u1', username: 'ada', displayName: 'Ada', avatarUrl: null }, isShare: false, shareOf: null, reactionCounts: { '👍': 2, '🎉': 1 }, commentCount: 4, shareCount: 1
} as unknown as PublicPost;

test('the template scope mirrors what the native card shows', () => {
	const scope = postDesignScope(post, '/post/p1?key=k');
	assert.deepEqual(scope, {
		id: 'p1', href: '/post/p1?key=k', type: 'image', title: '', text: 'hello', createdAt: post.createdAt, time: 'just now', tags: ['a'],
		isShare: false, isComment: false, hasMedia: true, hasThings: false,
		author: { name: 'Ada', username: 'ada', handle: '@ada', href: '/profile/ada', avatar: '', initial: 'A' },
		counts: { reactions: 3, comments: 4, shares: 1, views: 0 }
	});
	assert.deepEqual(Object.keys(EXAMPLE_POST_DESIGN_SCOPE).sort(), Object.keys(scope).sort());
	const anonymous = postDesignScope({ ...post, author: null }, '/post/p1').author;
	assert.deepEqual([anonymous.href, anonymous.handle, anonymous.initial], ['', '', '?']);
	// a synced author without a source link never borrows a native profile
	assert.equal(postDesignScope({ ...post, author: { ...post.author!, external: true } }, '/post/p1').author.href, '');
});

test('custom designs show by default, and the choice is separate from post width', () => {
	const values = new Map<string, string>();
	const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
	assert.equal(readPostDesigns(storage), true);
	writePostDesigns(false, storage);
	assert.equal(values.get(POST_DESIGN_PREFERENCE_KEY), 'off');
	assert.equal(readPostDesigns(storage), false);
	assert.equal(readFullWidthPosts(storage), true);
});

test('designed and full-width posts stay within the window and scroll inside', () => {
	assert.equal(POST_LIMIT_SX.maxWidth, 'min(100%, 100vw)');
	assert.equal(POST_LIMIT_SX.maxHeight, '100vh');
	assert.deepEqual((POST_LIMIT_SX as Record<string, unknown>)['@supports (height: 100dvh)'], { maxHeight: '100dvh' });
	assert.equal(POST_LIMIT_SX.overflow, 'auto');
});

test('a bare frame hides its title row only while it has no focus and no open menu', () => {
	const hidden = Object.entries(BARE_TITLE_ROW_SX).find(([key]) => key.startsWith('&'));
	assert.match(hidden![0], /:not\(:focus-within\)/);
	// clipped, not removed: the menu stays in the tab order
	assert.deepEqual(hidden![1], { clipPath: 'inset(50%)', pointerEvents: 'none' });
});
