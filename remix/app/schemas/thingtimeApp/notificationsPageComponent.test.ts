import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { NOTIFICATIONS_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_NOTIFICATIONS_PAGE, NOTIFICATIONS_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeNotificationsPageComponent } from './notificationsPageComponent';

// What a person can do on the native notification history
// (Notifications/NotificationsPage.tsx) outside its native parts: pick a
// category, Unread only, reset the filters, mark all read, retry, load older,
// open a notification or turn its kind off, open Settings, and log in.
const NATIVE_COMMANDS = ['notifications.category', 'notifications.unread', 'notifications.reset', 'notifications.read-all', 'notifications.retry', 'notifications.more', 'notifications.open', 'notifications.turn-off', 'notifications.settings', 'notifications.login'];

const root = thingtimeNotificationsPageComponent.render as Record<string, any>;

const walk = (node: unknown, visit: (node: Record<string, any>) => void): void => {
	if (Array.isArray(node)) return node.forEach((entry) => walk(entry, visit));
	if (!node || typeof node !== 'object') return;
	visit(node as Record<string, any>);
	for (const value of Object.values(node)) walk(value, visit);
};

const textOf = (node: unknown): string => {
	if (typeof node === 'string') return node;
	if (Array.isArray(node)) return node.map(textOf).join('');
	if (node && typeof node === 'object') return textOf((node as Record<string, any>).children);
	return '';
};

test('Notifications page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeNotificationsPageComponent.key), 'app-thingtime-notifications');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the inputs and each NotificationRow) and draws inside
// the template's DOM, so a rule that reached it would restyle the native parts.
test('Notifications page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttnt-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Notifications page: offers every native command, each on a named button or link', () => {
	const commands = new Map<string, Record<string, unknown>[]>();
	walk(root, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		if (node.tag === 'a') assert.ok(node.props.href, 'a link with a command keeps its href');
		else {
			assert.equal(node.tag, 'button', `${node.tag} cannot carry a command`);
			assert.equal(node.props.type, 'button');
		}
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		const { op: _op, name, ...inputs } = node.ttActionInputs;
		commands.set(name, [...(commands.get(name) || []), inputs]);
	});
	assert.deepEqual([...commands.keys()].sort(), [...NATIVE_COMMANDS].sort());
	for (const name of commands.keys()) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
	// All, then one chip per category from the page's list.
	assert.deepEqual(commands.get('notifications.category'), [{ category: 'all' }, { category: '{item.id}' }]);
	// Reset filters in the filters card and Clear filters in the empty message.
	assert.deepEqual(commands.get('notifications.reset'), [{}, {}]);
});

test('Notifications page: the chips, Unread only and the busy buttons show their state', () => {
	const json = JSON.stringify(root);
	assert.ok(json.includes('"aria-pressed":{"ttIf":{"arg":"shell.notificationsPage.allCategories","then":"true","else":"false"}}'));
	assert.ok(json.includes('"aria-pressed":{"ttIf":{"arg":"item.active","then":"true","else":"false"}}'));
	assert.ok(json.includes('"aria-pressed":{"ttIf":{"arg":"shell.notificationsPage.unreadOnly","then":"true","else":"false"}}'));
	assert.ok(json.includes('"aria-disabled":{"ttIf":{"arg":"shell.notificationsPage.allRead","then":"true","else":"false"}}'));
	for (const busy of ['shell.notificationsPage.marking', 'shell.notificationsPage.more.busy']) assert.ok(json.includes(`"arg":"${busy}"`), `${busy} has no busy state`);
	assert.ok(json.includes('"arg":"shell.notificationsPage.dimmed","then":"ttnt-list ttnt-dim","else":"ttnt-list"'), 'the list does not dim while it refreshes');
});

test('Notifications page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual(slots, [...NOTIFICATIONS_PAGE_SLOT_NAMES]);
	for (const name of NOTIFICATIONS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of NOTIFICATIONS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.notificationsPage.has.${part}"`), `${part} is always shown`);
	// One row slot per notification, keyed by its id.
	assert.ok(json.includes('"ttEach":{"arg":"shell.notificationsPage.rows","keyField":"id"'));
	assert.ok(json.includes('"data-user-shell-key":"{item.id}"'));
});

test('Notifications page: each notification is a row template that draws every field as its own block', () => {
	const each = (() => {
		let found: any = null;
		walk(root, (node) => {
			if (node.ttEach?.arg === 'shell.notificationsPage.rows') found = node.ttEach;
		});
		return found;
	})();
	assert.ok(each, 'no row template');
	assert.equal(each.keyField, 'id');
	// One button opens (and marks read) the notification; "Don't show again" sits
	// beside it, because a button cannot hold a button.
	assert.equal(each.node.tag, 'div');
	const [open, turnOff, turnedOff] = each.node.children;
	assert.equal(open.tag, 'button');
	assert.deepEqual(open.ttActionInputs, { op: 'command', name: 'notifications.open', id: '{item.id}' });
	assert.equal(open.props['aria-label'], '{item.label}');
	assert.equal(turnOff.ttIf.arg, 'item.canTurnOff');
	assert.deepEqual(turnOff.ttIf.then.ttActionInputs, { op: 'command', name: 'notifications.turn-off', id: '{item.id}' });
	assert.equal(turnedOff.ttIf.arg, 'item.turnedOff');
	// Every field the page fills is drawn (createdAt only dates the native <time>).
	const json = JSON.stringify(each.node);
	for (const field of Object.keys(EXAMPLE_SHELL_NOTIFICATIONS_PAGE.rows[0])) {
		if (field === 'createdAt') continue;
		assert.ok(json.includes(`{item.${field}}`) || json.includes(`"arg":"item.${field}"`), `${field} is not drawn`);
	}
	// The actor's badges follow the name, only for a person.
	assert.match(json, /\{item\.actor\}.*"arg":"item\.actorId","then":\{"tag":"span","props":\{[^}]*"data-user-shell-slot":"notifications-row-badges","data-user-shell-key":"\{item\.id\}".*\{item\.text\}/);
	// Only the badges and a rich-text body stay native, keyed by the row.
	assert.ok(json.includes('"data-user-shell-slot":"notifications-row-body","data-user-shell-key":"{item.id}"'));
	// The editor example shows both avatars, a detail line, a rich body and the picture.
	const [person, lopu] = EXAMPLE_SHELL_NOTIFICATIONS_PAGE.rows;
	assert.ok(person.initial && person.detail && person.unread && !person.system);
	assert.ok(lopu.system && lopu.rich && lopu.image);
});

// States the example leaves off so the editor shows each control's usual look.
const OFF_IN_EXAMPLE = new Set(['unreadOnly', 'marking', 'busy', 'dimmed', 'allRead', 'more.busy']);

test('Notifications page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 20);
	for (const path of shellPaths) {
		assert.ok(path.startsWith('shell.notificationsPage.'), `${path} is not the page's own scope (shell.notifications is the bell)`);
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		const rest = path.split('.').slice(2);
		if (OFF_IN_EXAMPLE.has(rest.join('.'))) continue;
		const example = rest.reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_NOTIFICATIONS_PAGE);
		assert.ok(example, `${path} is empty on the editor canvas`);
	}
	assert.ok(EXAMPLE_SHELL_NOTIFICATIONS_PAGE.categories.length > 0 && EXAMPLE_SHELL_NOTIFICATIONS_PAGE.rows.length > 0);
});

test('Notifications page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of NOTIFICATIONS_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-shell-key":"{item.id}"'), 'the row key lost');
});

// Chakra merges its own solid hover (bg ttInk.600) with the theme's dimming, so a
// dark button shows the theme's text colour while hovered and pressed.
test('Notifications page: dark buttons hover and press like native', () => {
	const rules = root.props.rules as { selector: string; declarations: Record<string, string> }[];
	const dark = rules.filter((rule) => /^\.ttnt-(chip|toggle)\[aria-pressed="true"\]:(hover|active)$/.test(rule.selector));
	assert.equal(dark.length, 4);
	for (const rule of dark) assert.equal(rule.declarations.background, 'var(--tt-text, #5a5a66)', rule.selector);
});

test('Notifications page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'title'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
