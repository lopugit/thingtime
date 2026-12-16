import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BuilderEditing } from '../Builder/NativeComponentControls';
import { HtmlBlockElement, HtmlThingRenderer, type HtmlThingNode } from '../Kinds/HtmlThingRenderer';
import { ShellSlotContext, type ShellSlots } from './shellContext';

// data-user-shell-slot: an authored element draws the app shell's content for
// that slot in place of its children, on both render paths (Component
// templates and Builder element blocks). Its own tag and attributes stay.

const LOGO: ShellSlots = { logo: React.createElement('b', null, 'LOGO') };
const slotNode = (name: string): HtmlThingNode => ({ tag: 'span', props: { class: 'mark', 'data-user-shell-slot': name }, children: ['fallback'] });

const template = (node: HtmlThingNode, slots?: ShellSlots, editing = false) => {
	let tree: React.ReactElement = React.createElement(HtmlThingRenderer, { node });
	if (slots) tree = React.createElement(ShellSlotContext.Provider, { value: slots }, tree);
	return renderToStaticMarkup(React.createElement(BuilderEditing.Provider, { value: editing }, tree));
};
const block = (name: string, slots?: ShellSlots, editing = false) => {
	let tree: React.ReactElement = React.createElement(HtmlBlockElement, { tag: 'span', attributes: { class: 'mark', 'data-user-shell-slot': name } }, 'fallback');
	if (slots) tree = React.createElement(ShellSlotContext.Provider, { value: slots }, tree);
	return renderToStaticMarkup(React.createElement(BuilderEditing.Provider, { value: editing }, tree));
};

test('a provided slot replaces the authored children on both render paths', () => {
	const expected = '<span class="mark" data-user-shell-slot="logo"><span data-tt-shell-slot-content="" style="display:contents"><b>LOGO</b></span></span>';
	assert.equal(template(slotNode('logo'), LOGO), expected);
	assert.equal(block('logo', LOGO), expected);
});

test('with no provider the authored children render as the fallback', () => {
	assert.equal(template(slotNode('logo')), '<span class="mark" data-user-shell-slot="logo">fallback</span>');
	assert.equal(block('logo'), '<span class="mark" data-user-shell-slot="logo">fallback</span>');
});

test('an unknown slot name renders the fallback, even one that names an object internal', () => {
	for (const name of ['menu', 'constructor', '__proto__', 'toString']) {
		assert.match(template(slotNode(name), LOGO), /fallback/, name);
		assert.match(block(name, LOGO), /fallback/, name);
	}
});

test('while editing in the Builder the authored children show, so they stay selectable', () => {
	assert.match(template(slotNode('logo'), LOGO, true), />fallback</);
	assert.match(block('logo', LOGO, true), />fallback</);
});

test('slot content that holds the same slot draws its fallback instead of itself', () => {
	// The logo document is drawn by this same renderer; without the guard this
	// would recurse until the stack overflows.
	const selfReferencing: ShellSlots = { logo: React.createElement(HtmlThingRenderer, { node: { tag: 'i', props: { 'data-user-shell-slot': 'logo' }, children: ['inner fallback'] } }) };
	const markup = template(slotNode('logo'), selfReferencing);
	assert.equal(markup, '<span class="mark" data-user-shell-slot="logo"><span data-tt-shell-slot-content="" style="display:contents"><i data-user-shell-slot="logo">inner fallback</i></span></span>');
});
