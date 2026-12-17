import assert from 'node:assert/strict';
import { test } from 'node:test';

import { drawerMenuModel, drawerRouteSelection, type DrawerMenuInputs } from '../Nav/Drawer/drawerModel';
import { buildShellDrawerScope, drawerGroupToggleKey, drawerOpenItemTarget, drawerReorderInput, type ShellDrawerExtras } from './shellDrawerScope';
import { DEFAULT_SHELL_DRAWER, DEFAULT_SHELL_SCOPE } from './shellScope';
import { LOGIN_TO_CLAIM_LABEL } from '~/utils/userIdentity';

// shell.drawer is the native drawer's own menu model (drawerModel.ts, which
// DrawerContent.tsx draws from) as template data.

const inputs = (overrides: Partial<DrawerMenuInputs> = {}): DrawerMenuInputs => ({
	loggedIn: true,
	isAdmin: false,
	isPublished: () => false,
	ordering: {},
	topLevelLimit: 'unlimited',
	showAllTop: false,
	customItems: [],
	selectedItem: 'home',
	...overrides
});

const extras = (overrides: Partial<ShellDrawerExtras> = {}): ShellDrawerExtras => ({
	variant: 'panel',
	open: true,
	direction: 'left',
	showAllTop: false,
	collapsedGroups: {},
	pathname: '/',
	onThingRoute: false,
	user: { username: 'ada', displayName: 'Ada Lovelace' },
	messagesBadge: '',
	lopuBusy: false,
	pageBuilder: { enabled: false, active: false },
	...overrides
});

const scopeOf = (menu: Partial<DrawerMenuInputs> = {}, more: Partial<ShellDrawerExtras> = {}) => buildShellDrawerScope(drawerMenuModel(inputs(menu)), extras({ showAllTop: !!menu.showAllTop, ...more }));
const topIds = (menu: Partial<DrawerMenuInputs> = {}) => scopeOf(menu).top.map((item) => item.id);

test('the default drawer scope has every field the template reads, empty', () => {
	assert.equal(DEFAULT_SHELL_SCOPE.drawer, DEFAULT_SHELL_DRAWER);
	assert.deepEqual(Object.keys(DEFAULT_SHELL_DRAWER).sort(), ['account', 'builder', 'direction', 'level', 'more', 'open', 'sections', 'top', 'variant']);
	assert.deepEqual(DEFAULT_SHELL_DRAWER.account, { label: 'Log in', href: '/login' });
	assert.deepEqual(DEFAULT_SHELL_DRAWER.top, []);
	assert.equal(DEFAULT_SHELL_DRAWER.level.visible, false);
	assert.deepEqual(DEFAULT_SHELL_DRAWER.level.crumbs, []);
	assert.equal(DEFAULT_SHELL_DRAWER.more.available, false);
});

test('sections are filtered by sign-in, admin and publication', () => {
	const guest = topIds({ loggedIn: false });
	assert.ok(!guest.includes('mail') && !guest.includes('passwords') && !guest.includes('admin'));
	assert.ok(guest.includes('home') && guest.includes('feed'));
	const member = topIds();
	assert.ok(member.includes('mail') && !member.includes('admin') && !member.includes('marketing'));
	const admin = topIds({ isAdmin: true });
	assert.ok(admin.includes('admin') && admin.includes('marketing'));
	// A visitor sees Marketing once any of its pages is published.
	assert.ok(topIds({ isPublished: (key) => key === 'social' }).includes('marketing'));
});

test('the saved order wins; unknown ids drop and new ones follow', () => {
	const ids = topIds({ ordering: { toplevel: ['docs', 'gone', 'home'] } });
	assert.deepEqual(ids.slice(0, 2), ['docs', 'home']);
	assert.equal(new Set(ids).size, ids.length);
	assert.equal(ids.length, topIds().length);
});

test('the top-level limit hides the rest behind More (n) / Less', () => {
	const all = topIds().length;
	const limited = scopeOf({ topLevelLimit: 5 });
	assert.equal(limited.top.length, 5);
	assert.deepEqual(limited.more, { available: true, expanded: false, label: `More (${all - 5})` });
	const expanded = scopeOf({ topLevelLimit: 5, showAllTop: true });
	assert.equal(expanded.top.length, all);
	assert.deepEqual(expanded.more, { available: true, expanded: true, label: 'Less' });
	assert.deepEqual(scopeOf().more, { available: false, expanded: false, label: '' });
	assert.equal(scopeOf({ topLevelLimit: all + 3 }).more.available, false);
});

test('the selected section draws its second level with one crumb', () => {
	const scope = scopeOf({ selectedItem: 'feed' });
	assert.deepEqual(scope.top.filter((item) => item.selected).map((item) => item.id), ['feed']);
	assert.deepEqual(scope.level, { visible: true, id: 'feed', nested: false, backId: '', crumbs: [{ id: 'feed', label: 'Feed', current: true, separator: '' }] });
	assert.deepEqual(scope.sections.map((section) => section.key), ['__ungrouped__']);
	assert.ok(scope.sections[0].items.some((item) => item.id === 'feed-explore' && item.href === '/explore'));
	// Signed-in-only rows stay out for a visitor.
	assert.ok(!scopeOf({ selectedItem: 'feed', loggedIn: false }).sections[0].items.some((item) => item.id === 'feed-saved'));
});

test('a nested selection shows the path, Back to its parent and keeps the section selected', () => {
	const scope = scopeOf({ selectedItem: 'feed-explore' });
	assert.deepEqual(scope.top.filter((item) => item.selected).map((item) => item.id), ['feed']);
	assert.equal(scope.level.id, 'feed-explore');
	assert.equal(scope.level.nested, true);
	assert.equal(scope.level.backId, 'feed');
	assert.deepEqual(
		scope.level.crumbs.map((crumb) => [crumb.label, crumb.current, crumb.separator]),
		[
			['Feed', false, ''],
			['Explore', true, ' / ']
		]
	);
});

test('named groups fold by the saved collapsed state', () => {
	const open = scopeOf({ selectedItem: 'things' });
	const modes = open.sections.find((section) => section.key === 'Modes')!;
	assert.deepEqual([modes.label, modes.grouped, modes.expanded], ['Modes', true, true]);
	assert.deepEqual(modes.items.map((item) => item.id), ['things-view', 'things-edit', 'things-editor']);
	const ungrouped = open.sections.find((section) => section.key === '__ungrouped__')!;
	assert.deepEqual([ungrouped.grouped, ungrouped.expanded], [false, true]);
	const folded = scopeOf({ selectedItem: 'things' }, { collapsedGroups: { 'things:Modes': true } });
	assert.equal(folded.sections.find((section) => section.key === 'Modes')!.expanded, false);
	// A saved order applies inside the second level too.
	const reordered = scopeOf({ selectedItem: 'things', ordering: { things: ['things-edit', 'things-view'] } });
	assert.deepEqual(reordered.sections.find((section) => section.key === 'Modes')!.items.map((item) => item.id), ['things-edit', 'things-view', 'things-editor']);
});

test('rows link where the native rows do, mode rows keeping the Thing on screen', () => {
	const off = scopeOf({ selectedItem: 'things' }, { pathname: '/things' });
	const row = (scope: typeof off, id: string) => scope.sections.flatMap((section) => section.items).find((item) => item.id === id)!;
	assert.deepEqual([row(off, 'things-edit').href, row(off, 'things-edit').active], ['/edit', false]);
	assert.deepEqual([row(off, 'things-browse').href, row(off, 'things-browse').active], ['/things', true]);
	const on = scopeOf({ selectedItem: 'things' }, { pathname: '/edit/abc', onThingRoute: true });
	// The active non-view mode toggles back to view.
	assert.deepEqual([row(on, 'things-edit').href, row(on, 'things-edit').active], ['/things/abc', true]);
	assert.equal(row(on, 'things-editor').href, '/editor/abc');
	assert.equal(scopeOf().top.find((item) => item.id === 'feed')!.href, '/feed');
});

test('Messages carries the unread badge and Lopu its busy ring', () => {
	const scope = scopeOf({}, { messagesBadge: '99+', lopuBusy: true });
	const messages = scope.top.find((item) => item.id === 'messages')!;
	assert.deepEqual([messages.hasBadge, messages.badge], [true, '99+']);
	assert.equal(scope.top.find((item) => item.id === 'lopu')!.busy, true);
	assert.ok(scope.top.filter((item) => item.id !== 'messages').every((item) => !item.hasBadge && item.badge === ''));
	const none = scopeOf().top.find((item) => item.id === 'messages')!;
	assert.deepEqual([none.hasBadge, none.badge], [false, '']);
});

test('the footer account link is worded and linked as the native footer\'s', () => {
	assert.deepEqual(scopeOf().account, { label: 'Ada Lovelace', href: '/profile' });
	assert.deepEqual(scopeOf({}, { user: { username: 'ada' } }).account, { label: 'ada', href: '/profile' });
	assert.deepEqual(scopeOf({}, { user: { username: 'guest-1', temporary: true } }).account, { label: LOGIN_TO_CLAIM_LABEL, href: '/profile' });
	assert.deepEqual(scopeOf({ loggedIn: false }, { user: null }).account, { label: 'Log in', href: '/login' });
});

test('the page-layout Builder toggle is offered in the panel only', () => {
	const pageBuilder = { enabled: true, active: true };
	assert.deepEqual(scopeOf({}, { pageBuilder }).builder, { available: true, active: true });
	assert.deepEqual(scopeOf({}, { pageBuilder, variant: 'popup' }).builder, { available: false, active: false });
	assert.deepEqual(scopeOf().builder, { available: false, active: false });
});

test('the selection follows the route unless it already holds it', () => {
	const model = drawerMenuModel(inputs());
	assert.equal(drawerRouteSelection('/explore', model, [], 'home'), 'feed');
	// /branding sits under both home and branding: home keeps it.
	assert.equal(drawerRouteSelection('/branding', model, [], 'home'), null);
	assert.equal(drawerRouteSelection('/settings', model, [], 'feed'), null);
	assert.equal(drawerRouteSelection('/nowhere', model, [], 'feed'), null);
});

test('commands name only what the drawer offers', () => {
	const model = drawerMenuModel(inputs({ selectedItem: 'things' }));
	assert.equal(drawerOpenItemTarget(model, 'feed')?.kind, 'top');
	assert.equal(drawerOpenItemTarget(model, 'things-edit')?.kind, 'sub');
	// A row of a section that is not shown, an unknown id or a non-string.
	for (const id of ['feed-explore', 'nope', '', 7, undefined]) assert.equal(drawerOpenItemTarget(model, id), null, String(id));

	assert.equal(drawerGroupToggleKey(model, 'Modes'), 'things:Modes');
	for (const key of ['__ungrouped__', 'Nope', undefined]) assert.equal(drawerGroupToggleKey(model, key), null, String(key));
});

test('a reorder is kept only when it is exactly a new order of that list', () => {
	const model = drawerMenuModel(inputs({ selectedItem: 'things', topLevelLimit: 3 }));
	const top = model.visibleTopItems.map((item) => item.id);
	assert.deepEqual(drawerReorderInput(model, { list: 'top', ids: [...top].reverse() }), { list: 'top', ids: [...top].reverse() });
	const hidden = model.orderedTopItems[3].id;
	for (const ids of [top.slice(1), [...top, hidden], [top[0], top[0], top[1]], [top[0], top[1], hidden], 'home', [1, 2, 3], undefined]) {
		assert.equal(drawerReorderInput(model, { list: 'top', ids }), null, JSON.stringify(ids));
	}
	assert.deepEqual(drawerReorderInput(model, { list: 'sections', ids: ['Modes', '__ungrouped__'] }), { list: 'sections', ids: ['Modes', '__ungrouped__'] });
	assert.equal(drawerReorderInput(model, { list: 'sections', ids: ['Modes'] }), null);
	assert.deepEqual(drawerReorderInput(model, { list: 'items', group: 'Modes', ids: ['things-editor', 'things-view', 'things-edit'] }), { list: 'items', group: 'Modes', ids: ['things-editor', 'things-view', 'things-edit'] });
	const ungrouped = model.subSections.find((section) => !section.group)!.items.map((item) => item.id);
	assert.deepEqual(drawerReorderInput(model, { list: 'items', group: '__ungrouped__', ids: [...ungrouped].reverse() }), { list: 'items', group: null, ids: [...ungrouped].reverse() });
	assert.equal(drawerReorderInput(model, { list: 'items', group: 'Nope', ids: ['things-view'] }), null);
	assert.equal(drawerReorderInput(model, { list: 'items', group: 'Modes', ids: ['things-view', 'things-edit', 'things-browse'] }), null);
	assert.equal(drawerReorderInput(model, { list: 'other', ids: top }), null);
});
