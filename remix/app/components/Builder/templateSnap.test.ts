import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { isSnapSpec, iterateStoredTemplateActions, resolveTemplate, SNAP_RUN_OPS, templateQueryKeys } from '../ComponentsLibrary/componentTemplate';
import { HtmlBlockElement, HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { parseSnap, pulledSize, snapStop, snapVelocity, unpulledSize } from '../Kinds/TemplateSnap';
import { effectInput } from '../Actions/effectTriggers';
import { batchSteps, MAX_BATCH_STEPS } from '../Actions/localUiEffects';
import { templateSchema } from '../../docs/templateSchema';
import { ComponentDataScope } from './ComponentSelect';
import { BuilderEditing, NativeControlsEnabled } from './NativeComponentControls';
import { resolveBlockProps, templateToBlocks } from './templateBlocks';
import { WebpageBlocksRenderer } from './WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from './webpageRuntime';

// ttSnap: an element fixed to one edge that is dragged between named sizes.
// The drag itself is checked in a browser (scripts/test-builder-snap-ui.mjs).

const sizes = [28, 300, 600];
const pick = (size: number, velocity = 0) => snapStop(sizes, size, velocity);

test('a slow release goes to the nearest stop', () => {
	assert.deepEqual([28, 150, 170, 440, 460, 600].map((size) => pick(size)), [0, 0, 1, 1, 2, 2]);
	assert.equal(pick(170, 0.4), 1, '0.4 px per ms is not yet a flick');
});

test('a flick goes one stop its own way from where the element is', () => {
	assert.equal(pick(40, 0.5), 1);
	assert.equal(pick(310, 0.5), 2);
	assert.equal(pick(590, -0.5), 1);
	assert.equal(pick(290, -0.5), 0);
	// From peek (28), dragged past half (300) and then flicked: two stops in one gesture.
	assert.equal(pick(350, 0.5), 2);
});

test('past the ends: a third of the distance, and the end stop on release', () => {
	assert.equal(pulledSize(690, 28, 600), 630);
	assert.equal(pulledSize(-2, 28, 600), 18);
	assert.equal(pulledSize(300, 28, 600), 300);
	for (const size of [-2, 300, 690]) assert.ok(Math.abs(unpulledSize(pulledSize(size, 28, 600), 28, 600) - size) < 1e-9);
	assert.deepEqual([pick(630), pick(630, 2), pick(18), pick(18, -2)], [2, 2, 0, 0]);
});

test('the speed is that of the last 100 ms, and a pause is none', () => {
	const samples = [{ time: 0, at: 0 }, { time: 500, at: 10 }, { time: 550, at: 40 }];
	assert.equal(snapVelocity(samples, 560), 0.5);
	assert.equal(snapVelocity([...samples, { time: 900, at: 40 }], 900), 0);
});

const go = (name: string) => ({ op: 'set', scope: 'page', key: 'sheet', value: name, persist: 'local' });
const stops = [{ name: 'peek', size: '{peek}px', run: go('peek') }, { name: 'half', size: '50%', run: [go('half'), { op: 'blur' }] }, { name: 'full', size: 'calc(100% - var(--top))', run: { op: 'batch', steps: [go('full')] } }];
const spec = { edge: 'bottom', at: '{query.sheet}', handle: '.grab', disabled: { ttIf: { arg: 'query.typing', op: 'eq', value: 'yes', then: true, else: false } }, stops };
const sheet = (ttSnap: unknown) => ({ tag: 'section', props: { className: 'sheet' }, ttSnap, children: [{ tag: 'button', props: { className: 'grab' }, children: ['Size'] }] });
const scope = { peek: 28, query: { sheet: 'half' } };

test('a bad spec, or a run that is more than page steps, is refused', () => {
	assert.equal(isSnapSpec(spec), true);
	const [peek, half] = stops;
	const bad: Record<string, unknown> = {
		'not an object': 'bottom', 'no edge': { ...spec, edge: undefined }, 'unknown edge': { ...spec, edge: 'middle' }, 'no at': { ...spec, at: undefined },
		'one stop': { ...spec, stops: [peek] }, 'two of one name': { ...spec, stops: [peek, { ...half, name: 'peek' }] }, 'no size': { ...spec, stops: [peek, { ...half, size: '' }] },
		'a number for a size': { ...spec, stops: [peek, { ...half, size: 300 }] }, 'handle is not text': { ...spec, handle: 3 }, 'unknown field': { ...spec, duration: 100 },
		'no run': { ...spec, stops: [peek, { name: 'half', size: '50%' }] }
	};
	const runs: unknown[] = ['save-size', { ttAction: 'save-size' }, { action: 'save-size', inputs: {} }, [], { op: 'batch', steps: [] }, { op: 'command', name: 'drawer.reorder' }, { op: 'native' }, { op: '{op}' },
		[go('half'), { op: 'command', name: 'preference.set' }], { op: 'batch', steps: [{ op: 'batch', steps: [go('half')] }] }];
	for (const run of runs) bad[JSON.stringify(run)] = { ...spec, stops: [peek, { ...half, run }] };
	for (const [why, value] of Object.entries(bad)) {
		assert.equal(isSnapSpec(value), false, why);
		assert.equal((resolveTemplate(sheet(value), scope) as any).props['data-tt-snap'], undefined, why);
	}
	assert.equal(parseSnap(JSON.stringify({ ...spec, at: 'half', stops: [peek, { ...half, run: { op: 'command', name: 'preference.set' } }] })), null, 'a hand-written attribute is checked too');
	assert.equal(parseSnap('{'), null);
});

test('the schema names the number of steps that run', () => {
	const run = (templateSchema() as any).$defs;
	const find = (value: any): any => (value && typeof value === 'object' ? value.ttSnap ?? Object.values(value).map(find).find(Boolean) : undefined);
	const { anyOf, description } = find(run).properties.stops.items.properties.run;
	assert.equal(anyOf[1].maxItems, MAX_BATCH_STEPS);
	assert.match(description, new RegExp(`first ${MAX_BATCH_STEPS} `));
	assert.equal(batchSteps(effectInput(Array.from({ length: MAX_BATCH_STEPS + 1 }, () => go('half'))))!.length, MAX_BATCH_STEPS, 'the runner itself stops there');
});

test('every $ui operation but command and native may run at a stop', () => {
	const documented: string[] = (templateSchema() as any).$defs.uiOperation.properties.op.enum;
	assert.deepEqual([...SNAP_RUN_OPS, 'batch', 'command', 'native'].sort(), [...documented].sort());
});

test('it resolves to one inert attribute and reads only the page state it names', () => {
	const node = resolveTemplate(sheet(spec), scope) as any;
	assert.equal(node.ttSnap, undefined);
	const live = parseSnap(node.props['data-tt-snap'])!;
	assert.deepEqual([live.edge, live.at, live.handle, live.disabled], ['bottom', 'half', '.grab', false]);
	assert.deepEqual(live.stops.map((stop) => stop.size), ['28px', '50%', 'calc(100% - var(--top))']);
	assert.deepEqual(live.stops[1].run, [go('half'), { op: 'blur' }]);
	assert.equal(parseSnap((resolveTemplate(sheet(spec), { ...scope, query: { typing: 'yes' } }) as any).props['data-tt-snap'])!.disabled, true);
	assert.equal(parseSnap((resolveTemplate(sheet({ ...spec, disabled: '{query.off}' }), { ...scope, query: { off: 'false' } }) as any).props['data-tt-snap'])!.disabled, false);
	assert.equal(parseSnap((resolveTemplate(sheet(spec), { peek: 28, query: {} }) as any).props['data-tt-snap'])!.at, '');
	const query = { ...spec, stops: stops.map((stop) => ({ ...stop, run: { op: 'query', scope: 'page', merge: true, params: { sheet: stop.name } } })) };
	assert.deepEqual([...templateQueryKeys(sheet(query))!].sort(), ['sheet', 'typing']);
	assert.deepEqual([...iterateStoredTemplateActions(sheet(spec), {})].filter(Boolean), [], 'it holds no Action');
});

// Not composed on purpose: the guide says to put the other two on a child.
test('one element has one wrapper: ttReorder wins over ttSnap, and ttSnap over data-tt-reveal', () => {
	const h = React.createElement;
	/** The name of the component that draws the outer element. */
	const wrapper = (draw: () => any) => {
		let name = '';
		const Probe = () => {
			const drawn = draw();
			const element = drawn.type === React.Fragment ? drawn.props.children : drawn;
			name = typeof element.type === 'string' ? element.type : element.type.name;
			return null;
		};
		renderToStaticMarkup(h(NativeControlsEnabled.Provider, { value: true }, h(Probe)));
		return name;
	};
	const reorder = { action: 'save-order' };
	const rows = [{ ttEach: { arg: 'rows', node: { tag: 'p', children: ['{item.id}'] } } }];
	const cases: [string, Record<string, unknown>, string][] = [
		['ttSnap', { ttSnap: spec }, 'TemplateSnap'],
		['ttSnap and ttReorder', { ttSnap: spec, ttReorder: reorder }, 'TemplateReorder'],
		['ttSnap and data-tt-reveal', { ttSnap: spec, props: { 'data-tt-reveal': 'yes' } }, 'TemplateSnap'],
		['data-tt-reveal', { props: { 'data-tt-reveal': 'yes' } }, 'RevealElement']
	];
	for (const [why, extra, expected] of cases) {
		const node = resolveTemplate({ tag: 'section', ...extra, children: rows }, { ...scope, rows: [{ id: 'a' }] }) as any;
		assert.equal(wrapper(() => (HtmlThingRenderer as any).type({ node })), expected, why);
		// As a block, WebpageBlocksRenderer does the reveal itself, so no wrapper is needed for it.
		if (extra.ttSnap) assert.equal(wrapper(() => HtmlBlockElement({ tag: 'section', attributes: node.props, mode: 'live' })), expected, `${why}, as a block`);
	}
});

test('live pages mount it; previews and the editing canvas do not; expanded blocks do the same', () => {
	const h = React.createElement;
	const node = resolveTemplate(sheet(spec), scope) as any;
	const draw = (live: boolean, editing = false) => renderToStaticMarkup(h(NativeControlsEnabled.Provider, { value: live }, h(BuilderEditing.Provider, { value: editing }, h(HtmlThingRenderer, { node }))));
	for (const html of [draw(true), draw(false), draw(true, true)]) assert.match(html, /^<section class="sheet" data-tt-snap="[^"]*"><button class="grab">Size<\/button><\/section>$/);

	let next = 0;
	const id = (kind: string) => `${kind}-${++next}`;
	const [block] = templateToBlocks(sheet(spec), id);
	assert.deepEqual(block.props?.['data-tt-snap'], spec);
	assert.equal(block.children?.[0].tag, 'button', 'its children stay their own blocks');
	assert.equal(resolveBlockProps(block.props || {}, scope)['data-tt-snap'], node.props['data-tt-snap']);
	assert.equal(resolveBlockProps({ 'data-tt-snap': node.props['data-tt-snap'] }, scope)['data-tt-snap'], undefined, 'only the stored spec counts');
	assert.throws(() => templateToBlocks(sheet({ ...spec, edge: 'middle' }), id), /ttSnap/);
	const page = h(ChakraProvider, null, h(WebpageRuntimeProvider, { pageId: 'page', pageKey: 'key', suiteKey: null, source: 'user',
		children: h(ComponentDataScope.Provider, { value: scope }, h(WebpageBlocksRenderer, { blocks: [block], componentsByRef: {}, interactive: true })) }));
	const router = createMemoryRouter([{ id: 'root', path: '/', element: page }], { hydrationData: { loaderData: { root: { user: { id: 'owner' } } } } });
	try { assert.match(renderToStaticMarkup(h(RouterProvider, { router })), /<section class="sheet" data-tt-snap="[^"]+" data-block-id="section-1">/); }
	finally { router.dispose(); }
});
