import assert from 'node:assert/strict';
import test from 'node:test';

import { settingsDocumentBlocks } from '../Settings/settingsDocument.ts';
import { NAV_LOGO_SQUARES, NAV_LOGO_THEME_FILL, navLogoBlocks, navLogoSquareFill, setNavLogoSquareFill } from './navLogoBlocks.ts';
import { buildNavPageMenu, navPagePlace, navThingEditSection } from './navPageMenu.ts';
import { NAV_VARIANTS, NAV_VARIANT_LABELS, type NavPreference } from './navVariant.ts';
import { builderThingMenuSections } from '../Thingtime/ContextMenu/builderThingMenu.ts';
import { buildThingEntityMenu } from '../Thingtime/ContextMenu/thingEntityMenu.ts';
import { UNKNOWN_ICON, iconEmoji } from '../Icon/Icon.tsx';
import { drawerBuiltinNodes } from './Drawer/drawerMenu.tsx';

const ids = (model: ReturnType<typeof buildNavPageMenu>) => model.sections.flatMap((section) => section.actions.map((action) => action.id));
const action = (model: ReturnType<typeof buildNavPageMenu>, id: string) => model.sections.flatMap((section) => section.actions).find((candidate) => candidate.id === id);
const NATIVE: NavPreference = { mode: 'native', variant: 'classic', builderVariant: 'orbit' };
const BUILDER: NavPreference = { mode: 'builder', variant: 'halo', builderVariant: 'halo' };

test('the logo document is four separately editable squares that survive the settings sanitizer', () => {
	const saved = settingsDocumentBlocks(navLogoBlocks);
	assert.equal(saved.length, 1);
	assert.equal(saved[0].tag, 'svg');
	assert.equal(saved[0].props?.viewBox, '0 0 3 3');
	assert.deepEqual(saved[0].children?.map((child) => [child.id, child.tag, child.props?.fill]), NAV_LOGO_SQUARES.map((square) => [square.id, 'rect', NAV_LOGO_THEME_FILL]));
	assert.deepEqual(saved[0].children?.map((child) => [child.props?.x, child.props?.y, child.props?.width, child.props?.height]), NAV_LOGO_SQUARES.map((square) => [String(square.x), String(square.y), '1', '1']));
});

test('recolouring one square keeps every other block and style as authored', () => {
	const styled = navLogoBlocks.map((root) => ({ ...root, children: root.children?.map((child) => (child.id === 'nav-logo-left' ? { ...child, css: { fill: 'red', stroke: 'blue' } } : child)) }));
	assert.equal(navLogoSquareFill(styled, 'nav-logo-left'), 'red', 'an authored CSS fill wins, as in the browser');
	const next = setNavLogoSquareFill(styled, 'nav-logo-left', '#00ff00');
	assert.equal(navLogoSquareFill(next, 'nav-logo-left'), '#00ff00');
	assert.deepEqual(next[0].children?.find((child) => child.id === 'nav-logo-left')?.css, { stroke: 'blue' });
	assert.equal(navLogoSquareFill(next, 'nav-logo-top'), NAV_LOGO_THEME_FILL);
	assert.equal(next[0].css, styled[0].css);
	assert.equal(navLogoSquareFill(next, 'missing'), null);
	assert.doesNotThrow(() => settingsDocumentBlocks(next));
});

test('the Builder page offers its live page; a bare Builder offers demos', () => {
	const editing = buildNavPageMenu({ pathname: '/builder', search: '?page=abc 1', signedIn: true });
	assert.equal(action(editing, 'open-live')?.href, '/p/abc%201');
	assert.equal(navPagePlace('/builder'), 'Builder');
	const home = buildNavPageMenu({ pathname: '/builder', search: '', signedIn: true });
	assert.equal(action(home, 'open-live'), undefined);
	assert.ok(ids(home).includes('builder-demos'));
});

test('Thing routes toggle between view and edit', () => {
	// /things/<path> is this browser's own Thingtime tree: always editable, signed in or not
	assert.equal(action(buildNavPageMenu({ pathname: '/things/a/b', signedIn: true }), 'edit-thing')?.href, '/edit/a/b');
	assert.equal(action(buildNavPageMenu({ pathname: '/things/a/b', signedIn: false }), 'edit-thing')?.href, '/edit/a/b');
	assert.equal(action(buildNavPageMenu({ pathname: '/edit/a/b', signedIn: true }), 'view-thing')?.href, '/things/a/b');
	assert.equal(action(buildNavPageMenu({ pathname: '/things', signedIn: true }), 'edit-thing'), undefined);
});

const page = { id: 'page 1', thingtime: ['webpage'], author: { id: 'owner' } };
const post = { id: 'post-1', thingtime: ['post'], author: { id: 'owner' } };

test("a saved Thing's Edit is its own context menu's edit, offered exactly when that menu offers it", () => {
	// in-place editor (a post): same command, reaching the menu's handler
	const inPlace = navThingEditSection(buildThingEntityMenu({ edit: true }));
	assert.deepEqual(inPlace?.actions.map((entry) => [entry.id, entry.command, entry.label, entry.href]), [['edit-thing', 'edit', 'Edit', undefined]]);
	// Builder Things: the menu's Builder link, owner only (thingBuilderHref)
	const owner = navThingEditSection({ sections: builderThingMenuSections(page, 'owner') });
	assert.equal(owner?.actions[0].id, 'edit-thing');
	assert.equal(owner?.actions[0].href, '/builder?page=page%201');
	assert.equal(navThingEditSection({ sections: builderThingMenuSections(page, 'someone-else') }), null);
	assert.equal(navThingEditSection({ sections: builderThingMenuSections(page, null) }), null, 'signed out');
	// no edit in the menu, a disabled one, a non-Builder Thing or no menu at all: no Edit
	assert.equal(navThingEditSection(buildThingEntityMenu({ edit: false, rename: true, 'copy-link': true })), null);
	assert.equal(navThingEditSection(buildThingEntityMenu({ edit: { disabled: true } })), null);
	assert.equal(navThingEditSection({ sections: builderThingMenuSections(post, 'owner') }), null);
	assert.equal(navThingEditSection(null), null);
});

test("a saved Thing's registered Edit leads its page menu and only when the viewer may edit", () => {
	const menu = (viewerId: string | null) =>
		buildNavPageMenu({ pathname: '/p/page 1', signedIn: !!viewerId, registered: [navThingEditSection({ sections: builderThingMenuSections(page, viewerId) })].filter((section) => !!section) });
	assert.equal(menu('owner').sections[0].id, 'thing-edit');
	assert.equal(action(menu('owner'), 'edit-thing')?.href, '/builder?page=page%201');
	assert.equal(action(menu('someone-else'), 'edit-thing'), undefined);
	assert.equal(action(menu(null), 'edit-thing'), undefined);
	for (const pathname of ['/post/post-1', '/thing/post-1', '/media/post-1']) assert.equal(action(buildNavPageMenu({ pathname, signedIn: true }), 'edit-thing'), undefined, pathname);
});

test('a registered Edit replaces the route Edit, and a second registration of the same id is dropped', () => {
	const edit = navThingEditSection(buildThingEntityMenu({ edit: true }))!;
	const model = buildNavPageMenu({ pathname: '/things/a', signedIn: true, registered: [edit, { ...edit, actions: [{ ...edit.actions[0], label: 'Second' }] }] });
	assert.equal(ids(model).filter((id) => id === 'edit-thing').length, 1);
	assert.equal(action(model, 'edit-thing')?.command, 'edit');
	assert.equal(action(model, 'edit-thing')?.label, 'Edit');
});

test('profile editing is offered on your own profile only', () => {
	assert.ok(ids(buildNavPageMenu({ pathname: '/profile', signedIn: true, username: 'lopu' })).includes('edit-profile'));
	assert.ok(ids(buildNavPageMenu({ pathname: '/profile/Lopu', signedIn: true, username: 'lopu' })).includes('edit-profile'));
	assert.ok(!ids(buildNavPageMenu({ pathname: '/profile/someone', signedIn: true, username: 'lopu' })).includes('edit-profile'));
	assert.ok(!ids(buildNavPageMenu({ pathname: '/profile/lopu', signedIn: false, username: null })).includes('edit-profile'));
});

test('signed-out viewers get no account, editing or admin actions', () => {
	const model = buildNavPageMenu({ pathname: '/', signedIn: false, canShare: true });
	assert.deepEqual(ids(model), ['explore', 'back', 'forward', 'copy-link', 'share', 'refresh', 'search', 'login']);
	const subspace = buildNavPageMenu({ pathname: '/s/fun', signedIn: false });
	assert.ok(!ids(subspace).includes('subspace-moderation'));
	assert.ok(!ids(buildNavPageMenu({ pathname: '/feed', signedIn: false })).includes('saved'));
});

test('the page Builder toggle reflects its state and stays off sign-in screens', () => {
	assert.equal(action(buildNavPageMenu({ pathname: '/feed', signedIn: true }), 'page-builder')?.label, "Edit this page's layout");
	assert.equal(action(buildNavPageMenu({ pathname: '/feed', signedIn: true, pageBuilderActive: true }), 'page-builder')?.label, 'Stop editing this page');
	assert.equal(action(buildNavPageMenu({ pathname: '/login', signedIn: true }), 'page-builder'), undefined);
	assert.equal(action(buildNavPageMenu({ pathname: '/builder', search: '?page=abc', signedIn: true }), 'page-builder'), undefined);
	assert.equal(action(buildNavPageMenu({ pathname: '/p/abc', signedIn: true }), 'page-builder'), undefined);
	assert.ok(action(buildNavPageMenu({ pathname: '/builder', signedIn: true }), 'page-builder'));
});

test('only administrators see Admin, and Settings does not link to itself', () => {
	assert.ok(ids(buildNavPageMenu({ pathname: '/feed', signedIn: true, admin: true })).includes('admin'));
	assert.ok(!ids(buildNavPageMenu({ pathname: '/feed', signedIn: true })).includes('admin'));
	const settings = ids(buildNavPageMenu({ pathname: '/settings/appearance', signedIn: true }));
	assert.ok(!settings.includes('settings'));
	assert.equal(settings.filter((id) => id === 'customise-logo').length, 1);
});

test("a page's registered actions lead the menu and replace a route action with the same id", () => {
	const model = buildNavPageMenu({
		pathname: '/p/page-1',
		signedIn: true,
		registered: [
			{ id: 'live-page-owner', actions: [{ id: 'edit-in-builder', label: 'Edit in Builder', icon: '✏️', href: '/builder?page=page-1' }] },
			{ id: 'override', actions: [{ id: 'builder-home', label: 'Mine', icon: '🧱' }] },
			{ id: 'empty', actions: [] }
		]
	});
	assert.equal(model.sections[0].id, 'live-page-owner');
	assert.equal(ids(model).filter((id) => id === 'builder-home').length, 1);
	assert.equal(action(model, 'builder-home')?.label, 'Mine');
	assert.ok(!model.sections.some((section) => section.id === 'empty' || !section.actions.length));
});

test('"This page" leads with browser Back and Forward on every page', () => {
	for (const context of [{ pathname: '/', signedIn: false }, { pathname: '/feed', signedIn: true }, { pathname: '/p/abc', signedIn: true }]) {
		const page = buildNavPageMenu(context).sections.find((section) => section.id === 'page');
		assert.deepEqual(page?.actions.slice(0, 2).map((entry) => [entry.id, entry.command, entry.label]), [['back', 'back', 'Back'], ['forward', 'forward', 'Forward']], context.pathname);
	}
});

test('every menu and drawer icon draws a glyph, never the unknown-icon shrug', () => {
	// Back and Forward drew 🤷‍♂️ because `←`/`→` were neither emoji nor known names.
	const unknown: string[] = [];
	for (const pathname of ['/', '/feed', '/builder', '/p/a', '/things/a', '/post/1', '/profile', '/settings', '/lopu', '/s/fun', '/components/card', '/admin/ai']) {
		for (const signedIn of [true, false]) {
			for (const entry of buildNavPageMenu({ pathname, signedIn, admin: signedIn, canShare: true, navigation: BUILDER }).sections.flatMap((section) => section.actions)) {
				if (entry.icon && iconEmoji(entry.icon) === UNKNOWN_ICON) unknown.push(`${pathname} ${entry.id} ${entry.icon}`);
			}
		}
	}
	for (const { item } of drawerBuiltinNodes()) if (item.icon && iconEmoji(item.icon) === UNKNOWN_ICON) unknown.push(`drawer ${item.id} ${item.icon}`);
	assert.deepEqual(unknown, []);
});

test('every action id is unique within its menu, on every kind of page', () => {
	for (const pathname of ['/', '/feed', '/builder', '/builder/docs', '/builder/demos/x', '/p/a', '/things', '/things/a', '/edit/a', '/editor/a', '/post/1', '/profile', '/settings', '/themes', '/lopu', '/lopu/abc', '/messages', '/notifications', '/s', '/s/fun', '/components', '/components/card', '/schemas/x', '/docs/api', '/passwords', '/connections', '/admin/ai', '/unknown/page']) {
		const all = ids(buildNavPageMenu({ pathname, search: '?page=1', signedIn: true, admin: true, canShare: true, navigation: BUILDER }));
		assert.equal(new Set(all).size, all.length, pathname);
	}
});

test('the Thingtime section switches between native and Builder Thingtime for everyone, naming the navbar it draws', () => {
	for (const signedIn of [false, true]) {
		for (const pathname of ['/', '/feed', '/p/abc', '/login', '/settings/appearance']) {
			const native = buildNavPageMenu({ pathname, signedIn, navigation: NATIVE });
			const toggle = action(native, 'toggle-interface-mode');
			assert.deepEqual([toggle?.command, toggle?.label, toggle?.hint, toggle?.icon], ['toggle-interface-mode', 'Switch to Builder Thingtime', 'Uses Orbit navigation', '🧱'], pathname);
			// It sits last in Thingtime, right above the Navigation list.
			assert.equal(native.sections.find((section) => section.id === 'thingtime')?.actions.slice(-1)[0]?.id, 'toggle-interface-mode', pathname);
			const builder = action(buildNavPageMenu({ pathname, signedIn, navigation: BUILDER }), 'toggle-interface-mode');
			assert.deepEqual([builder?.label, builder?.hint, builder?.icon], ['Switch to native Thingtime', 'Uses Classic navigation. Keeps Halo', '⚛️'], pathname);
		}
	}
	assert.equal(action(buildNavPageMenu({ pathname: '/', signedIn: false, navigation: { mode: 'native', variant: 'classic', builderVariant: 'command' } }), 'toggle-interface-mode')?.hint, 'Uses Command navigation');
});

test('the Navigation section lists every navbar in order with the drawn one checked', () => {
	for (const navigation of [NATIVE, BUILDER, { mode: 'builder', variant: 'command', builderVariant: 'command' } satisfies NavPreference]) {
		const model = buildNavPageMenu({ pathname: '/feed', signedIn: false, navigation });
		assert.deepEqual(model.sections.slice(-2).map((section) => section.id), ['thingtime', 'navigation']);
		const section = model.sections.find((candidate) => candidate.id === 'navigation');
		assert.equal(section?.label, 'Navigation');
		assert.deepEqual(section?.actions.map((entry) => [entry.id, entry.command, entry.label, entry.payload]), NAV_VARIANTS.map((variant) => [`nav-variant-${variant}`, 'set-nav-variant', NAV_VARIANT_LABELS[variant], variant]));
		assert.deepEqual(section?.actions.map((entry) => entry.hint), NAV_VARIANTS.map((variant) => (variant === 'classic' ? 'Native Thingtime' : 'Builder Thingtime')));
		// Every item is a radio item; exactly the drawn navbar is checked.
		assert.ok(section?.actions.every((entry) => typeof entry.selected === 'boolean'));
		assert.deepEqual(section?.actions.filter((entry) => entry.selected).map((entry) => entry.payload), [navigation.variant]);
	}
});

test('the desktop app, which always draws Classic, gets no interface switch or navbar list', () => {
	for (const navigation of [null, undefined]) {
		const model = buildNavPageMenu({ pathname: '/feed', signedIn: true, navigation });
		assert.ok(!ids(model).includes('toggle-interface-mode'));
		assert.ok(!ids(model).some((id) => id.startsWith('nav-variant-')));
		assert.ok(!model.sections.some((section) => section.id === 'navigation'));
	}
});
