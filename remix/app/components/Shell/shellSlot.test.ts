import assert from 'node:assert/strict';
import { test } from 'node:test';

import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BuilderEditing } from '../Builder/NativeComponentControls';
import { HtmlBlockElement, HtmlThingRenderer, type HtmlThingNode } from '../Kinds/HtmlThingRenderer';
import { Icon } from '../Icon/Icon';
import { shellIconSlot } from './ShellIconSlot';
import { SETTINGS_PAGE_SLOT_NAMES } from '../Settings/settingsPageItems';
import { COMPONENTS_PAGE_SLOT_NAMES, FEED_PAGE_SLOT_NAMES, FIELDS_SLOT_NAMES, LEGACY_ROW_SLOT_NAMES, LOPU_PAGE_SLOT_NAMES, MESSAGES_PAGE_SLOT_NAMES, NESTED_SLOT_NAMES, NOTIFICATIONS_PAGE_SLOT_NAMES, PASSWORDS_PAGE_SLOT_NAMES, PROFILE_PAGE_SLOT_NAMES, SCHEMAS_PAGE_SLOT_NAMES, SEARCH_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES, ShellSlotContext, THING_PAGE_SLOT_NAMES, THINGS_PAGE_SLOT_NAMES, type ShellSlots } from './shellContext';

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

test('the slot list is closed: the logo, icons, and the drawer body\'s, Thing page\'s, profile\'s, Things page\'s, feed\'s, Messages\', the notification history\'s, the search page\'s, the schemas page\'s, the Components page\'s, the Lopu page\'s, the password manager\'s, the field rows\' and settings\' native pieces', () => {
	assert.deepEqual([...SHELL_SLOT_NAMES], ['logo', 'icon', 'drawer-status', 'drawer-custom-top', 'drawer-custom-level', 'drawer-editor', 'account-avatar', ...THING_PAGE_SLOT_NAMES, ...PROFILE_PAGE_SLOT_NAMES, ...THINGS_PAGE_SLOT_NAMES, ...FEED_PAGE_SLOT_NAMES, ...MESSAGES_PAGE_SLOT_NAMES, ...NOTIFICATIONS_PAGE_SLOT_NAMES, ...LEGACY_ROW_SLOT_NAMES, ...SEARCH_PAGE_SLOT_NAMES, ...SCHEMAS_PAGE_SLOT_NAMES, ...COMPONENTS_PAGE_SLOT_NAMES, ...LOPU_PAGE_SLOT_NAMES, ...PASSWORDS_PAGE_SLOT_NAMES, ...FIELDS_SLOT_NAMES, ...NESTED_SLOT_NAMES, ...SETTINGS_PAGE_SLOT_NAMES]);
	// Whole-row slots stay only for Builder pages saved before their row templates.
	assert.deepEqual([...LEGACY_ROW_SLOT_NAMES], ['notifications-row', 'messages-list', 'schemas-card', 'components-card']);
	assert.ok(FEED_PAGE_SLOT_NAMES.every((name) => name.startsWith('feed-')));
	assert.ok(MESSAGES_PAGE_SLOT_NAMES.every((name) => name.startsWith('messages-')));
	assert.ok(NOTIFICATIONS_PAGE_SLOT_NAMES.every((name) => name.startsWith('notifications-')));
	assert.ok(SEARCH_PAGE_SLOT_NAMES.every((name) => name.startsWith('search-')));
	assert.ok(SCHEMAS_PAGE_SLOT_NAMES.every((name) => name.startsWith('schemas-')));
	assert.ok(COMPONENTS_PAGE_SLOT_NAMES.every((name) => name.startsWith('components-')));
	assert.ok(LOPU_PAGE_SLOT_NAMES.every((name) => name.startsWith('lopu-')));
	assert.ok(PASSWORDS_PAGE_SLOT_NAMES.every((name) => name.startsWith('passwords-')));
	assert.ok(FIELDS_SLOT_NAMES.every((name) => name.startsWith('fields-')));
	assert.ok(NESTED_SLOT_NAMES.every((name) => name.startsWith('nested-')));
	assert.ok(SETTINGS_PAGE_SLOT_NAMES.every((name) => name.startsWith('settings-')));
	assert.ok(PROFILE_PAGE_SLOT_NAMES.every((name) => name.startsWith('profile-')));
	assert.ok(THINGS_PAGE_SLOT_NAMES.every((name) => name.startsWith('things-')));
	assert.ok(THING_PAGE_SLOT_NAMES.every((name) => name.startsWith('thing-')));
	// A drawer slot with no content (the native drawer draws nothing there) keeps its fallback.
	const slots: ShellSlots = { logo: LOGO.logo, 'drawer-editor': undefined, 'drawer-status': null };
	assert.match(template(slotNode('drawer-editor'), slots), />fallback</);
	assert.match(template(slotNode('drawer-status'), slots), />fallback</);
	assert.match(template(slotNode('account-avatar'), { 'account-avatar': React.createElement('i', null, 'PIC') }), /<i>PIC<\/i>/);
});

test('a slot can draw from its element\'s own rendered attributes, on both render paths', () => {
	const slots: ShellSlots = { icon: (element) => React.createElement('i', null, String(element.className)) };
	assert.match(template(slotNode('icon'), slots), /<i>mark<\/i>/);
	assert.match(block('icon', slots), /<i>mark<\/i>/);
	// Editing in the Builder keeps the authored fallback.
	assert.match(template(slotNode('icon'), slots, true), />fallback</);
});

test('the icon slot draws the app\'s Icon for data-user-icon at data-user-icon-size, and keeps the fallback for an unknown or missing name', () => {
	// The Icon itself picks emoji or the Lucide twin by the theme's icon style.
	const gear = shellIconSlot({ 'data-user-icon': 'gear', 'data-user-icon-size': '11' }) as React.ReactElement;
	assert.equal(gear.type, Icon);
	assert.deepEqual(gear.props, { name: 'gear', size: '11px' });
	assert.deepEqual((shellIconSlot({ 'data-user-icon': '🏠', 'data-user-icon-size': '13' }) as React.ReactElement).props, { name: '🏠', size: '13px' });
	assert.deepEqual((shellIconSlot({ 'data-user-icon': 'unicorn' }) as React.ReactElement).props, { name: 'unicorn', size: undefined });
	for (const name of [undefined, '', 'not-an-icon-name', 7]) assert.equal(shellIconSlot({ 'data-user-icon': name, 'data-user-icon-size': '13' }), undefined, String(name));
});
