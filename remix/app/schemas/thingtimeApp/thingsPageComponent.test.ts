import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { SHELL_SLOT_NAMES, THINGS_PAGE_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_THINGS, THINGS_PAGE_PARTS } from '../../components/Shell/shellScope';
import { THINGS_KIND_FILTERS } from '../../components/Things/thingsCore';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeThingsPageComponent } from './thingsPageComponent';

// What a person can do on the native Things library (Things/ThingsPage.tsx)
// outside its native parts. The Builder page must offer the same set.
const NATIVE_COMMANDS = [
	'things.archive.toggle',
	'things.import',
	'things.paste',
	'things.download',
	'things.download.folder',
	'things.view',
	'things.display',
	'things.kind',
	'things.clipboard.clear',
	'things.selection',
	'things.more',
	'things.go'
];

const root = thingtimeThingsPageComponent.render as Record<string, any>;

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

test('Things page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeThingsPageComponent.key), 'app-thingtime-things');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native and draws inside the template's DOM, so a rule that
// reached it (a bare descendant or tag selector) would restyle the native views.
test('Things page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.tt[kn]-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Things page: offers every native command, each on a named control, with only the native choices', () => {
	const commands = new Set<string>();
	const inputs: Record<string, Set<string>> = { go: new Set(), view: new Set(), display: new Set(), selection: new Set() };
	walk(root, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		assert.ok(['a', 'button'].includes(node.tag), `${node.tag} cannot carry a command`);
		// A link keeps a real href, so opening it in a new tab still works.
		if (node.tag === 'a') assert.ok(node.props.href);
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		const name: string = node.ttActionInputs.name;
		commands.add(name);
		if (name === 'things.go') inputs.go.add(node.ttActionInputs.to);
		if (name === 'things.view') inputs.view.add(node.ttActionInputs.view);
		if (name === 'things.display') inputs.display.add(node.ttActionInputs.mode);
		if (name === 'things.selection') inputs.selection.add(node.ttActionInputs.action);
		if (name === 'things.kind') assert.equal(node.ttActionInputs.id, '{item.id}');
	});
	assert.deepEqual([...commands].sort(), [...NATIVE_COMMANDS].sort());
	assert.deepEqual([...inputs.go].sort(), ['files', 'mail']);
	assert.deepEqual([...inputs.view].sort(), ['columns', 'grid', 'list']);
	assert.deepEqual([...inputs.display].sort(), ['name', 'preview']);
	assert.deepEqual([...inputs.selection].sort(), ['clear', 'copy', 'cut', 'delete', 'move', 'share']);
	for (const name of commands) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
});

test('Things page: every native part is a slot shown only when it has content', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		if (node.props?.['data-user-shell-slot']) slots.push(node.props['data-user-shell-slot']);
	});
	assert.deepEqual([...slots].sort(), [...THINGS_PAGE_SLOT_NAMES].sort());
	for (const name of THINGS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	// One `has` flag per part, and every slot sits under its flag.
	assert.equal(THINGS_PAGE_PARTS.length, THINGS_PAGE_SLOT_NAMES.length);
	const json = JSON.stringify(root);
	for (const part of THINGS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.things.has.${part}"`), `${part} is always shown`);
});

test('Things page: the kind pills are one repeated block over shell.things.kinds, and the background area is marked', () => {
	const each: Record<string, any>[] = [];
	const backgrounds: Record<string, any>[] = [];
	walk(root, (node) => {
		if (node.ttEach) each.push(node.ttEach);
		if (node.props?.['data-user-things-background']) backgrounds.push(node);
	});
	assert.deepEqual(
		each.map((entry) => entry.arg),
		['shell.things.kinds']
	);
	assert.equal(each[0].keyField, 'id');
	// The slots that sit in the page's empty space: pinned Things and the Things themselves.
	assert.equal(backgrounds.length, 1);
	const inside = JSON.stringify(backgrounds[0]);
	for (const name of ['things-pinned', 'things-content']) assert.ok(inside.includes(`"data-user-shell-slot":"${name}"`), `${name} is outside the background area`);
	assert.ok(!inside.includes('"data-user-shell-slot":"things-tree"'), 'the folder tree is not background');
});

test('Things page: every shell value it reads has a default outside the app, and the editor example shows every control', () => {
	const paths = new Set<string>();
	// Which pill is chosen: one of each set is off on any page.
	const choices = new Set<string>();
	walk(root, (node) => {
		for (const wrapper of ['ttIf', 'ttEach']) if (typeof node[wrapper]?.arg === 'string') paths.add(node[wrapper].arg);
		if (typeof node.props?.['aria-pressed']?.ttIf?.arg === 'string') choices.add(node.props['aria-pressed'].ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length > 20);
	for (const path of shellPaths) {
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		// Every message and control is on the editor's canvas to select; only
		// the native parts (has.*) wait for real data.
		if (choices.has(path) || path.startsWith('shell.things.has.')) continue;
		const example = path.split('.').slice(2).reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_THINGS);
		assert.ok(Array.isArray(example) ? example.length : example, `${path} is empty on the editor canvas`);
	}
	// The editor example's kinds are real kind filters.
	for (const kind of EXAMPLE_SHELL_THINGS.kinds) assert.ok(THINGS_KIND_FILTERS.some((filter) => filter.id === kind.id));
});

test('Things page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of THINGS_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('shell.things.kinds'), 'the kind pills lost their list');
});

test('Things page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'viewBox', 'd', 'x', 'y', 'rx', 'ry', 'cx', 'cy', 'r', 'width', 'height', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin', 'title'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
