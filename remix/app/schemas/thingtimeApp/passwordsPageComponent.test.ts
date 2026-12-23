import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { PASSWORDS_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_PASSWORDS, PASSWORDS_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimePasswordsPageComponent } from './passwordsPageComponent';

const root = thingtimePasswordsPageComponent.render as Record<string, any>;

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

test('passwords page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimePasswordsPageComponent.key), 'app-thingtime-passwords');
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
// reached it would restyle the password manager's own controls.
test('passwords page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(','))
			assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttpw-[a-z0-9-]+/, `${rule.selector} can match native content`);
});

// The parts carry their own controls, so the page itself can do nothing.
test('passwords page: it holds no command, Action, link, form control or script', () => {
	walk(root, (node) => {
		assert.equal(node.ttAction, undefined);
		if (typeof node.tag === 'string') assert.ok(['tt-style', 'div', 'p'].includes(node.tag), `<${node.tag}> is not layout`);
	});
	assert.doesNotMatch(JSON.stringify(root), /ttAction|data-tt-action|href|onclick/i);
});

// A slot that appears twice, or in two branches, would move its native part and
// remount it, which drops what the person is typing.
test('passwords page: every region is one slot, in page order, gated on its own part and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		assert.ok(!node.ttIf || node.ttIf.else === undefined, 'no part of this page has two versions');
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual(slots, [...PASSWORDS_PAGE_SLOT_NAMES]);
	for (const name of PASSWORDS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of PASSWORDS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.passwords.has.${part}"`), `${part} is always shown`);
});

test('passwords page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	assert.ok(paths.size >= PASSWORDS_PAGE_PARTS.length + 3);
	for (const path of paths) {
		assert.ok(path.startsWith('shell.passwords.'), `${path} is not the page's own scope`);
		const read = (scope: unknown, keys: string[]) => keys.reduce<any>((current, key) => current?.[key], scope);
		assert.notEqual(read(DEFAULT_SHELL_SCOPE, path.split('.').slice(1)), undefined, `${path} has no default`);
		assert.ok(read(EXAMPLE_SHELL_PASSWORDS, path.split('.').slice(2)), `${path} is empty on the editor canvas`);
	}
});

test('passwords page: the notice, the error and the entry card are blocks a person can edit', () => {
	const texts: string[] = [];
	walk(root, (node) => {
		for (const child of node.children || []) if (typeof child === 'string' && child.trim()) texts.push(child);
	});
	for (const text of ['Password encryption needs deployment configuration before you can save entries.', '{shell.passwords.error}']) assert.ok(texts.includes(text), `${text} is not its own text`);
	const alerts: unknown[] = [];
	walk(root, (node) => {
		if (node.props?.role === 'alert') alerts.push(textOf(node));
	});
	assert.deepEqual(alerts, ['{shell.passwords.error}']);
});

test('passwords page: expands into editable blocks that pass the page gate and keep every slot', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const slot of PASSWORDS_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-view":"{shell.passwords.view}"'), 'the column layout lost');
	assert.ok(saved.includes('grid-template-areas'), 'the columns lost');
});

test('passwords page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children ?? root.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'title'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
