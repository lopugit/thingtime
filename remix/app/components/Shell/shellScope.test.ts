import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DEFAULT_SHELL_DRAWER, DEFAULT_SHELL_SCOPE, buildShellScope, notificationsBadge, notificationsLabel, shellEditState, shellEditTarget, shellEditorTarget, type ShellScopeInputs } from './shellScope';

const inputs = (overrides: Partial<ShellScopeInputs> = {}): ShellScopeInputs => ({
	path: '/builder',
	place: 'Builder',
	title: 'My page',
	mobile: false,
	electron: false,
	drawerOpen: false,
	drawerDirection: 'left',
	lopuOpen: false,
	lopuAvailable: true,
	lopuBusy: false,
	unread: 0,
	pageMenuOpen: false,
	accountName: null,
	navVariant: 'halo',
	interfaceMode: 'builder',
	themePreset: 'Thingtime',
	...overrides
});

test('the default scope is signed out, closed and on Builder Thingtime with Halo, and frozen', () => {
	assert.equal(DEFAULT_SHELL_SCOPE.account.signedIn, false);
	assert.equal(DEFAULT_SHELL_SCOPE.account.name, 'Login');
	assert.equal(DEFAULT_SHELL_SCOPE.account.initial, 'L');
	assert.equal(DEFAULT_SHELL_SCOPE.account.href, '/login');
	assert.equal(DEFAULT_SHELL_SCOPE.drawer.open, false);
	assert.equal(DEFAULT_SHELL_SCOPE.notifications.hasUnread, false);
	assert.equal(DEFAULT_SHELL_SCOPE.notifications.badge, '');
	assert.equal(DEFAULT_SHELL_SCOPE.notifications.label, 'Notifications');
	assert.equal(DEFAULT_SHELL_SCOPE.lopu.busy, false);
	assert.equal(DEFAULT_SHELL_SCOPE.pageMenu.open, false);
	assert.equal(DEFAULT_SHELL_SCOPE.preferences.navVariant, 'halo');
	assert.equal(DEFAULT_SHELL_SCOPE.preferences.interfaceMode, 'builder');
	assert.ok(Object.isFrozen(DEFAULT_SHELL_SCOPE));
	// The default carries every field a built scope carries.
	const keys = (value: object): string[] => Object.entries(value).flatMap(([key, inner]) => (inner && typeof inner === 'object' ? keys(inner).map((sub) => `${key}.${sub}`) : [key])).sort();
	assert.deepEqual(keys(DEFAULT_SHELL_SCOPE), keys(buildShellScope(inputs())));
});

test('account fields follow the viewer', () => {
	assert.deepEqual(buildShellScope(inputs()).account, { signedIn: false, name: 'Login', initial: 'L', href: '/login' });
	assert.deepEqual(buildShellScope(inputs({ accountName: 'nikk' })).account, { signedIn: true, name: 'nikk', initial: 'N', href: '/profile' });
	assert.deepEqual(buildShellScope(inputs({ accountName: '  ' })).account, { signedIn: true, name: 'Account', initial: 'A', href: '/profile' });
	assert.equal(buildShellScope(inputs({ accountName: '🦄 Lopu' })).account.initial, '🦄');
});

test('unread counts are whole and never negative', () => {
	assert.deepEqual(buildShellScope(inputs({ unread: 3.7 })).notifications, { unread: 3, hasUnread: true, badge: '3', label: 'Notifications — 3 unread' });
	assert.deepEqual(buildShellScope(inputs({ unread: -2 })).notifications, { unread: 0, hasUnread: false, badge: '', label: 'Notifications' });
	assert.deepEqual(buildShellScope(inputs({ unread: Number.NaN })).notifications, { unread: 0, hasUnread: false, badge: '', label: 'Notifications' });
});

test('the badge and label match the classic bell', () => {
	assert.deepEqual([0, 1, 9, 10, 250].map(notificationsBadge), ['', '1', '9', '9+', '9+']);
	assert.equal(notificationsLabel(0), 'Notifications');
	assert.equal(notificationsLabel(12), 'Notifications — 12 unread');
	assert.equal(buildShellScope(inputs({ unread: 12 })).notifications.badge, '9+');
});

test('lopu.busy follows the activity badge, which shows only where Lopu can open', () => {
	assert.equal(buildShellScope(inputs({ lopuBusy: true })).lopu.busy, true);
	assert.equal(buildShellScope(inputs({ lopuBusy: true, lopuAvailable: false })).lopu.busy, false);
	assert.equal(buildShellScope(inputs()).lopu.busy, false);
});

test('pageMenu.open passes through', () => {
	assert.deepEqual(buildShellScope(inputs({ pageMenuOpen: true })).pageMenu, { open: true });
	assert.deepEqual(buildShellScope(inputs()).pageMenu, { open: false });
});

test('section, drawer and preferences pass through', () => {
	const scope = buildShellScope(inputs({ path: '/things/abc', drawerOpen: true, drawerDirection: 'right', mobile: true }));
	assert.equal(scope.section, 'things');
	// The navbar keeps the drawer body's empty defaults; only the drawer host fills them.
	assert.deepEqual(scope.drawer, { ...DEFAULT_SHELL_DRAWER, open: true, direction: 'right' });
	assert.deepEqual(scope.preferences, { navVariant: 'halo', interfaceMode: 'builder', themePreset: 'Thingtime', drawerDirection: 'right' });
	assert.equal(buildShellScope(inputs({ path: '/' })).section, '');
});

test('edit toggles match the classic navbar', () => {
	assert.deepEqual(shellEditState('/things/abc'), { toggleable: true, active: false, editorAvailable: false, editorActive: false });
	assert.deepEqual(shellEditState('/edit/abc'), { toggleable: true, active: true, editorAvailable: true, editorActive: false });
	assert.deepEqual(shellEditState('/editor/abc'), { toggleable: true, active: true, editorAvailable: true, editorActive: true });
	assert.deepEqual(shellEditState('/things'), { toggleable: false, active: false, editorAvailable: false, editorActive: false });
	assert.equal(shellEditTarget('/things/abc', false), '/edit/abc');
	assert.equal(shellEditTarget('/edit/abc', false), '/things/abc');
	assert.equal(shellEditTarget('/editor/abc', false), '/things/abc');
	assert.equal(shellEditTarget('/some-thing', true), '/edit/some-thing');
	assert.equal(shellEditTarget('/builder', false), null);
	assert.equal(shellEditorTarget('/edit/abc'), '/editor/abc');
	assert.equal(shellEditorTarget('/editor/abc'), '/edit/abc');
	assert.equal(shellEditorTarget('/things/abc'), null);
});
