import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { DEFAULT_SHELL_SCOPE } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeDrawerComponent } from './drawerComponent';
import { thingtimeComponentKey } from './navComponents';

// What a person can do in the native drawer body (Nav/Drawer/DrawerContent.tsx).
// The Builder drawer must offer the same set, so switching interface loses nothing.
const NATIVE_COMMANDS = ['home.open', 'search.open', 'drawer.open-item', 'drawer.select', 'drawer.group.toggle', 'drawer.more.toggle', 'account.open', 'page-builder.toggle', 'settings.open'];
const NATIVE_SLOTS = ['drawer-status', 'drawer-custom-top', 'drawer-custom-level', 'drawer-editor', 'account-avatar'];

const root = thingtimeDrawerComponent.render as Record<string, any>;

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

test('drawer: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeDrawerComponent.key, 'drawer');
	assert.equal(thingtimeComponentKey(thingtimeDrawerComponent.key), 'app-thingtime-drawer');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		// A refused declaration is dropped silently, so count what survived.
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
	assert.ok(componentStyleRules(root.props.rules, 'scope', undefined, root.props.keyframes).includes('@keyframes tt-scope-spin'));
});

test('drawer: offers every native drawer command, each on a named control', () => {
	const commands = new Set<string>();
	walk(root, (node) => {
		if (node.ttAction !== '$ui') return;
		assert.equal(node.ttActionInputs.op, 'command');
		assert.ok(['a', 'button'].includes(node.tag), `${node.tag} cannot carry a command`);
		// A link keeps a real href, so opening it in a new tab still works.
		if (node.tag === 'a') assert.ok(node.props.href);
		assert.ok(node.props['aria-label'] || textOf(node).trim(), `${node.ttActionInputs.name} needs an accessible name`);
		commands.add(node.ttActionInputs.name);
	});
	assert.deepEqual([...commands].sort(), [...NATIVE_COMMANDS].sort());
	for (const name of [...commands, 'drawer.reorder']) assert.ok((SHELL_COMMANDS as readonly string[]).includes(name), `${name} is not a shell command`);
});

test('drawer: the three native lists can be reordered, groups only from their header', () => {
	const lists: Record<string, any>[] = [];
	walk(root, (node) => { if (node.ttReorder) lists.push(node); });
	assert.deepEqual(lists.map((node) => node.ttReorder.inputs.list).sort(), ['items', 'sections', 'top']);
	for (const node of lists) {
		assert.equal(node.ttReorder.action, '$ui');
		assert.equal(node.ttReorder.inputs.op, 'command');
		assert.equal(node.ttReorder.inputs.name, 'drawer.reorder');
		// Reordering needs keyed rows.
		const each = node.children.find((child: any) => child?.ttEach);
		assert.ok(each?.ttEach.keyField, 'a reorderable list needs a keyed ttEach');
	}
	const sections = lists.find((node) => node.ttReorder.inputs.list === 'sections')!;
	// A class, not a data attribute: the render policy drops unknown data-* names.
	assert.equal(sections.ttReorder.handle, '.ttd-group');
	assert.ok(JSON.stringify(sections).includes('"className":"ttd-group"'));
	assert.equal(lists.find((node) => node.ttReorder.inputs.list === 'items')!.ttReorder.inputs.group, '{item.key}');
});

test('drawer: native pieces are shell slots, and the account picture has a fallback', () => {
	const slots: Record<string, any>[] = [];
	walk(root, (node) => { if (node.props?.['data-user-shell-slot']) slots.push(node); });
	// Icons are slots too, so the theme's icon style applies; each names its icon and size.
	const icons = slots.filter((node) => node.props['data-user-shell-slot'] === 'icon');
	assert.equal(icons.length, 4);
	for (const node of icons) {
		assert.ok(node.props['data-user-icon'] && Number(node.props['data-user-icon-size']) > 0);
		assert.ok(textOf(node), 'an icon slot needs a fallback');
	}
	assert.deepEqual(slots.filter((node) => !icons.includes(node)).map((node) => node.props['data-user-shell-slot']).sort(), [...NATIVE_SLOTS].sort());
	const avatar = slots.find((node) => node.props['data-user-shell-slot'] === 'account-avatar')!;
	assert.equal(textOf(avatar), '{shell.account.initial}');
});

test('drawer: every shell value it reads has a default outside the app', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		for (const wrapper of ['ttIf', 'ttEach']) if (typeof node[wrapper]?.arg === 'string') paths.add(node[wrapper].arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length > 8);
	for (const path of shellPaths) {
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
	}
});

test('drawer: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	assert.ok(saved.includes('"data-tt-action":"$ui"'));
	assert.ok(saved.includes('drawer.reorder'), 'reordering must survive expansion');
	for (const slot of [...NATIVE_SLOTS, 'icon']) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
});

// The renderer drops any attribute its policy does not allow, without an
// error: a data-selected marker and a [data-...] drag handle were both lost
// this way and only showed up in the browser.
test('drawer: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children', 'viewBox', 'd', 'cx', 'cy', 'r', 'x', 'y', 'rx', 'width', 'height', 'fill', 'stroke', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	const selectors: string[] = root.props.rules.map((rule: { selector: string }) => rule.selector);
	walk(root, (node) => {
		if (typeof node.ttReorder?.handle === 'string') selectors.push(node.ttReorder.handle);
	});
	// Set by the renderer itself while a row is dragged, never authored.
	const runtime = ['data-tt-reorder-dragging', 'data-tt-row'];
	for (const selector of selectors)
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(runtime.includes(match[1]) || allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
