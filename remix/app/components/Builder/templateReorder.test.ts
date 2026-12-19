import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { claimHeldRow, heldRow, reorderIds, reorderInputs } from '../Kinds/TemplateReorder';
import { reorderedIds, reorderShift, settledShift, type ReorderSession } from '../Nav/Drawer/ReorderableList';
import { linkOpensNatively } from '../Actions/localUiAction';
import { isReorderSpec, iterateStoredTemplateActions, resolveTemplate, visitStoredTemplateActions } from '../ComponentsLibrary/componentTemplate';
import { resolveBlockProps, templateToBlocks } from './templateBlocks';
import { blockActionTemplate } from '../../api/utils/actions/sharedCompositionCore';
import { rewriteComposition } from '../../api/utils/actions/forkCompositionCore';
import { HtmlThingRenderer } from '../Kinds/HtmlThingRenderer';
import { NativeControlsEnabled } from './NativeComponentControls';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ComponentDataScope } from './ComponentSelect';
import { WebpageBlocksRenderer } from './WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from './webpageRuntime';

// ttReorder: a keyed ttEach list a visitor reorders by holding and dragging a
// row; the drop runs the list's Action once through the ttAction click path.

// A minimal element: enough of the DOM for the press and row helpers.
type Fake = { attrs: Record<string, string>; parentElement: Fake | null; children: Fake[]; selectors: string[] } & Record<string, any>;
const element = (attrs: Record<string, string> = {}, parent: Fake | null = null, selectors: string[] = []): Fake => {
	const node: Fake = {
		attrs, parentElement: parent, children: [], selectors,
		hasAttribute: (name: string) => name in attrs,
		getAttribute: (name: string) => attrs[name] ?? null,
		closest(selector: string) {
			for (let at: Fake | null = node; at; at = at.parentElement) if (at.selectors.includes(selector)) return at;
			return null;
		},
		contains(other: Fake) {
			for (let at: Fake | null = other; at; at = at.parentElement) if (at === node) return true;
			return false;
		}
	};
	parent?.children.push(node);
	return node;
};
const FIELDS = 'input, textarea, select, option, [contenteditable]';
const asElement = (fake: Fake) => fake as unknown as Element;

test('the order follows the held row past the centres of the others', () => {
	const rects = { a: { top: 0, height: 40, center: 20 }, b: { top: 48, height: 40, center: 68 }, c: { top: 96, height: 40, center: 116 } };
	assert.deepEqual(reorderedIds(['a', 'b', 'c'], rects, 'a', 0), ['a', 'b', 'c']);
	assert.deepEqual(reorderedIds(['a', 'b', 'c'], rects, 'a', 60), ['b', 'a', 'c']);
	assert.deepEqual(reorderedIds(['a', 'b', 'c'], rects, 'c', -100), ['c', 'a', 'b']);
	const session = { id: 'a', startIds: ['a', 'b', 'c'], rects, gap: 8 } as unknown as ReorderSession;
	// The others make room by the held row's height plus the gap; a drop sits each row in its slot.
	assert.equal(reorderShift(session, { activeId: 'a', delta: 60, order: ['b', 'a', 'c'] }, 'b'), -48);
	assert.equal(reorderShift(session, { activeId: 'a', delta: 60, order: ['b', 'a', 'c'] }, 'c'), 0);
	assert.deepEqual(['b', 'a', 'c'].map((id) => settledShift(session, ['b', 'a', 'c'], id)), [-48, 48, 0]);
});

test('a drop sends ids, id, from and to, and an unchanged order sends nothing', () => {
	const inputs = { op: 'command', name: 'drawer.reorder', list: 'items', id: 'author value' };
	assert.deepEqual(reorderInputs(inputs, ['a', 'b', 'c'], ['b', 'c', 'a'], 'a'), { op: 'command', name: 'drawer.reorder', list: 'items', ids: ['b', 'c', 'a'], id: 'a', from: 0, to: 2 });
	assert.equal(reorderInputs(inputs, ['a', 'b', 'c'], ['a', 'b', 'c'], 'b'), null);
});

test('only whole keyed lists reorder', () => {
	const list = element();
	element({ 'data-tt-row': 'a' }, list);
	element({ 'data-tt-row': 'b' }, list);
	element({}, list); // a static child or the hidden button is not a row
	assert.deepEqual(reorderIds(asElement(list)), ['a', 'b']);
	const unkeyed = element();
	element({ 'data-tt-row': 'a' }, unkeyed);
	element({ 'data-tt-row': '' }, unkeyed);
	assert.equal(reorderIds(asElement(unkeyed)), null);
	const repeated = element();
	element({ 'data-tt-row': 'a' }, repeated);
	element({ 'data-tt-row': 'a' }, repeated);
	assert.equal(reorderIds(asElement(repeated)), null);
	const partial = element();
	element({ 'data-tt-row': 'a' }, partial);
	element({ 'data-tt-row': 'b' }, partial);
	element({ 'data-tt-list-edge': '' }, partial);
	assert.equal(reorderIds(asElement(partial)), null, 'rows still to draw would make the order partial');
});

test('a handle limits where a drag starts; text fields never start one', () => {
	const list = element();
	const row = element({ 'data-tt-row': 'a' }, list);
	const header = element({}, row, ['[data-drawer-group-handle]']);
	const label = element({}, header);
	const body = element({}, row);
	const field = element({}, row, [FIELDS]);
	assert.equal(heldRow(asElement(list), asElement(body)), row);
	assert.equal(heldRow(asElement(list), asElement(label), '[data-drawer-group-handle]'), row);
	assert.equal(heldRow(asElement(list), asElement(body), '[data-drawer-group-handle]'), null);
	assert.equal(heldRow(asElement(list), asElement(field)), null);
	assert.equal(heldRow(asElement(list), asElement(list)), null);
});

test('a press belongs to the innermost list unless its handle excludes it', () => {
	const sections = element();
	const section = element({ 'data-tt-row': 'favourites' }, sections);
	const header = element({}, section, ['[data-drawer-group-handle]']);
	const items = element({}, section);
	const item = element({ 'data-tt-row': 'home' }, items);
	// pointerdown bubbles: the inner list sees the press first.
	const onItem = { target: item } as unknown as Event;
	assert.equal(claimHeldRow(asElement(items), onItem), item);
	assert.equal(claimHeldRow(asElement(sections), onItem), null);
	const onHeader = { target: header } as unknown as Event;
	assert.equal(claimHeldRow(asElement(items), onHeader), null);
	assert.equal(claimHeldRow(asElement(sections), onHeader, '[data-drawer-group-handle]'), section);
	// An inner handle that excludes the press leaves it to the outer list.
	const outer = element();
	const outerRow = element({ 'data-tt-row': 'x' }, outer);
	const inner = element({}, outerRow);
	const innerRow = element({ 'data-tt-row': 'y' }, inner);
	const text = element({}, innerRow);
	const onText = { target: text } as unknown as Event;
	assert.equal(claimHeldRow(asElement(inner), onText, '.grip'), null);
	assert.equal(claimHeldRow(asElement(outer), onText), outerRow);
});

test('$ui links run on a plain click and follow the href on modified or middle clicks', () => {
	const link = (action: string, href = true) => ({ tagName: 'A', hasAttribute: (name: string) => name === 'href' && href, getAttribute: (name: string) => (name === 'data-tt-action' ? action : null) });
	const click = (changes: Record<string, unknown> = {}) => ({ button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...changes }) as any;
	assert.equal(linkOpensNatively(click(), link('$ui')), false, 'a plain click (or Enter) runs the op');
	for (const modifier of ['metaKey', 'ctrlKey', 'shiftKey', 'altKey']) assert.equal(linkOpensNatively(click({ [modifier]: true }), link('$ui')), true, modifier);
	assert.equal(linkOpensNatively(click({ button: 1 }), link('$ui')), true);
	assert.equal(linkOpensNatively(click({ metaKey: true }), link('save-task')), false, 'saved-Action links always run');
	assert.equal(linkOpensNatively(click({ metaKey: true }), link('$ui', false)), false, 'no href, nothing to open');
	assert.equal(linkOpensNatively(click({ metaKey: true }), { ...link('$ui'), tagName: 'BUTTON' }), false);
});

const items = [{ id: 'a', title: 'Alpha' }, { id: 'b', title: 'Beta' }];
const reorderable = (spec: unknown) => ({ tag: 'ul', ttReorder: spec, children: [{ ttEach: { arg: 'items', node: { tag: 'li', children: ['{item.title}'] } } }] });

test('ttReorder resolves to inert data props, and a malformed one is ignored', () => {
	const spec = { action: '$ui', inputs: { op: 'command', name: 'drawer.reorder', list: '{list}' }, handle: '.grip' };
	assert.equal(isReorderSpec(spec), true);
	for (const bad of ['$ui', { inputs: {} }, { action: '' }, { action: 'x', inputs: [] }, { action: 'x', handle: 1 }, { action: 'x', extra: true }]) assert.equal(isReorderSpec(bad), false, JSON.stringify(bad));
	const resolved = resolveTemplate(reorderable(spec), { items, list: 'items' }) as any;
	assert.equal(resolved.ttReorder, undefined);
	assert.equal(resolved.props['data-tt-reorder'], '$ui');
	assert.equal(resolved.props['data-tt-reorder-inputs'], JSON.stringify({ op: 'command', name: 'drawer.reorder', list: 'items' }));
	assert.equal(resolved.props['data-tt-reorder-handle'], '.grip');
	assert.equal((resolveTemplate(reorderable({ action: '' }), { items }) as any).props, undefined);
});

test('live lists mark rows with their item key and carry the hidden Action button; previews stay inert', () => {
	const node = resolveTemplate(reorderable({ action: 'reorder-tasks', inputs: { project: 'p1' } }), { items }) as any;
	const draw = (live: boolean) => renderToStaticMarkup(React.createElement(NativeControlsEnabled.Provider, { value: live }, React.createElement(HtmlThingRenderer, { node })));
	const live = draw(true);
	assert.match(live, /<ul data-tt-reorder="reorder-tasks" data-tt-reorder-inputs="[^"]*" data-tt-reorder-live="">/);
	assert.match(live, /<li data-tt-row="a">Alpha<\/li><li data-tt-row="b">Beta<\/li><button type="button" hidden="" aria-hidden="true" tabindex="-1" data-tt-action="reorder-tasks"><\/button>/);
	const preview = draw(false);
	assert.doesNotMatch(preview, /data-tt-reorder-live|<button/);
	assert.match(preview, /<li data-tt-row="">Alpha/);
	const unkeyed = resolveTemplate({ tag: 'ul', ttReorder: { action: 'x' }, children: [{ ttEach: { arg: 'items', key: false, node: { tag: 'li', children: ['{item.title}'] } } }] }, { items }) as any;
	assert.doesNotMatch(renderToStaticMarkup(React.createElement(NativeControlsEnabled.Provider, { value: true }, React.createElement(HtmlThingRenderer, { node: unkeyed }))), /data-tt-row/, 'an unkeyed list draws normally');
});

test('expanding into blocks keeps ttReorder and resolves it the same way; a malformed one refuses', () => {
	let next = 0;
	const id = (kind: string) => `${kind}-${++next}`;
	const spec = { action: '$ui', inputs: { op: 'command', name: 'drawer.reorder', list: 'items', group: '{item.key}' }, handle: '.grip' };
	const [list] = templateToBlocks(reorderable(spec), id);
	assert.deepEqual(list.props?.['data-tt-reorder'], spec);
	assert.equal(list.children?.[0].type, 'collection');
	const props = resolveBlockProps(list.props || {}, { item: { key: 'favourites' } });
	assert.equal(props['data-tt-reorder'], '$ui');
	assert.equal(props['data-tt-reorder-inputs'], JSON.stringify({ op: 'command', name: 'drawer.reorder', list: 'items', group: 'favourites' }));
	assert.equal(props['data-tt-reorder-handle'], '.grip');
	assert.throws(() => templateToBlocks(reorderable({ action: 'x', handle: 3 }), id), /ttReorder/);
	assert.equal(resolveBlockProps({ 'data-tt-reorder': 'typed-by-hand' }, {})['data-tt-reorder'], undefined, 'only the stored spec counts');
});

test('expanded blocks draw the same live list: rows name their item, Builder previews stay inert', () => {
	let next = 0;
	const blocks = templateToBlocks(reorderable({ action: 'reorder-tasks' }), (kind) => `${kind}-${++next}`);
	const draw = (interactive: boolean) => {
		const h = React.createElement;
		const page = h(ChakraProvider, null, h(WebpageRuntimeProvider, { pageId: 'page', pageKey: 'key', suiteKey: null, source: 'user',
			children: h(ComponentDataScope.Provider, { value: { items } }, h(WebpageBlocksRenderer, { blocks, componentsByRef: {}, interactive })) }));
		const router = createMemoryRouter([{ id: 'root', path: '/', element: page }], { hydrationData: { loaderData: { root: { user: { id: 'owner' } } } } });
		try { return renderToStaticMarkup(h(RouterProvider, { router })); }
		finally { router.dispose(); }
	};
	const live = draw(true);
	assert.match(live, /<ul data-tt-reorder="reorder-tasks" data-block-id="ul-1" data-tt-reorder-live="">/);
	assert.match(live, /<li data-block-id="li-3" data-tt-row="a">Alpha<\/li><li data-block-id="li-3" data-tt-row="b">Beta<\/li><button[^>]*data-tt-action="reorder-tasks">/);
	const inert = draw(false);
	// Keyed rows stay their own form scope (an empty data-tt-row), as template rows are; no row names an item.
	assert.doesNotMatch(inert, /data-tt-row="[^"]|data-tt-reorder-live|<button/);
});

test('sharing and copying find and rebind a ttReorder Action', () => {
	const found = (template: unknown) => [...iterateStoredTemplateActions(template, {})].filter(Boolean).map((entry) => entry!.action);
	const visited: string[] = [];
	visitStoredTemplateActions(reorderable({ action: 'reorder-tasks' }), {}, (action) => visited.push(action));
	assert.deepEqual(visited, ['reorder-tasks']);
	assert.deepEqual(found(reorderable({ action: 'reorder-tasks' })), ['reorder-tasks']);
	assert.deepEqual(found(blockActionTemplate({ tag: 'ul', props: { 'data-tt-reorder': { action: 'reorder-tasks' } } })), ['reorder-tasks']);
	const map = (_kind: string, ref: string) => (ref === 'reorder-tasks' ? 'copied-reorder' : ref);
	const component = rewriteComposition(['component'], { render: reorderable({ action: 'reorder-tasks' }) }, map);
	assert.equal((resolveTemplate(component.render, { items }) as any).props['data-tt-reorder'], 'copied-reorder');
	const page = rewriteComposition(['webpage'], { blocks: [{ id: 'list', type: 'element', tag: 'ul', props: { 'data-tt-reorder': { action: 'reorder-tasks' } } }] }, map);
	assert.equal(resolveBlockProps(page.blocks[0].props, {})['data-tt-reorder'], 'copied-reorder');
	assert.deepEqual(found(component.render), ['copied-reorder']);
});
