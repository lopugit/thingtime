import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { allowsAuthoredHtmlAttribute } from '../Kinds/htmlRenderPolicy';
import { DisplayOnlyComponent } from '../Thingtime/ThingRenderComponent';
import { loadedRenderComponent, readRenderComponent } from '../Thingtime/renderComponentCache';
import type { PublicPost } from './feedTypes';
import { ThingtimeContext } from '~/Providers/ThingtimeProvider';
import { PostCard } from './PostCard';
import {
	EXAMPLE_POST_DESIGN_SCOPE,
	POST_DESIGN_BOX_SX,
	POST_LEGACY_PART_NAMES,
	POST_LIMIT_SX,
	POST_PART_ATTRIBUTE,
	POST_PART_NAMES,
	POST_REQUIRED_PARTS,
	postDesignParts,
	postDesignPlaces,
	postDesignScope,
	postThingData,
	withoutLegacyPostParts,
	withoutPostPartFallbacks
} from './postDesign';
import { drawPostDesign, PostDesignBox } from './PostDesignHost';
import { drawnDesignParts } from './postDesignTree';
import { BARE_TITLE_ROW_SX } from './PostLinkedThings';
import { POST_DESIGN_PREFERENCE_KEY, readFullWidthPosts, readPostDesigns, writePostDesigns } from './postWidth';

const anchor = (part: string, ...children: unknown[]) => ({ tag: 'div', props: { [POST_PART_ATTRIBUTE]: part }, children });
const root = (...children: unknown[]) => ({ tag: 'section', children });
const draw = (node: unknown) => renderToStaticMarkup(React.createElement(DisplayOnlyComponent, { node, scope: {} }));

test('a design places a part wherever its anchor sits, conditions included', () => {
	const design = root({ ttIf: { arg: 'post.hasMedia' }, then: anchor('media') }, { tag: 'p', children: ['actions'] });
	assert.equal(postDesignPlaces(design, ['media']), true);
	assert.equal(postDesignPlaces(design, POST_REQUIRED_PARTS), false);
	assert.equal(postDesignPlaces(root(anchor('unknown')), POST_PART_NAMES), false);
});

test('a whole part keeps its pieces, so nothing mounts twice', () => {
	assert.deepEqual([...postDesignParts(root(anchor('body'), anchor('text'), anchor('title')))], ['title', 'body']);
});

test('the author row and the menu cannot be placed: their old anchors mount nothing and collapse', () => {
	const design = root(...POST_LEGACY_PART_NAMES.map((name) => ({ ...anchor(name, 'fallback'), props: { ...anchor(name).props, style: { padding: '40px' } } })), anchor('text', 'kept'));
	assert.deepEqual([...postDesignParts(design)], ['text']);
	for (const template of [withoutPostPartFallbacks(design), withoutLegacyPostParts(design)]) {
		const html = draw(template);
		assert.equal(html.match(/<div hidden=""><\/div>/g)?.length, 3);
		assert.doesNotMatch(html, /fallback|40px|"(header|avatar|menu)"/);
	}
	assert.match(draw(withoutLegacyPostParts(design)), /kept/);
});

test('a live card empties known anchors and leaves the rest of the template alone', () => {
	const design = root(anchor('body', 'fallback', anchor('actions')), anchor('unknown', 'kept'), { tag: 'p', children: ['{post.text}'] });
	const live = withoutPostPartFallbacks(design);
	assert.doesNotMatch(JSON.stringify(live), /fallback|actions/);
	assert.match(JSON.stringify(live), /kept.*\{post\.text\}/);
	assert.match(JSON.stringify(design), /fallback/);
	// an anchor lost with a fallback does not count as placed
	assert.equal(postDesignPlaces(live, POST_REQUIRED_PARTS), false);
});

test('part anchors survive the authored HTML policy and the display-only renderer', () => {
	assert.equal(allowsAuthoredHtmlAttribute(POST_PART_ATTRIBUTE, 'div'), true);
	for (const node of [anchor('text', 'x'), { chakra: 'Box', props: { [POST_PART_ATTRIBUTE]: 'text' }, children: ['x'] }])
		assert.match(renderToStaticMarkup(React.createElement(DisplayOnlyComponent, { node, scope: {} })), /data-user-post-part="text"/);
});

test('an actions anchor counts only where the drawn design surely shows it', () => {
	const actions = anchor('actions');
	const inside = (props: Record<string, unknown>, tag = 'div') => root({ tag, props, children: [actions] });
	const chakra = (props: Record<string, unknown>, chakraName = 'Box') => ({ chakra: 'Box', children: [{ chakra: chakraName, props, children: [{ chakra: 'Flex', props: actions.props }] }] });
	const rules = (declarations: Record<string, string>) => [{ selector: '.x', declarations }];
	const shown = [root(actions), inside({ style: { display: 'flex', opacity: 0.9, width: '100%' } }), inside({ hidden: false }), inside({ rules: rules({ color: 'red', transform: 'translateY(-2px)', margin: '0 auto' }) }, 'tt-style'),
		// a tag outside the policy is drawn as a bare span, so its style is gone
		inside({ style: { display: 'none' } }, 'form'), chakra({ display: { base: 'block', md: 'flex' } })];
	for (const design of shown) assert.equal(drawnDesignParts(design).has('actions'), true, JSON.stringify(design));
	const hidden = [
		inside({ hidden: true }), inside({ hidden: '' }), inside({ style: { display: 'none' } }), inside({ style: { display: ' NONE !important' } }), inside({ style: { display: 'var(--x)' } }),
		inside({ style: { visibility: 'hidden' } }), inside({ style: { opacity: 0 } }), inside({ style: { opacity: '0%' } }), inside({ style: { maxHeight: '0px' } }), inside({ style: { clipPath: 'inset(50%)' } }),
		inside({ style: { opacity: 0.01 } }), inside({ style: { height: 1, overflow: 'hidden' } }), inside({ style: { marginTop: '-9999px' } }), inside({ style: { transform: 'translateX(-200vw)' } }), inside({ style: { transform: 'scale(0)' } }), inside({ style: { position: 'relative', left: '-9999px' } }),
		inside({ rules: rules({ display: 'none' }) }, 'tt-style'), inside({}, 'details'), inside({}, 'tt-dialog'), inside({}, 'tt-unknown'),
		root({ tag: 'div', props: { ...actions.props, style: { display: 'none' } } }), root({ ...actions, tag: 'form' }),
		chakra({ display: { base: 'none', md: 'flex' } }), chakra({ sx: { '& > div': { display: 'none' } } }), chakra({ hideBelow: 'md' }), chakra({}, 'Dialog'), chakra({}, 'Nothing')
	];
	for (const design of hidden) assert.equal(drawnDesignParts(design).has('actions'), false, JSON.stringify(design));
});

const platformDesign = { render: { tag: 'article', children: [{ tag: 'h3', children: ['{title}'] }, { tag: 'p', children: ['{text}'] }] } };

test('a design reads the stored post fields as every render Component does', () => {
	// the Component of an agent coordination post (platformReporting.ts)
	const agent = { ...post, title: 'Nightly run · completed', text: 'All jobs finished.' };
	const drawn = drawPostDesign(platformDesign, platformDesign.render, null, postThingData(agent), postDesignScope(agent, '/post/p1'));
	const html = draw(drawn.node);
	assert.match(html, /<h3>Nightly run · completed<\/h3>/);
	assert.match(html, /<p>All jobs finished\.<\/p>/);
});

test('scope order: post data, argument defaults, saved arguments, renderArgs, then post', () => {
	const component = { args: ['title', 'a', 'b', 'post'].map((name) => ({ name, type: 'string', default: 'default' })), savedArgs: { a: 'saved', b: 'saved' }, render: { tag: 'p' } };
	const { scope } = drawPostDesign(component, component.render, { b: 'mine' }, { title: 'data', text: 'data' }, EXAMPLE_POST_DESIGN_SCOPE);
	assert.deepEqual([scope.text, scope.title, scope.a, scope.b, scope.post], ['data', 'default', 'saved', 'mine', EXAMPLE_POST_DESIGN_SCOPE]);
	// what only this viewer has is never a binding: a remote image URL could carry it out
	const data = postThingData({ ...post, viewerReactions: ['👍'], linkKey: 'secret', acl: ['tt:all'] } as unknown as PublicPost);
	assert.deepEqual(Object.keys(data).sort(), ['images', 'text', 'type']);
});

test('a design cannot cover the page', () => {
	const link = (style: Record<string, unknown>) => ({ tag: 'a', props: { href: 'https://example.com', style }, children: ['x'] });
	for (const position of ['fixed', ' Fixed ', 'sticky', 'absolute', 'fixed/**/', 'var(--p)']) {
		const node = root(link({ position, inset: 0, zIndex: 99999 }), { tag: 'tt-style', props: { rules: [{ selector: 'a', declarations: { position, color: 'red' } }] }, children: [] });
		const html = renderToStaticMarkup(React.createElement(PostDesignBox, { design: { node, scope: {}, parts: new Set<never>() } }));
		const drawn = html.slice(html.indexOf('data-tt-post-design'));
		assert.match(drawn, /href="https:\/\/example\.com"/);
		assert.doesNotMatch(drawn, /position:/, position);
		assert.match(html, /contain:layout paint/);
		assert.match(html, /isolation:isolate/);
	}
	assert.match(renderToStaticMarkup(React.createElement(PostDesignBox, { design: { node: link({ position: 'relative' }), scope: {}, parts: new Set<never>() } })), /style="position:relative"/);
	const { position, isolation, contain, maxWidth, overflow } = POST_DESIGN_BOX_SX;
	assert.deepEqual({ position, isolation, contain, maxWidth, overflow }, { position: 'relative', isolation: 'isolate', contain: 'layout paint', maxWidth: POST_LIMIT_SX.maxWidth, overflow: 'auto' });
});

const card = (render: unknown) => {
	const element = React.createElement(PostCard, { post: { ...post, comments: [], renderComponent: { render } } as PublicPost, allowFullWidth: true });
	const router = createMemoryRouter([{ id: 'root', path: '/', element }], { hydrationData: { loaderData: { root: {} } } });
	try {
		return renderToStaticMarkup(React.createElement(ThingtimeContext.Provider, { value: { Everything: { events: undefined } } as any }, React.createElement(RouterProvider, { router })));
	} finally {
		router.dispose();
	}
};

test('the card draws its author row and menu once, outside every design', () => {
	const hidden = { tag: 'div', props: { style: { display: 'none' } }, children: [anchor('menu'), anchor('actions')] };
	for (const render of [root(hidden, 'Mallory'), root(anchor('header'), anchor('avatar'), anchor('menu'), 'Mallory')]) {
		const html = card(render);
		const box = html.indexOf('data-tt-post-design');
		assert.ok(box > 0);
		const above = html.slice(0, box);
		assert.match(above, />Ada<\/p>|>Ada<\/span>/);
		assert.match(above, /aria-label="Post options"/);
		assert.equal(html.match(/aria-label="Post options"/g)?.length, 1);
		assert.equal(html.match(/data-testid="post-audience"/g)?.length, 1);
		// the hidden or missing actions anchor: the row is below the design
		assert.match(html.slice(box), /aria-label="Repost"/);
		assert.equal(html.match(/aria-label="Repost"/g)?.length, 1);
	}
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

test('linked designs share one read per viewer and per refresh, and a failed read is not kept', async () => {
	let calls = 0;
	const load = async () => ({ component: { read: ++calls }, executionHeld: false });
	const [first, second] = await Promise.all([readRenderComponent('ada', 'design', load), readRenderComponent('ada', 'design', load)]);
	assert.equal(first, second);
	assert.equal(calls, 1);
	assert.equal(loadedRenderComponent('ada', 'design'), first);
	// another viewer (or account, origin or database) never sees that read, and drops it
	assert.equal(loadedRenderComponent('bob', 'design'), null);
	await readRenderComponent('bob', 'design', load);
	assert.equal(calls, 2);
	assert.equal(loadedRenderComponent('ada', 'design'), null);
	await assert.rejects(readRenderComponent('bob', 'refused', () => Promise.reject(new Error('404'))));
	assert.equal(loadedRenderComponent('bob', 'refused'), null);
	await readRenderComponent('bob', 'refused', load);
	assert.equal(calls, 3);
	// a focus event reads again once, however many cards hear it
	const focus = performance.now() + 1000;
	const again = await Promise.all([readRenderComponent('bob', 'design', load, focus), readRenderComponent('bob', 'design', load, focus)]);
	assert.equal(again[0], again[1]);
	assert.equal(calls, 4);
	assert.equal(loadedRenderComponent('bob', 'design'), again[0]);
	// a refresh that is refused drops the renderer it had
	await assert.rejects(readRenderComponent('bob', 'design', () => Promise.reject(new Error('403')), focus + 1000));
	assert.equal(loadedRenderComponent('bob', 'design'), null);
});
