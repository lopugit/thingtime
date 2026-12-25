import assert from 'node:assert/strict';
import { mock, test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveTemplate } from '../ComponentsLibrary/componentTemplate';
import { HtmlBlockElement, HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { allowsAuthoredHtmlAttribute } from '../Kinds/htmlRenderPolicy';
import { keepScroll, keptScrollKey, KEEP_SCROLL_WAIT_MS, stopKeptScroll } from '../Kinds/keepScroll';
import { scrollToTarget } from '../Kinds/reveal';
import { builderGuideSections, builderSectionMarkdown } from '../../docs/builderGuide';
import { templateSchema } from '../../docs/templateSchema';
import { BuilderEditing, NativeControlsEnabled } from './NativeComponentControls';
import { resolveBlockProps, templateToBlocks } from './templateBlocks';

// data-tt-keep-scroll: a list goes back to where it was scrolled to when it is
// drawn again. The real scrolling is checked in a browser
// (scripts/test-builder-keep-scroll-ui.mjs); these are the rules, on a stand-in element.

type Listener = (event?: unknown) => void;
class Listeners {
	listeners = new Map<string, Set<Listener>>();
	addEventListener(type: string, listener: Listener) { this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener)); }
	removeEventListener(type: string, listener: Listener) { this.listeners.get(type)?.delete(listener); }
	fire(type: string) { for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type }); }
	count() { return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0); }
}
/** A scrolling box 400 px tall. It stops at the end of its content, as a browser does. */
class List extends Listeners {
	nodeType = 1;
	scrollTop = 0;
	scrollLeft = 0;
	clientHeight = 400;
	isConnected = true;
	children: List[] = [];
	parentElement: List | null = null;
	jumps: unknown[] = [];
	constructor(public scrollHeight = 400, public scrollWidth = 0) { super(); }
	contains(other: unknown): boolean { return other === this || this.children.some((child) => child.contains(other)); }
	scrollTo(to: { top: number; left: number; behavior: string }) {
		this.jumps.push(to.behavior);
		this.scrollTop = Math.max(0, Math.min(to.top, this.scrollHeight - this.clientHeight));
		this.scrollLeft = Math.max(0, Math.min(to.left, this.scrollWidth));
	}
	/** The person scrolls: the position changes and the browser says so. */
	personScrolls(top: number, left = 0) { this.scrollTop = top; this.scrollLeft = left; this.fire('scroll'); }
	/** Rows arrive. */
	grow(scrollHeight: number) { this.scrollHeight = scrollHeight; for (const observer of observers) if (observer.watched.has(this)) observer.call([{ addedNodes: [] }]); }
}
const observers = new Set<Observer>();
class Observer {
	watched = new Set<unknown>();
	constructor(public call: (records: { addedNodes: unknown[] }[]) => void) { observers.add(this); }
	observe(target: unknown) { this.watched.add(target); }
	disconnect() { this.watched.clear(); observers.delete(this); }
}
const page = new Listeners();
const elementsById = new Map<string, List>();
const dom = {
	window: Object.assign(page, { scrollTo: () => {} }),
	document: { body: {}, documentElement: {}, getElementById: (id: string) => elementsById.get(id) ?? null },
	getComputedStyle: () => ({ overflowY: 'auto' }),
	ResizeObserver: Observer,
	MutationObserver: Observer
};
Object.assign(globalThis, dom);
/** The render checks draw on a server, where there is no window. */
const onServer = <T,>(draw: () => T): T => {
	for (const name of Object.keys(dom)) delete (globalThis as any)[name];
	try { return draw(); } finally { Object.assign(globalThis, dom); }
};
const asElement = (list: List) => list as unknown as Element;
const watching = (list: List) => [...observers].some((observer) => observer.watched.has(list));

let pages = 0;
/** A key no other test has used: the memory lasts as long as the process. */
const freshKey = (name = 'addresses', viewer: string | null = 'viewer-1') => keptScrollKey(viewer, `page-${++pages}`, name);
/** Scroll a list of 200 rows to `top`, then take it away, as a view change does. */
const leaveAt = (key: string, top: number, left = 0) => {
	const list = new List(8000, 600);
	const stop = keepScroll(asElement(list), key);
	list.personScrolls(top, left);
	// React removes it. A late scroll event then reads 0 and must not count.
	list.isConnected = false;
	list.scrollTop = 0;
	list.fire('scroll');
	stop();
	return list;
};

test('a list drawn again goes back to where it was, at once and without animation', () => {
	const key = freshKey();
	const first = leaveAt(key, 4800, 120);
	assert.equal(first.count(), 0, 'nothing listens to a list that has left');
	const again = new List(8000, 600);
	keepScroll(asElement(again), key);
	assert.deepEqual([again.scrollTop, again.scrollLeft], [4800, 120]);
	assert.deepEqual(again.jumps, ['instant']);
	assert.equal(watching(again), false, 'it is there, so nothing waits');
	assert.equal(page.count(), 0);
});

test('a first visit, another name, another page and another viewer all start at the top', () => {
	const key = keptScrollKey('viewer-1', 'page-shared', 'addresses');
	leaveAt(key, 4800);
	const others = [keptScrollKey('viewer-1', 'page-shared', 'addresses-group-2'), keptScrollKey('viewer-1', 'page-other', 'addresses'),
		keptScrollKey('viewer-2', 'page-shared', 'addresses'), keptScrollKey(null, 'page-shared', 'addresses'), keptScrollKey(undefined, 'page-shared', 'addresses')];
	assert.equal(new Set([key, ...others]).size, 5, 'signed out is one viewer of its own');
	for (const other of others) {
		const list = new List(8000);
		keepScroll(asElement(list), other);
		assert.deepEqual([list.scrollTop, list.jumps.length], [0, 0], other);
	}
	// An account change in the same tab: the first viewer's position is still theirs alone.
	const back = new List(8000);
	keepScroll(asElement(back), key);
	assert.equal(back.scrollTop, 4800);
	assert.notEqual(keptScrollKey('a', 'b,c', 'd'), keptScrollKey('a,b', 'c', 'd'), 'ids cannot run into each other');
});

test('rows that arrive later: it goes as far as it can, then on, and stops when it is there', () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		const key = freshKey();
		leaveAt(key, 4800);
		const list = new List(400);
		keepScroll(asElement(list), key);
		assert.equal(list.scrollTop, 0, 'no rows yet');
		assert.equal(watching(list), true);
		// Scroll events while it is on its way are its own, not the person's.
		list.fire('scroll');
		list.grow(3000);
		assert.equal(list.scrollTop, 2600, 'the end of the rows so far');
		list.fire('scroll');
		list.grow(8000);
		assert.equal(list.scrollTop, 4800);
		assert.equal(watching(list), false);
		assert.equal(page.count(), 0);
		list.grow(9000);
		assert.equal(list.jumps.length, 3, 'it moves nothing once it is there');
		// The half-way positions were not remembered.
		const next = new List(8000);
		keepScroll(asElement(next), key);
		assert.equal(next.scrollTop, 4800);
	} finally { mock.timers.reset(); }
});

test('it never fights the person: a wheel, a touch, a press or a key ends it', () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		for (const act of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
			const key = freshKey();
			leaveAt(key, 4800);
			const list = new List(400);
			const stop = keepScroll(asElement(list), key);
			list.grow(1000);
			assert.equal(list.scrollTop, 600, act);
			if (act === 'keydown') page.fire(act); else list.fire(act);
			assert.equal(watching(list), false, act);
			assert.equal(page.count(), 0, act);
			list.personScrolls(150);
			list.grow(8000);
			assert.equal(list.scrollTop, 150, `${act}: later rows leave the person where they are`);
			stop();
			// What the person chose is what is remembered now.
			const next = new List(8000);
			keepScroll(asElement(next), key);
			assert.equal(next.scrollTop, 150, act);
		}
	} finally { mock.timers.reset(); }
});

test('a list that stays too short is left alone after three seconds, and its position is kept for next time', () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		const key = freshKey();
		leaveAt(key, 4800);
		const short = new List(1000);
		keepScroll(asElement(short), key);
		assert.equal(short.scrollTop, 600);
		mock.timers.tick(KEEP_SCROLL_WAIT_MS - 1);
		assert.equal(watching(short), true);
		mock.timers.tick(1);
		assert.equal(watching(short), false);
		assert.equal(page.count(), 0);
		short.grow(8000);
		assert.equal(short.scrollTop, 600, 'too late: nothing moves under the person');
		const next = new List(8000);
		keepScroll(asElement(next), key);
		assert.equal(next.scrollTop, 4800);
	} finally { mock.timers.reset(); }
});

test('an explicit scroll wins: a $ui scroll step in or to the list, or a reveal, ends it', () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		const waiting = () => {
			const key = freshKey();
			leaveAt(key, 4800);
			const list = new List(400);
			const row = new List();
			row.parentElement = list;
			list.children.push(row);
			keepScroll(asElement(list), key);
			assert.equal(watching(list), true);
			return { list, row };
		};
		const top = waiting();
		assert.equal(scrollToTarget('top', { origin: asElement(top.row), behavior: 'auto' }), true);
		assert.equal(watching(top.list), false, 'scroll to top from a control in the list');

		const byId = waiting();
		elementsById.set('row-7', Object.assign(byId.row, { scrollIntoView: () => {} }));
		assert.equal(scrollToTarget('row-7', { behavior: 'auto' }), true);
		assert.equal(watching(byId.list), false, 'scroll to a row of the list');

		const other = waiting();
		assert.equal(scrollToTarget('top', { origin: asElement(new List()), behavior: 'auto' }), true);
		stopKeptScroll(null);
		assert.equal(watching(other.list), true, 'a scroll somewhere else does not end it');
		stopKeptScroll(asElement(other.row));
		assert.equal(watching(other.list), false);
		other.list.grow(8000);
		assert.equal(other.list.scrollTop, 0);
	} finally { mock.timers.reset(); elementsById.clear(); }
});

test('a list that takes a new name while it stays drawn starts at the top, or where that name was', () => {
	const groupA = freshKey('addresses-a');
	const groupB = groupA.replace('addresses-a', 'addresses-b');
	const list = new List(8000);
	let stop = keepScroll(asElement(list), groupA);
	list.personScrolls(4800);
	stop();
	stop = keepScroll(asElement(list), groupB);
	assert.equal(list.scrollTop, 0, 'a name not seen before');
	list.personScrolls(300);
	stop();
	stop = keepScroll(asElement(list), groupA);
	assert.equal(list.scrollTop, 4800);
	list.fire('scroll');
	stop();
	keepScroll(asElement(list), groupB);
	assert.equal(list.scrollTop, 300);
});

test('a ref that React attaches again moves nothing and ends no restore', () => {
	mock.timers.enable({ apis: ['setTimeout'] });
	try {
		const key = freshKey();
		leaveAt(key, 4800);
		const list = new List(400);
		// Strict mode in development: attach, detach, attach.
		keepScroll(asElement(list), key)();
		const stop = keepScroll(asElement(list), key);
		list.grow(8000);
		assert.equal(list.scrollTop, 4800, 'the first restore went on');
		list.personScrolls(5000);
		stop();
		keepScroll(asElement(list), key);
		assert.equal(list.jumps.length, 2, 'attached again while the person scrolls: nothing jumps');
		assert.equal(list.count(), 1, 'one scroll listener, however often it is attached');
	} finally { mock.timers.reset(); }
});

const h = React.createElement;
const scope = { query: { groupId: 'g1' } };
const template = { tag: 'ul', props: { className: 'stops', 'data-tt-keep-scroll': 'addresses-{query.groupId}', style: { overflowY: 'auto', height: 400 } }, children: [{ tag: 'li', children: ['A row'] }] };

test('the name is an inert attribute that takes template values, on a template node and on a block', () => {
	assert.equal(allowsAuthoredHtmlAttribute('data-tt-keep-scroll'), true, 'the Builder inspector offers it');
	const node = resolveTemplate(template, scope) as any;
	assert.equal(node.props['data-tt-keep-scroll'], 'addresses-g1');
	const draw = (live: boolean, editing = false) => onServer(() => renderToStaticMarkup(h(NativeControlsEnabled.Provider, { value: live }, h(BuilderEditing.Provider, { value: editing }, h(HtmlThingRenderer, { node })))));
	// The same markup live, in a preview and while editing: only a live page acts on it.
	for (const html of [draw(true), draw(false), draw(true, true)]) assert.equal(html, '<ul class="stops" data-tt-keep-scroll="addresses-g1" style="overflow-y:auto;height:400px"><li>A row</li></ul>');

	let next = 0;
	const [block] = templateToBlocks(template, (kind) => `${kind}-${++next}`);
	assert.equal(block.props?.['data-tt-keep-scroll'], 'addresses-{query.groupId}', 'a block keeps the name as written');
	const attributes = resolveBlockProps(block.props || {}, scope);
	assert.equal(attributes['data-tt-keep-scroll'], 'addresses-g1');
	for (const mode of ['live', 'static'] as const)
		assert.match(onServer(() => renderToStaticMarkup(h(NativeControlsEnabled.Provider, { value: true }, h(HtmlBlockElement, { tag: 'ul', attributes, mode })))), /^<ul class="stops" data-tt-keep-scroll="addresses-g1"/);
});

test('it goes with ttReorder, ttSnap and data-tt-reveal on one element: their wrapper is drawn inside', () => {
	const inner = (extra: Record<string, unknown>) => {
		let name = '';
		const node = resolveTemplate({ ...template, ...extra, props: { ...template.props, ...(extra.props as object) } }, scope) as any;
		const Probe = () => {
			const kept = (HtmlThingRenderer as any).type({ node }).props.children;
			assert.equal(kept.type.name, 'KeptScroll');
			const drawn = kept.props.children(() => {});
			name = typeof drawn.type === 'string' ? drawn.type : drawn.type.name;
			return null;
		};
		onServer(() => renderToStaticMarkup(h(NativeControlsEnabled.Provider, { value: true }, h(Probe))));
		return name;
	};
	const go = (name: string) => ({ op: 'set', scope: 'page', key: 'sheet', value: name });
	const ttSnap = { edge: 'bottom', at: '{query.sheet}', stops: [{ name: 'half', size: '50%', run: go('half') }, { name: 'full', size: '90%', run: go('full') }] };
	assert.equal(inner({}), 'ul');
	assert.equal(inner({ ttReorder: { action: 'save-order' } }), 'TemplateReorder');
	assert.equal(inner({ ttSnap }), 'TemplateSnap');
	assert.equal(inner({ props: { 'data-tt-reveal': 'yes' } }), 'RevealElement');
});

test('the schema and the guide name it', () => {
	assert.match(JSON.stringify(templateSchema()), /"data-tt-keep-scroll":\{"type":"string"/);
	assert.match(builderSectionMarkdown(builderGuideSections.find((section) => section.id === 'scrolling')!), /data-tt-keep-scroll/);
});
