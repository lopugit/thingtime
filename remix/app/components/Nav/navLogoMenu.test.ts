import assert from 'node:assert/strict';
import test from 'node:test';

import { settingsDocumentBlocks } from '../Settings/settingsDocument.ts';
import { NAV_LOGO_SQUARES, NAV_LOGO_THEME_FILL, navLogoBlocks, navLogoSquareFill, setNavLogoSquareFill } from './navLogoBlocks.ts';
import { buildNavPageMenu, navPagePlace } from './navPageMenu.ts';

const ids = (model: ReturnType<typeof buildNavPageMenu>) => model.sections.flatMap((section) => section.actions.map((action) => action.id));
const action = (model: ReturnType<typeof buildNavPageMenu>, id: string) => model.sections.flatMap((section) => section.actions).find((candidate) => candidate.id === id);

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
	assert.equal(action(buildNavPageMenu({ pathname: '/things/a/b', signedIn: true }), 'edit-thing')?.href, '/edit/a/b');
	assert.equal(action(buildNavPageMenu({ pathname: '/edit/a/b', signedIn: true }), 'view-thing')?.href, '/things/a/b');
	assert.equal(action(buildNavPageMenu({ pathname: '/things', signedIn: true }), 'edit-thing'), undefined);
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

test('every action id is unique within its menu, on every kind of page', () => {
	for (const pathname of ['/', '/feed', '/builder', '/builder/docs', '/builder/demos/x', '/p/a', '/things', '/things/a', '/edit/a', '/editor/a', '/post/1', '/profile', '/settings', '/themes', '/lopu', '/lopu/abc', '/messages', '/notifications', '/s', '/s/fun', '/components', '/components/card', '/schemas/x', '/docs/api', '/passwords', '/connections', '/admin/ai', '/unknown/page']) {
		const all = ids(buildNavPageMenu({ pathname, search: '?page=1', signedIn: true, admin: true, canShare: true }));
		assert.equal(new Set(all).size, all.length, pathname);
	}
});
