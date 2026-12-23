import assert from 'node:assert/strict';
import { test } from 'node:test';

import { effectSteps } from '../Actions/effectTriggers';
import { isGestureOnly } from '../Actions/localUiEffects';
import { SHELL_COMMANDS, SHELL_PREFERENCES, checkShellPreference, runShellCommand, visitorProfileHandlers, type ShellCommandTools, type ShellNotice } from './shellCommands';

const harness = (overrides: Partial<ShellCommandTools> = {}) => {
	const notices: ShellNotice[] = [];
	const calls: string[] = [];
	const preferences: [string, string][] = [];
	const tools: ShellCommandTools = {
		handlers: Object.fromEntries(SHELL_COMMANDS.filter((name) => name !== 'preference.set').map((name) => [name, () => calls.push(name)])),
		setPreference: (key, value) => preferences.push([key, value]),
		trusted: true,
		notify: (notice) => notices.push(notice),
		...overrides
	};
	return { tools, notices, calls, preferences };
};

test('every known command runs its handler and shows nothing', () => {
	for (const name of SHELL_COMMANDS.filter((command) => command !== 'preference.set')) {
		const { tools, notices, calls } = harness();
		assert.equal(runShellCommand({ op: 'command', name }, null, tools), 'ran', name);
		assert.deepEqual(calls, [name]);
		assert.equal(notices.length, 0);
	}
});

test('handlers receive the input and the control that sent it', () => {
	const seen: unknown[] = [];
	const origin = { tagName: 'BUTTON' } as unknown as Element;
	const { tools } = harness({ handlers: { 'page-menu.toggle': (context) => seen.push(context) } });
	runShellCommand({ op: 'command', name: 'page-menu.toggle' }, origin, tools);
	assert.deepEqual(seen, [{ input: { op: 'command', name: 'page-menu.toggle' }, origin }]);
});

test('an unknown or missing name shows one notice and does nothing', () => {
	for (const name of ['nope', '', undefined, 42, 'constructor', '__proto__', 'toString']) {
		const { tools, notices, calls, preferences } = harness();
		assert.equal(runShellCommand({ op: 'command', name }, null, tools), 'unknown', String(name));
		assert.equal(notices.length, 1);
		assert.equal(notices[0].title, 'Unknown command');
		assert.equal(calls.length + preferences.length, 0);
	}
});

test('a known command with no handler here shows one notice', () => {
	const { tools, notices } = harness({ handlers: {} });
	assert.equal(runShellCommand({ op: 'command', name: 'drawer.toggle' }, null, tools), 'unavailable');
	assert.equal(notices.length, 1);
});

test('preference.set runs only where trusted, with allowlisted keys and values', () => {
	const trusted = harness();
	assert.equal(runShellCommand({ op: 'command', name: 'preference.set', key: 'nav.variant', value: 'orbit' }, null, trusted.tools), 'ran');
	assert.deepEqual(trusted.preferences, [['nav.variant', 'orbit']]);
	assert.equal(trusted.notices.length, 0);

	const untrusted = harness({ trusted: false });
	assert.equal(runShellCommand({ op: 'command', name: 'preference.set', key: 'nav.variant', value: 'orbit' }, null, untrusted.tools), 'refused');
	assert.deepEqual(untrusted.preferences, []);
	assert.equal(untrusted.notices.length, 1);

	for (const [key, value] of [['nav.variant', 'neon'], ['theme.preset', 'not-a-theme'], ['drawer.direction', 'up'], ['account.email', 'x'], ['nav.variant', 7], ['__proto__', 'classic']]) {
		const { tools, notices, preferences } = harness();
		assert.equal(runShellCommand({ op: 'command', name: 'preference.set', key, value }, null, tools), 'invalid', `${key}=${value}`);
		assert.equal(notices.length, 1);
		assert.deepEqual(preferences, []);
	}
});

test('every allowlisted preference value passes the check', () => {
	for (const [key, values] of Object.entries(SHELL_PREFERENCES)) {
		assert.ok(values.length > 0, key);
		for (const value of values) assert.deepEqual(checkShellPreference(key, value), { ok: true, key, value });
	}
	assert.ok(SHELL_PREFERENCES['theme.preset'].includes('Thingtime'));
});

test('commands are gesture-only: automatic effects skip them, key presses run them', () => {
	assert.equal(isGestureOnly({ op: 'command', name: 'drawer.toggle' }), true);
	const run = [{ op: 'command', name: 'drawer.toggle' }, { op: 'set', scope: 'page', key: 'open', value: 'yes' }];
	for (const on of ['mount', 'change', 'interval', 'visible', 'hidden'] as const) assert.deepEqual(effectSteps(run, on).map((step) => step.op), ['set'], on);
	assert.deepEqual(effectSteps(run, 'key').map((step) => step.op), ['command', 'set']);
});

test('the drawer commands are registered, and with no drawer handlers they only show a notice', () => {
	const drawer = ['drawer.open-item', 'drawer.select', 'drawer.group.toggle', 'drawer.more.toggle', 'drawer.reorder', 'settings.open', 'account.open', 'page-builder.toggle'];
	for (const name of drawer) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), name);
	// The app shell's own runner has none of them: outside the drawer body they change nothing.
	const outside = harness({ handlers: { 'drawer.toggle': () => {} } });
	for (const name of drawer) assert.equal(runShellCommand({ op: 'command', name, list: 'top', ids: [] }, null, outside.tools), 'unavailable', name);
	assert.equal(outside.notices.length, drawer.length);
});

test("another person's profile page cannot edit, log out or resend for the visitor", () => {
	const all = harness().tools.handlers;
	const handlers = visitorProfileHandlers(all);
	assert.deepEqual(Object.keys(handlers).sort(), ['profile.filters.toggle', 'profile.go', 'profile.share', 'profile.theme']);
	assert.equal(handlers['profile.share'], all['profile.share']);
	for (const name of ['profile.edit', 'profile.logout', 'profile.resend']) {
		const { tools, calls } = harness({ handlers });
		assert.equal(runShellCommand({ op: 'command', name }, null, tools), 'unavailable', name);
		assert.deepEqual(calls, []);
	}
	assert.deepEqual(visitorProfileHandlers({}), {});
});
