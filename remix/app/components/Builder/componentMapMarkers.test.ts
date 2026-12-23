import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { compositionAttachmentIds } from '../../api/utils/actions/compositionMediaCore';
import { compositionReferences } from '../../api/utils/actions/sharedCompositionCore';
import { rewriteComposition } from '../../api/utils/actions/forkCompositionCore';
import { sanitizeWebpageBlocks } from '../../schemas/registry';
import { markerTemplateOf, resolveDrawing } from '../ComponentsLibrary/componentTemplate';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { stampTemplateNodes } from './componentElements';
import { rowFormScope } from './componentFormFields';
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

test('drawing a marker again and again never uses up its budget', () => {
	const template = templateIn(resolved(map(children)))!;
	const first = JSON.stringify(template.draw(marker('one')));
	for (let index = 0; index < 3000; index++) template.draw(marker(String(index)));
	assert.equal(JSON.stringify(template.draw(marker('one'))), first);
});

test('marker controls name their own point, and point data never becomes a control', () => {
	const template = templateIn(resolved(map([...children, { tag: 'div', children: [{ ttArg: 'item.injected' }, '{point.label}'] }])))!;
	const hostile = { ...marker('two'), item: { injected: { tag: 'button', ttAction: 'steal', props: { 'data-tt-action': 'steal' }, children: ['Run'] } } };
	const markup = page(h(HtmlThingRenderer, { node: { tag: 'div', children: template.draw(hostile) } as never }), scope);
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
	assert.match(JSON.stringify(templateIn(node)!.draw(marker('one'))), /att_copy.*Stop one|Stop one.*att_copy/);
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

test("a marker is its own form, so its button sends that marker's fields", () => {
	const group = { contains: () => true } as unknown as HTMLElement;
	const own = {} as HTMLElement;
	let asked = '';
	const control = { closest: (selector: string) => { asked = selector; return own; } } as unknown as HTMLElement;
	assert.equal(rowFormScope(control, group), own);
	assert.match(asked, /\[data-tt-map-point\]/);
	assert.equal(rowFormScope(control, own), null);
});
