import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { MESSAGES_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_MESSAGES, MESSAGES_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeMessagesPageComponent } from './messagesPageComponent';

// What a person can do on the native Messenger (Messenger/MessengerPage.tsx)
// outside its native parts: pick Spaces or Chats, open the AI apps dialog; in
// Chats start a group, open message requests or open a conversation; in Spaces
// pick a community, fold a section, open a channel or direct message, add a
// channel, start a direct message, and create or join a community.
const NATIVE_COMMANDS = ['messages.mode', 'messages.ai', 'messages.new-group', 'messages.requests', 'messages.open', 'messages.community', 'messages.section', 'messages.add-channel', 'messages.new-dm', 'messages.create-community', 'messages.join-community'];
// Slots repeated inside each row (a Chats photo, a person's badges, a Spaces section's ⋯), rather than page parts.
const ROW_SLOTS = ['messages-chat-photo', 'messages-chat-badges', 'messages-section-menu'];

const root = thingtimeMessagesPageComponent.render as Record<string, any>;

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

test('Messages page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeMessagesPageComponent.key), 'app-thingtime-messages');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the lists and conversations) and draws inside the
// template's DOM, so a rule that reached it would restyle the native views.
test('Messages page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttm-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Messages page: offers every native command, each on a named button', () => {
	const commands = new Map<string, Record<string, unknown>[]>();
	walk(root, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		assert.equal(node.tag, 'button', `${node.tag} cannot carry a command`);
		assert.equal(node.props.type, 'button');
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		const { op: _op, name, ...inputs } = node.ttActionInputs;
		commands.set(name, [...(commands.get(name) || []), inputs]);
	});
	assert.deepEqual([...commands.keys()].sort(), [...NATIVE_COMMANDS].sort());
	for (const name of commands.keys()) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
	// Spaces, then Chats, as the native switch; the AI button takes no input.
	assert.deepEqual(commands.get('messages.mode'), [{ mode: 'slack' }, { mode: 'messenger' }]);
	assert.deepEqual(commands.get('messages.ai'), [{}]);
	assert.deepEqual(commands.get('messages.new-group'), [{}]);
	assert.deepEqual(commands.get('messages.requests'), [{}]);
	// A Chats row, a channel and a direct message.
	assert.deepEqual(commands.get('messages.open'), [{ id: '{item.id}' }, { id: '{item.id}' }, { id: '{item.id}' }]);
	assert.deepEqual(commands.get('messages.community'), [{ id: '{item.id}' }]);
	assert.deepEqual(commands.get('messages.section'), [{ id: '{item.id}' }]);
	for (const name of ['messages.add-channel', 'messages.new-dm', 'messages.create-community', 'messages.join-community']) assert.deepEqual(commands.get(name), [{}], name);
});

test('Messages page: Spaces is row templates (communities, sections with their channels inside, direct messages)', () => {
	const each = new Map<string, Record<string, any>>();
	walk(root, (node) => {
		if (node.ttEach) each.set(node.ttEach.arg, node.ttEach);
	});
	for (const arg of ['shell.messages.spaces.communities', 'shell.messages.spaces.sections', 'shell.messages.spaces.dms', 'item.channels']) assert.equal(each.get(arg)?.keyField, 'id', `${arg} is not a keyed row template`);
	// Channels repeat inside each section, only while it is open.
	const sectionJson = JSON.stringify(each.get('shell.messages.spaces.sections')!.node);
	assert.ok(sectionJson.includes('"ttEach":{"arg":"item.channels"'));
	assert.ok(sectionJson.includes('"ttIf":{"arg":"item.open","then":{"ttEach"'));
	// A channel opens its native right-click menu; a direct message has none.
	const channel = each.get('item.channels')!.node;
	assert.equal(channel.props['data-user-shell-menu'], 'messages-channel');
	assert.equal(channel.props['data-user-shell-key'], '{item.id}');
	assert.equal(each.get('shell.messages.spaces.dms')!.node.props['data-user-shell-menu'], undefined);
	for (const field of ['prefix', 'name', 'unread', 'active']) assert.ok(JSON.stringify(channel).includes(`item.${field}`), `${field} is not drawn`);
	// The editor example covers an unread and an open channel, a folded section and a section menu.
	const sections = EXAMPLE_SHELL_MESSAGES.spaces.sections;
	assert.ok(sections.some((entry) => !entry.open) && sections.some((entry) => entry.menu));
	const channels = sections.flatMap((entry) => entry.channels);
	assert.ok(channels.some((row) => row.unread) && channels.some((row) => row.active));
});

test('Messages page: each conversation in Chats is a row template that draws every field as its own block', () => {
	let each: Record<string, any> | undefined;
	walk(root, (node) => {
		if (node.ttEach?.arg === 'shell.messages.chats.rows') each = node.ttEach;
	});
	assert.ok(each, 'no row template');
	assert.equal(each.keyField, 'id');
	const row = each.node;
	assert.equal(row.tag, 'button');
	assert.deepEqual(row.ttActionInputs, { op: 'command', name: 'messages.open', id: '{item.id}' });
	const json = JSON.stringify(row);
	for (const field of ['name', 'time', 'preview', 'muted', 'unread', 'active', 'avatar', 'source', 'glyph', 'sourceLabel', 'firstPhoto', 'firstLetter', 'secondPhoto', 'secondLetter'])
		assert.ok(json.includes(`item.${field}`), `${field} is not drawn`);
	// Each avatar kind, and a photo per person keyed by the chat and the person.
	for (const kind of ['source', 'one', 'two', 'none']) assert.ok(json.includes(`"arg":"item.avatar","equals":"${kind}"`), `${kind} avatar missing`);
	const keys: string[] = [];
	walk(row, (node) => {
		if (node.props?.['data-user-shell-slot'] === 'messages-chat-photo') keys.push(node.props['data-user-shell-key']);
	});
	assert.deepEqual([...new Set(keys)].sort(), ['{item.id}~1', '{item.id}~2']);
	// The editor example covers every kind of row.
	const rows = EXAMPLE_SHELL_MESSAGES.chats.rows;
	for (const kind of ['source', 'one', 'two']) assert.ok(rows.some((example) => example.avatar === kind), `no ${kind} example`);
	assert.ok(rows.some((example) => example.unread) && rows.some((example) => example.active) && rows.some((example) => example.muted) && rows.some((example) => example.firstPhoto));
	assert.equal(new Set(rows.map((example) => example.id)).size, rows.length);
});

test('Messages page: badges follow the name in a direct message, keyed by the chat', () => {
	for (const arg of ['shell.messages.chats.rows', 'shell.messages.spaces.dms']) {
		let row: unknown;
		walk(root, (node) => {
			if (node.ttEach?.arg === arg) row = node.ttEach.node;
		});
		const json = JSON.stringify(row);
		assert.match(json, /"ttIf":\{"arg":"item\.personId","then":\{"tag":"div","props":\{[^}]*"data-user-shell-slot":"messages-chat-badges","data-user-shell-key":"\{item\.id\}"/, arg);
		assert.ok(json.indexOf('{item.name}') < json.indexOf('messages-chat-badges'), `${arg}: the badges come before the name`);
	}
	assert.ok(EXAMPLE_SHELL_MESSAGES.chats.rows.some((row) => row.personId) && EXAMPLE_SHELL_MESSAGES.spaces.dms.some((row) => row.personId));
});

test('Messages page: the Spaces / Chats switch marks the current mode pressed', () => {
	const modes: Record<string, any>[] = [];
	walk(root, (node) => {
		if (node.ttActionInputs?.name === 'messages.mode') modes.push(node);
	});
	assert.deepEqual(
		modes.map((node) => [textOf(node), node.props['aria-pressed'].ttIf]),
		[
			['🏛️ Spaces', { arg: 'shell.messages.mode', equals: 'slack', then: 'true', else: 'false' }],
			['💬 Chats', { arg: 'shell.messages.mode', equals: 'messenger', then: 'true', else: 'false' }]
		]
	);
});

test('Messages page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual([...new Set(slots)], [...MESSAGES_PAGE_SLOT_NAMES]);
	for (const name of MESSAGES_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	assert.equal(MESSAGES_PAGE_PARTS.length, MESSAGES_PAGE_SLOT_NAMES.length - ROW_SLOTS.length);
	const json = JSON.stringify(root);
	for (const part of MESSAGES_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.messages.has.${part}"`), `${part} is always shown`);
	// The list column and the conversation column each show only when the page shows them (phones take turns).
	for (const column of ['list', 'conversation']) assert.ok(json.includes(`"arg":"shell.messages.show.${column}"`), `${column} column always shown`);
});

test('Messages page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 9);
	for (const path of shellPaths) {
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		const example = path.split('.').slice(2).reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_MESSAGES);
		assert.ok(example, `${path} is empty on the editor canvas`);
	}
});

test('Messages page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of MESSAGES_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-mode":"{shell.messages.mode}"'), 'the list column lost its mode');
	assert.ok(saved.includes('"data-user-shell-menu":"messages-channel"'), 'a channel row lost its right-click menu');
});

test('Messages page: every attribute it writes and every selector it relies on survives the render policy', () => {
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
