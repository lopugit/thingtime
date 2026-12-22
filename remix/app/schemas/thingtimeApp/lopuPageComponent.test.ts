import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { LOPU_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_LOPU_PAGE, LOPU_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeLopuPageComponent } from './lopuPageComponent';
import { thingtimeComponentKey } from './navComponents';

// What a person can do on the native Lopu page (Lopu/LopuPage.tsx) outside its
// live parts: switch to Voice (or stay on Chat), show or hide the conversations
// column, open the conversations sheet on a phone, sign in and create an account.
const NATIVE_COMMANDS = ['lopu.mode', 'lopu.sidebar', 'lopu.conversations', 'lopu.login', 'lopu.register'];

const root = thingtimeLopuPageComponent.render as Record<string, any>;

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

test('Lopu page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeLopuPageComponent.key), 'app-thingtime-lopu');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the conversations list and the chat) and draws inside
// the template's DOM, so a rule that reached it would restyle the native parts.
test('Lopu page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttlp-[a-z0-9-]+/, `${rule.selector} can match native content`);
});

test('Lopu page: offers every native command, each on a named button or link', () => {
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
	// Chat and Voice on the desktop header, then again on the phone's.
	assert.deepEqual(commands.get('lopu.mode'), [{ mode: 'chat' }, { mode: 'voice' }, { mode: 'chat' }, { mode: 'voice' }]);
});

test('Lopu page: Chat is the current mode and the sidebar toggle says what it does', () => {
	const json = JSON.stringify(root);
	assert.equal(json.split('"aria-current":"page"').length - 1, 2, 'Chat is current in both headers');
	assert.ok(json.includes('"aria-pressed":{"ttIf":{"arg":"shell.lopuPage.sidebarOpen","then":"true","else":"false"}}'));
	assert.ok(json.includes('"aria-label":{"ttIf":{"arg":"shell.lopuPage.sidebarOpen","then":"Hide conversations","else":"Show conversations"}}'));
	// The phone layout follows the shell's own mobile flag, the native page's breakpoint.
	assert.ok(json.includes('"ttIf":{"arg":"shell.mobile"'));
});

test('Lopu page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	// The chat once per layout (phone, then desktop), the conversations on desktop only.
	assert.deepEqual(slots, ['lopu-chat', 'lopu-conversations', 'lopu-chat']);
	assert.deepEqual([...new Set(slots)].sort(), [...LOPU_PAGE_SLOT_NAMES].sort());
	for (const name of LOPU_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of LOPU_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.lopuPage.has.${part}"`), `${part} is always shown`);
});

test('Lopu page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 8);
	for (const path of shellPaths) {
		assert.ok(path.startsWith('shell.lopuPage.') || path === 'shell.mobile', `${path} is not the page's own scope (shell.lopu is the navbar's button)`);
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		if (path === 'shell.mobile') continue;
		const example = path.split('.').slice(2).reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_LOPU_PAGE);
		assert.ok(example, `${path} is empty on the editor canvas`);
	}
});

test('Lopu page: the welcome text and the avatar are blocks a person can edit', () => {
	const texts: string[] = [];
	walk(root, (node) => {
		for (const child of node.children || []) if (typeof child === 'string' && child.trim()) texts.push(child);
	});
	for (const text of ['Thingtime · your AI', 'Lopu', 'Your assistant for building with Thingtime.', 'Meet Lopu', 'Conversations', 'Sign in to chat with Lopu', 'Create an account', '🦄'])
		assert.ok(texts.includes(text), `${text} is not its own text`);
	// The five things Lopu does are five separate lines.
	assert.equal(JSON.stringify(root).split('"className":"ttlp-point"').length - 1, 5);
});

test('Lopu page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of LOPU_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('-webkit-line-clamp'), 'the status line clamp lost');
});

test('Lopu page: every attribute it writes and every selector it relies on survives the render policy', () => {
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
