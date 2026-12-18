import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { SEARCH_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_SEARCH_PAGE, SEARCH_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeSearchPageComponent } from './searchPageComponent';

// What a person can do on the native search page (Search/SearchPage.tsx)
// outside its native parts: search, add a filter, open the schema browser,
// clear the filters, sort and pick schemas, load more schemas, open /schemas,
// switch the result view and load more results.
const NATIVE_COMMANDS = ['search.submit', 'search.add-filter', 'search.schemas', 'search.clear', 'search.schema-sort', 'search.schema', 'search.schemas-more', 'search.open-schemas', 'search.view', 'search.more'];

const root = thingtimeSearchPageComponent.render as Record<string, any>;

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

test('Search page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeSearchPageComponent.key), 'app-thingtime-search');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the query box, the menus, the filter rows and each
// card) and draws inside the template's DOM, so a rule that reached it would
// restyle the native parts.
test('Search page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(',')) assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttse-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Search page: offers every native command, each on a named button or link', () => {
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
	assert.deepEqual(commands.get('search.schema-sort'), [{ sort: 'newest' }, { sort: 'popular' }]);
	assert.deepEqual(commands.get('search.schema'), [{ key: '{item.key}' }]);
	assert.deepEqual(commands.get('search.view'), [{ view: 'standard' }, { view: 'data' }]);
});

test('Search page: the toggles, pills and busy buttons show their state', () => {
	const json = JSON.stringify(root);
	for (const arg of ['shell.searchPage.schemasOpen', 'shell.searchPage.schemaSort.recent', 'shell.searchPage.schemaSort.popular', 'item.active', 'shell.searchPage.view.standard', 'shell.searchPage.view.data'])
		assert.ok(json.includes(`"aria-pressed":{"ttIf":{"arg":"${arg}","then":"true","else":"false"}}`), `${arg} has no pressed state`);
	for (const busy of ['shell.searchPage.busy', 'shell.searchPage.schemasMore.busy']) assert.ok(json.includes(`"arg":"${busy}"`), `${busy} has no busy state`);
});

test('Search page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual([...slots].sort(), [...SEARCH_PAGE_SLOT_NAMES].sort());
	for (const name of SEARCH_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of SEARCH_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.searchPage.has.${part}"`), `${part} is always shown`);
	// One card per subspace, person and result, keyed by its id.
	for (const list of ['shell.searchPage.subspaces.rows', 'shell.searchPage.people.rows', 'shell.searchPage.results']) assert.ok(json.includes(`"ttEach":{"arg":"${list}","keyField":"id"`), `${list} is not keyed`);
	assert.equal(json.split('"data-user-shell-key":"{item.id}"').length - 1, 3);
});

// States the example leaves off so the editor shows each control's usual look.
const OFF_IN_EXAMPLE = new Set(['busy', 'schemaSort.popular', 'view.data', 'schemasMore.busy']);

test('Search page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
		if (typeof node.ttEach?.arg === 'string') paths.add(node.ttEach.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 20);
	for (const path of shellPaths) {
		assert.ok(path.startsWith('shell.searchPage.'), `${path} is not the page's own scope`);
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		const rest = path.split('.').slice(2);
		if (OFF_IN_EXAMPLE.has(rest.join('.'))) continue;
		const example = rest.reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_SEARCH_PAGE);
		assert.ok(Array.isArray(example) ? example.length : example, `${path} is empty on the editor canvas`);
	}
});

test('Search page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of SEARCH_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-shell-key":"{item.id}"'), 'the card key lost');
});

// Chakra merges its own solid hover (bg ttInk.600) with the theme's dimming, so a
// dark button shows the theme's text colour while hovered and pressed.
test('Search page: dark buttons hover and press like native', () => {
	const rules = root.props.rules as { selector: string; declarations: Record<string, string> }[];
	const dark = rules.filter((rule) => /^\.ttse-(toggle|pill)\[aria-pressed="true"\]:(hover|active)$/.test(rule.selector));
	assert.equal(dark.length, 4);
	for (const rule of dark) assert.equal(rule.declarations.background, 'var(--tt-text, #5a5a66)', rule.selector);
});

// Native's icon is a bare flex item beside the full-width query box, so it gives
// up width (about 16px at 1280, 13px at 360). Wrapped, it kept 18px and moved
// the query text 2-5px right.
test('Search page: the query icon is the field\'s own flex item, like native', () => {
	let field: Record<string, any> | undefined;
	walk(root, (node) => {
		if (node.props?.className === 'ttse-field') field = node;
	});
	assert.ok(field, 'no query field');
	const first = field!.children[0];
	assert.equal(first.tag, 'svg');
	assert.match(first.props.className, /\bttse-field-icon\b/);
});

test('Search page: every attribute it writes and every selector it relies on survives the render policy', () => {
	walk(root.props.children, (node) => {
		if (typeof node.tag !== 'string' || !node.props) return;
		for (const name of Object.keys(node.props)) {
			if (['className', 'style', 'children'].includes(name)) continue;
			assert.ok(allowsAuthoredHtmlAttribute(name, node.tag), `<${node.tag}> ${name} is dropped at render`);
		}
	});
	for (const { selector } of root.props.rules as { selector: string }[])
		for (const match of selector.matchAll(/\[([a-zA-Z-]+)/g)) assert.ok(allowsAuthoredHtmlAttribute(match[1]), `${selector} matches on ${match[1]}, which is dropped at render`);
});
