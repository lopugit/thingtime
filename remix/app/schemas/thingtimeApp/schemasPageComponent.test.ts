import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { SCHEMAS_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_SCHEMAS_PAGE, SCHEMAS_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeSchemasPageComponent } from './schemasPageComponent';

// What a person can do on the native schemas page (Schemas/SchemasBrowsePage.tsx)
// outside its native parts: search, switch the view, sort, show all, mine or
// the library, open the Schema builder, open the reference docs and load more.
const NATIVE_COMMANDS = ['schemas.submit', 'schemas.view', 'schemas.sort', 'schemas.show', 'schemas.create', 'schemas.docs', 'schemas.more'];

const root = thingtimeSchemasPageComponent.render as Record<string, any>;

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

test('Schemas page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeSchemasPageComponent.key), 'app-thingtime-schemas');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the query box, the Schema builder and each card) and
// draws inside the template's DOM, so a rule that reached it would restyle the
// native parts.
test('Schemas page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(',')) assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttsc-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Schemas page: offers every native command, each on a named button or link', () => {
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
	assert.deepEqual(commands.get('schemas.view'), [{ view: 'feed' }, { view: 'grid' }, { view: 'columns' }]);
	assert.deepEqual(commands.get('schemas.sort'), [{ sort: 'newest' }, { sort: 'popular' }, { sort: 'oldest' }]);
	assert.deepEqual(commands.get('schemas.show'), [{ show: 'all' }, { show: 'mine' }, { show: 'library' }]);
});

test('Schemas page: the pills, Create a Schema and the busy buttons show their state', () => {
	const json = JSON.stringify(root);
	for (const arg of ['view.feed', 'view.grid', 'view.columns', 'sort.newest', 'sort.popular', 'sort.oldest', 'show.all', 'show.mine', 'show.library'])
		assert.ok(json.includes(`"aria-pressed":{"ttIf":{"arg":"shell.schemasPage.${arg}","then":"true","else":"false"}}`), `${arg} has no pressed state`);
	assert.ok(json.includes('"aria-expanded":{"ttIf":{"arg":"shell.schemasPage.creating","then":"true","else":"false"}}'));
	for (const busy of ['shell.schemasPage.busy', 'shell.schemasPage.loading']) assert.ok(json.includes(`"arg":"${busy}"`), `${busy} has no busy state`);
	// Mine and Library need an account, like native.
	assert.ok(json.includes('"arg":"shell.schemasPage.signedIn"'));
	// The feed is 760px wide; the grid and columns 1180px.
	assert.ok(json.includes('"data-user-view":"{shell.schemasPage.view.name}"'));
	assert.ok(root.props.rules.some((rule: { selector: string; declarations: Record<string, string> }) => rule.selector === '.ttsc-column[data-user-view="feed"]' && rule.declarations['max-width'] === '760px'));
});

test('Schemas page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
		if (name === 'schemas-card') assert.equal(node.props['data-user-shell-key'], '{item.id}', 'each card is keyed by its schema');
	});
	// The card once per layout: feed, grid and columns.
	assert.deepEqual(slots, ['schemas-query', 'schemas-builder', 'schemas-card', 'schemas-card', 'schemas-card', 'schemas-sentinel']);
	assert.deepEqual([...new Set(slots)].sort(), [...SCHEMAS_PAGE_SLOT_NAMES].sort());
	for (const name of SCHEMAS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of SCHEMAS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.schemasPage.has.${part}"`), `${part} is always shown`);
	assert.equal(json.split('"arg":"shell.schemasPage.cards","keyField":"id"').length - 1, 3);
});

test('Schemas page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
		if (typeof node.ttEach?.arg === 'string') paths.add(node.ttEach.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 20);
	for (const path of shellPaths) {
		assert.ok(path.startsWith('shell.schemasPage.'), `${path} is not the page's own scope`);
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
	}
	// The canvas draws the signed-in page with the builder open, cards, the empty card and Load more.
	for (const path of ['signedIn', 'creating', 'count', 'cards', 'empty.visible', 'empty.text', 'more.visible', 'view.feed', 'sort.newest', 'show.all', ...SCHEMAS_PAGE_PARTS.map((part) => `has.${part}`)])
		assert.ok(path.split('.').reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_SCHEMAS_PAGE), `${path} is empty on the editor canvas`);
});

test('Schemas page: the title, labels and button texts are blocks a person can edit', () => {
	const texts: string[] = [];
	walk(root, (node) => {
		for (const child of node.children || []) if (typeof child === 'string' && child.trim()) texts.push(child.trim());
	});
	for (const text of ['Schemas', 'shapes for every thing — browse, fork, build your own', 'Reference docs', 'Search', 'view', 'Feed', 'Grid', 'Columns', 'sort', 'Newest', 'Popular', 'Oldest', 'show', 'All', 'Mine', 'Library', 'Create a Schema', 'Load more'])
		assert.ok(texts.includes(text), `${text} is not its own text`);
});

test('Schemas page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of SCHEMAS_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-view"'), 'the view attribute lost');
	assert.ok(saved.includes('column-count'), 'the columns view lost');
});

test('Schemas page: every attribute it writes and every selector it relies on survives the render policy', () => {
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
