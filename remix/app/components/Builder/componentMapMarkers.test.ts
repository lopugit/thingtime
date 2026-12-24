import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { compositionAttachmentIds } from '../../api/utils/actions/compositionMediaCore';
import { compositionReferences, iterateStoredCompositionReferences } from '../../api/utils/actions/sharedCompositionCore';
import { rewriteComposition } from '../../api/utils/actions/forkCompositionCore';
import { sanitizeWebpageBlocks } from '../../schemas/registry';
import { MARKER_MEMO, markerReadsMap, markerTemplateOf, overlapTemplateOf, resolveDrawing, type MarkerMemo } from '../ComponentsLibrary/componentTemplate';
import { everyFeatureLimit } from '../../api/utils/subscriptions/featureLimits';
import { HEAVY, drawn } from '../Kinds/KeepDrawing';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { stampTemplateNodes } from './componentElements';
import { ComponentDataScope } from './ComponentSelect';
import { templateToBlocks } from './templateBlocks';
import { buildComponentsByRef, WebpageBlocksRenderer } from './WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from './webpageRuntime';
import type { WebpageBlock } from './webpageBlocks';

// A tt-mapbox written inside a Component: its children are the marker, drawn
// once per point. Synthetic points only. The map itself needs a browser
// (scripts/component-map-markers.browser.mjs); here ComponentDataScope holds
// what ComponentMapbox gives each marker, and the inert map draws one marker.

const h = React.createElement;
const scope = { owner: 'sam', item: { id: 'outer' }, stops: ['a', 'b'], query: {} };
const marker = (id: string, selected = false) => ({
	point: { id, label: `Stop ${id}`, selected },
	item: { id, crystal: { note: `Note ${id}` } },
	markerGroup: { count: 2 },
	map: { zoom: 12 }
});
const children = [
	{ tag: 'h3', children: ['{point.label} for {owner}'] },
	{ ttIf: { arg: 'point.selected', then: { tag: 'strong', children: ['Chosen'] }, else: { tag: 'em', children: ['Other'] } } },
	{ tag: 'p', children: [{ ttExpr: ['concat', '{item.crystal.note}', ' x', '{markerGroup.count}', ' @', '{map.zoom}'] }] },
	{ ttEach: { arg: 'stops', node: { tag: 'i', children: ['{point.id}{n}'] } } },
	{ tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'query', params: { stop: '{point.id}' } }, children: ['Show'] },
	{ tag: 'button', ttAction: 'visit-stop', ttActionInputs: { stop: '{point.id}' }, children: ['Visit'] }
];
const map = (inner?: unknown) => ({ tag: 'section', children: [{ tag: 'tt-mapbox', props: { title: 'Stops' }, ...(inner === undefined ? {} : { children: inner }) }] });

const page = (child: React.ReactNode, given: Record<string, unknown>) => {
	const tree = h(ChakraProvider, null, h(WebpageRuntimeProvider, { pageId: 'page', pageKey: 'key', suiteKey: null, source: 'user', children: h(ComponentDataScope.Provider, { value: given }, child) }));
	const router = createMemoryRouter([{ id: 'root', path: '/', element: tree }], { hydrationData: { loaderData: { root: { user: { id: 'owner' } } } } });
	try {
		return renderToStaticMarkup(h(RouterProvider, { router })).replace(/<style data-emotion[^>]*>[\s\S]*?<\/style>/g, '').replace(/ data-block-id="[^"]*"/g, '');
	} finally {
		router.dispose();
	}
};
const resolved = (template: unknown) => resolveDrawing(template, scope) as any;
const drawComponent = (template: unknown, given: Record<string, unknown> = scope) => page(h(HtmlThingRenderer, { node: resolved(template) }), given);
const templateIn = (node: any) => markerTemplateOf(node.children[0].children);
const expand = (template: unknown) => {
	let next = 0;
	return templateToBlocks(template, (kind) => `${kind.replace(/[^a-z0-9]+/g, '-')}-${++next}`);
};
// The map block keeps the Builder's selection frame, so compare the markers.
const markerOf = (markup: string) => /Map marker template">(.*?)(?:<\/div>)+<\/section>/.exec(markup)?.[1];
const drawBlocks = (blocks: WebpageBlock[], given: Record<string, unknown>, refs = {}) => page(h(WebpageBlocksRenderer, { blocks, componentsByRef: refs, bare: true }), given);

test('marker children draw per point with point, item, markerGroup, map and the Component scope', () => {
	const node = resolved(map(children));
	const draw = (given: Record<string, unknown>) => page(h(HtmlThingRenderer, { node }), { ...scope, ...given });
	const first = draw(marker('one', true));
	assert.match(first, /<h3>Stop one for sam<\/h3><strong>Chosen<\/strong><p>Note one x2 @12<\/p><i[^>]*>one1<\/i><i[^>]*>one2<\/i>/);
	const second = draw(marker('two'));
	assert.match(second, /<h3>Stop two for sam<\/h3><em>Other<\/em><p>Note two x2 @12<\/p><i[^>]*>two1<\/i><i[^>]*>two2<\/i>/);
	assert.doesNotMatch(second, /one|outer/);
});

test('a map without children keeps the default pins', () => {
	for (const inner of [undefined, null, []]) {
		assert.doesNotMatch(drawComponent(map(inner)), /Map marker template/);
		assert.equal(templateIn(resolved(map(inner))), null);
	}
	assert.match(drawComponent(map(['{point.label}']), { ...scope, ...marker('one') }), /Map marker template[^>]*>.*Stop one/);
});

test('the markers of a map share one finite tier budget, and drawing one again never uses it up', () => {
	const limits = everyFeatureLimit(null);
	const template = templateIn(resolveDrawing(map(children), scope, { limits: { ...limits, renderedValues: 400 } }))!;
	const size = (key: string) => JSON.stringify(template.draw(marker(key), key) ?? null).length;
	const first = size('0');
	for (let index = 0; index < 3000; index++) assert.equal(size('0'), first);
	const sizes = Array.from({ length: 200 }, (_, index) => size(String(index)));
	assert.equal(sizes[1], first);
	assert.ok(sizes.slice(100).every((entry) => entry <= 4), 'later markers find the budget used');
	// Markers that go away give their share back.
	for (let index = 0; index < 200; index++) template.release(String(index));
	assert.equal(size('9'), first);
});

test('the markers of a map share one time allowance, which starts again after a pause', async (t) => {
	// The test holds the clock: each marker takes 10 ms, and a pause takes none.
	let clock = 0;
	t.mock.method(Date, 'now', () => clock);
	const heavy = map([{ tag: 'p', props: { title: { ttRepeat: { count: 2_000, node: '{point.id}' } } } }]);
	const template = templateIn(resolveDrawing(heavy, scope, { holdMs: 40 }))!;
	const waits = (id: string, patient = false) => {
		const held = drawn(() => template.draw(marker(id), id, patient)) === HEAVY;
		clock += 10;
		return held;
	};
	const pass = () => Array.from({ length: 8 }, (_, index) => waits(String(index)));
	const used = [false, false, false, false, false, true, true, true];
	assert.deepEqual(pass(), used, 'once the 40 ms are used, the rest wait');
	assert.equal(waits('more'), true, 'time alone does not start the allowance again');
	assert.equal(waits('last', true), false, 'a patient marker does not wait');
	await null;
	assert.deepEqual(pass(), used, 'after a pause the whole allowance is back');
});

test('a map in a menu trigger, a dialog part or a child template draws per point too', () => {
	const button = { tag: 'button', ttAction: 'visit-stop', ttActionInputs: { stop: '{point.id}', row: '{item.id}' } };
	const inner = { tag: 'tt-mapbox', children: [button] };
	const inputs = (node: unknown) => /data-tt-action-inputs="([^"]*)"/.exec(drawComponent(node, { ...scope, ...marker('one') }))?.[1].replace(/&quot;/g, '"');
	const wanted = '{"stop":"one","row":"one"}';
	assert.equal(inputs({ tag: 'section', children: [{ tag: 'tt-menu', props: { triggerContent: inner } }] }), wanted);
	const card = (body: unknown, use: Record<string, unknown>) => ({ tag: 'section', ttTemplates: { card: body }, children: [{ ttUse: 'card', ...use }] });
	const templates = [
		card({ tag: 'div', children: [{ ttArg: 'props.map' }] }, { props: { map: inner } }),
		card({ tag: 'tt-mapbox', children: [{ ttSlot: 'default' }] }, { children: [button] }),
		card({ tag: 'tt-mapbox', children: [{ ttSlot: 'default', bind: { a: 1 } }] }, { children: [button] })
	];
	for (const template of templates) {
		assert.equal(inputs(template), wanted);
	}
	// The blocks they expand into. An inert map adds no point of its own, so
	// ttLet stands in for it inside the child template.
	const bind = { point: '{props.point}', item: '{props.point}', markerGroup: '{props.point}' };
	const boxes = (body: unknown, use: Record<string, unknown>) => drawBlocks(expand(card({ tag: 'div', children: [{ ttLet: { bind, node: body } }] }, use)), { ...scope, given: { id: 'one' } });
	const props = { point: { ttArg: 'given' }, map: inner };
	for (const drawnBlocks of [
		boxes({ ttArg: 'props.map' }, { props }),
		boxes({ tag: 'tt-mapbox', children: [{ ttSlot: 'default' }] }, { props, children: [button] })
	]) assert.match(drawnBlocks, /&quot;stop&quot;:&quot;one&quot;,&quot;row&quot;:&quot;one&quot;/);
	// A map that an Action sends is data: its children stay as written there.
	const data = resolved({ tag: 'button', ttAction: 'save-layout', ttActionInputs: { layout: { tag: 'tt-mapbox', children: ['{item.id}'] } } });
	assert.deepEqual(JSON.parse(data.props['data-tt-action-inputs']).layout, { tag: 'tt-mapbox', children: ['outer'] });
});

test('marker controls name their own point, and point data never becomes a control', () => {
	const template = templateIn(resolved(map([...children, { tag: 'div', children: [{ ttArg: 'item.injected' }, '{point.label}'] }])))!;
	const hostile = { ...marker('two'), item: { injected: { tag: 'button', ttAction: 'steal', props: { 'data-tt-action': 'steal' }, children: ['Run'] } } };
	const markup = page(h(HtmlThingRenderer, { node: { tag: 'div', children: template.draw(hostile, 'a') } as never }), scope);
	assert.match(markup, /data-tt-action="visit-stop"[^>]*data-tt-action-inputs="{&quot;stop&quot;:&quot;two&quot;}"/);
	assert.match(markup, /data-tt-action="\$ui"[^>]*{&quot;stop&quot;:&quot;two&quot;}/);
	assert.doesNotMatch(markup, /steal/);
});

test('stored markup cannot forge a marker template', () => {
	const forged = { tag: 'tt-marker-template', props: { template: { draw: 'x' } } };
	assert.equal(markerTemplateOf(forged), null);
	assert.doesNotMatch(drawComponent(map(forged)), /tt-marker-template/);
});

test('a copied page keeps its marker template, with the copied file in each marker', () => {
	const url = (id: string) => `/api/v1/attachments/content?id=${id}`;
	const template = map([{ tag: 'img', props: { src: url('att_source'), alt: '{point.label}' } }]);
	assert.deepEqual([...compositionAttachmentIds(['component'], { render: template })], ['att_source']);
	const node = resolved({ ...template, ttMediaRefs: [['att_source', 'att_copy']] });
	assert.match(JSON.stringify(templateIn(node)!.draw(marker('one'), 'a')), /att_copy.*Stop one|Stop one.*att_copy/);
});

test('discovery finds literal references inside markers and takes nothing from point data or arguments of the same name', () => {
	const inner = [
		{ tag: 'button', ttAction: 'visit-stop' },
		{ tag: 'button', ttAction: '{point.action}' },
		{ tag: 'button', ttAction: '{item.action}' },
		{ tag: 'button', ttAction: '{markerGroup.action}' },
		{ tag: 'button', ttAction: '{map.action}' },
		{ ttIf: { arg: 'point.selected', then: { tag: 'button', ttAction: 'hidden-branch' } } }
	];
	const savedArgs = { point: { action: 'private-a' }, item: { action: 'private-b' }, markerGroup: { action: 'private-c' }, map: { action: 'private-d' } };
	const wanted = [{ kind: 'action', ref: 'visit-stop' }, { kind: 'action', ref: 'hidden-branch' }];
	const found = (value: { kind: string; ref: string }[]) => value.map(({ kind, ref }) => ({ kind, ref }));
	assert.deepEqual(found(compositionReferences(['component'], { savedArgs, render: map(inner) })), wanted);
	// The same names outside a marker still read the arguments, as before.
	assert.deepEqual(found(compositionReferences(['component'], { savedArgs, render: { tag: 'div', children: [inner[1]] } })), [{ kind: 'action', ref: 'private-a' }]);
	// The expanded page finds the same Actions, and a saved Component as marker.
	const blocks = expand(map(inner));
	blocks[0].children![0].children!.push({ id: 'saved', type: 'component', component: 'saved-marker' });
	const onPage = found(compositionReferences(['webpage'], { blocks }));
	for (const ref of [...wanted, { kind: 'component', ref: 'saved-marker' }]) assert.ok(onPage.some((entry) => entry.kind === ref.kind && entry.ref === ref.ref), ref.ref);
	assert.ok(!onPage.some(({ ref }) => /private/.test(ref)));
	// Nor on the page's own blocks, below an ancestor's arguments.
	const button = (action: string) => ({ id: 'go', type: 'element', tag: 'button', props: { 'data-tt-action': action } });
	const underMap = (tag: string) => ({ blocks: [{ id: 'outer', type: 'element', tag: 'div', args: savedArgs, children: [{ id: 'map', type: 'element', tag, children: [button('{point.action}'), { ...button('{markerGroup.action}'), id: 'two' }] }] }] });
	assert.deepEqual(found(compositionReferences(['webpage'], underMap('tt-mapbox'))), []);
	assert.deepEqual(found(compositionReferences(['webpage'], underMap('div'))), [{ kind: 'action', ref: 'private-a' }, { kind: 'action', ref: 'private-c' }]);
	assert.throws(() => [...iterateStoredCompositionReferences(['webpage'], underMap('tt-mapbox'))], /Runtime-dependent/);
	// A file named only by an argument that a point shadows is not a grant either.
	const file = { savedArgs: { point: { photo: '/api/v1/attachments/content?id=att_private' } }, render: map([{ tag: 'img', props: { src: '{point.photo}' } }]) };
	assert.deepEqual([...compositionAttachmentIds(['component'], file)], []);
	// A private copy points the marker's button at the copied Action.
	const copy = rewriteComposition(['component'], { render: map([inner[0]]) }, (kind: string, ref: string) => (kind === 'action' && ref === 'visit-stop' ? 'copied-action' : undefined) as never);
	assert.match(JSON.stringify(copy), /copied-action/);
});

test('expanding keeps each marker child as its own block and draws the same marker', () => {
	const blocks = expand(map(children));
	const mapBlock = blocks[0].children![0];
	assert.equal(mapBlock.tag, 'tt-mapbox');
	assert.deepEqual(mapBlock.children!.map((block) => block.tag || block.type), ['h3', 'condition', 'condition', 'p', 'collection', 'button', 'button']);
	const given = { ...scope, ...marker('one', true) };
	const expected = markerOf(drawComponent(map(children), given));
	assert.match(expected || '', /Stop one for sam/);
	assert.equal(markerOf(drawBlocks(blocks, given)), expected);
	const saved = sanitizeWebpageBlocks(blocks) as unknown as { ok: boolean; blocks: WebpageBlock[] };
	assert.equal(saved.ok, true, JSON.stringify(saved));
	assert.equal(markerOf(drawBlocks(saved.blocks, given)), expected);
	// A marker that is only text stays a marker.
	const text = expand(map(['{point.label}']));
	assert.equal(markerOf(drawBlocks(text, given)), 'Stop one');
	assert.equal(markerOf(drawComponent(map(['{point.label}']), given)), 'Stop one');
});

test('a saved Component as a marker under the expanded map reads its own point', () => {
	const refs = buildComponentsByRef({
		refs: { 'saved-marker': 'marker-id' },
		components: [{ id: 'marker-id', crystal: { name: 'Marker', componentKey: 'marker', version: 1, args: [{ name: 'badge', type: 'string', default: '' }], render: { tag: 'b', children: ['{badge}: {point.label}'] } } }]
	} as never);
	const blocks = expand(map());
	blocks[0].children![0].children = [{ id: 'saved', type: 'component', component: 'saved-marker', args: { badge: 'Stop' } }];
	for (const id of ['one', 'two']) assert.match(drawBlocks(blocks, { ...scope, ...marker(id) }, refs), new RegExp(`<b>Stop: Stop ${id}</b>`));
});

test('Builder Edit can select each element of a marker', () => {
	const stamped = stampTemplateNodes(map(children) as never);
	const markup = drawComponent(stamped);
	const template = markup.slice(markup.indexOf('Map marker template'));
	for (const tag of ['h3', 'em', 'p', 'button']) assert.match(template, new RegExp(`<${tag}[^>]*data-tt-node=`), tag);
});

test('a marker follows the zoom unless its template cannot read the map', () => {
	const reads = (...children: unknown[]) => markerReadsMap(children);
	for (const template of ['{map.zoom}', '{map}', { ttArg: 'map.zoom' }, { ttIf: { arg: 'map.markerScale', op: 'gt', value: 1, then: 'big' } }, { ttExpr: ['round', '{map.zoom}'] }, { tag: 'tt-collection', props: { itemsPath: 'map' } }])
		assert.equal(reads(template), true, JSON.stringify(template));
	// Words, the function of that name and other values' members are no reads.
	assert.equal(reads('Open map', '{point.map}', { ttExpr: ['map', '{item.visits}', '$item.minutes'] }), false);
	// What cannot be read here counts as a read.
	assert.equal(reads({ ttSlot: 'default' }), true);
	assert.equal(reads(Array.from({ length: 200_001 }, () => 'x')), true);
	const block = [{ id: 'card', type: 'component', component: 'card' }];
	assert.equal(markerReadsMap(block), true);
	assert.equal(markerReadsMap(block, () => ({ tag: 'p', children: ['{point.id}'] })), false);
	assert.equal(markerReadsMap(block, () => ({ tag: 'p', children: ['{map.zoom}'] })), true);
});

test('a marker is worked out again only when a value it reads changes, and by itself', () => {
	const inner = [{ tag: 'p', children: ['{item.crystal.note} {owner}', { ttExpr: ['concat', '{point.id}', '!'] }] }];
	const node = map(inner);
	const memos: Record<string, MarkerMemo> = { one: { expressions: new WeakMap() }, two: { expressions: new WeakMap() } };
	const given = { one: marker('one'), two: marker('two') };
	const draw = (id: 'one' | 'two', outer: Record<string, unknown>, point: Record<string, unknown> = given[id]) =>
		templateIn(resolveDrawing(node, { ...scope, ...outer }) as any)!.draw({ ...point, [MARKER_MEMO]: memos[id] }, id) as unknown[];
	const one = draw('one', {});
	const two = draw('two', {});
	assert.equal(draw('one', { unread: 1 }), one);
	assert.equal(draw('two', { unread: 1 }), two);
	assert.match(JSON.stringify(draw('one', { owner: 'kim' })), /Note one kim","one!/);
	assert.match(JSON.stringify(draw('one', {}, { ...given.one, item: { crystal: { note: 'New' } } })), /New sam","one!/);
	// A marker with slot content from outside it is always worked out.
	const slotted = { tag: 'section', ttTemplates: { pin: { tag: 'section', children: [{ tag: 'tt-mapbox', children: [{ ttSlot: 'default' }] }] } }, children: [{ ttUse: 'pin', children: ['{owner}'] }] };
	const pin = (owner: string) => markerTemplateOf((resolveDrawing(slotted, { ...scope, owner }) as any).children[0].children[0].children)!.draw({ ...given.one, [MARKER_MEMO]: memos.one }, 'one');
	assert.deepEqual([pin('sam'), pin('kim')], [['sam'], ['kim']]);
});

test('a changed child template draws every marker again', () => {
	const children = [{ ttUse: 'card', props: { id: '{point.id}' } }];
	const memo: MarkerMemo = { expressions: new WeakMap() };
	const draw = (word: string) => JSON.stringify(markerTemplateOf((resolveDrawing({ tag: 'section', ttTemplates: { card: { tag: 'p', children: [`${word} {props.id}`] } }, children: [{ tag: 'tt-mapbox', children }] }, scope) as any).children[0].children)!.draw({ ...marker('one'), [MARKER_MEMO]: memo }, 'one'));
	assert.match(draw('Old'), /Old one/);
	assert.match(draw('New'), /New one/);
});

// What a page writes for the marker that stands for several (markerOverlap).
const rangeLabel = { ttExpr: ['coalesce', { ttExpr: ['ranges', '{markerGroup.rows}', '$item.point.markerLabel'] }, '{markerGroup.count}'] };
const stands = (labels: unknown[]) => {
	const members = labels.map((markerLabel, index) => ({ point: { id: `p${index}`, label: `Place ${index}`, markerLabel }, item: { id: `p${index}` }, markerGroup: null }));
	return { point: members[0].point, item: members[0].item, markerGroup: { count: members.length, members, rows: members.map(({ point, item }) => ({ point, item })), first: members[0], last: members[members.length - 1] } };
};

test('a child with part overlap is the marker for several, apart from the point marker', () => {
	const inner = [...children, { tag: 'b', part: 'overlap', children: [rangeLabel] }];
	const node = resolved(map(inner));
	const slot = overlapTemplateOf(node.children[0].children)!;
	const text = (labels: unknown[]) => (slot.draw({ ...stands(labels), map: {} }, 'slot') as any)[0].children[0];
	assert.equal(text(['11', '12', '13', '14']), '11-14');
	assert.equal(text([8, 11, 12]), '8, 11-12');
	assert.equal(text(['8', '•', undefined]), '8', 'members without a number are left out');
	assert.equal(text(['•', undefined, 'A']), 3, 'none has a number: the count');
	assert.equal(drawComponent(map(inner), { ...scope, ...marker('one') }), drawComponent(map(children), { ...scope, ...marker('one') }), 'the point marker is unchanged');
	const only = resolved(map([inner[inner.length - 1]])).children[0].children;
	assert.equal(markerTemplateOf(only), null, 'the default pins stay');
	assert.ok(overlapTemplateOf(only));
});

test('the marker for several is a child block of its own on a page', () => {
	const slot = { tag: 'b', part: 'overlap', children: [rangeLabel] };
	const template = { tag: 'tt-mapbox', props: { markerOverlap: 'group' }, children: [{ tag: 'i', children: ['{point.label}'] }, slot] };
	const blocks = expand(template);
	assert.deepEqual(blocks[0].children!.map(({ tag, part }) => [tag, part]), [['b', 'overlap'], ['i', undefined]]);
	assert.equal(blocks[0].props!.markerOverlap, 'group');
	const saved = sanitizeWebpageBlocks(JSON.parse(JSON.stringify(blocks)));
	assert.equal(saved.ok, true);
	if (!saved.ok) return;
	assert.equal(saved.blocks[0].children![0].part, 'overlap');
	const live = drawBlocks(saved.blocks as unknown as WebpageBlock[], { ...scope, ...stands(['11', '12']) });
	assert.match(live, /<i>Place 0<\/i>/);
	assert.doesNotMatch(live, /<b>/, 'not inside each marker');
});

test('a map child with any other part still draws in each marker, as before the overlap part', () => {
	const child = (tag: string, part?: string) => ({ id: tag, type: 'element', tag, text: tag, ...(part ? { part } : {}) });
	const drawn = (...inner: unknown[]) => drawBlocks([{ id: 'map', type: 'element', tag: 'tt-mapbox', props: {}, children: inner }] as unknown as WebpageBlock[], { ...scope, ...marker('one') });
	for (const markup of [drawn(child('i'), child('em', 'before')), drawn(child('i'), child('em', 'before'), child('b', 'overlap'))]) assert.match(markup, /<i>i<\/i><em>em<\/em>/);
	assert.match(drawComponent(map([{ tag: 'i', children: ['i'] }, { tag: 'em', part: 'before', children: ['em'] }])), /<i>i<\/i><em>em<\/em>/);
});
