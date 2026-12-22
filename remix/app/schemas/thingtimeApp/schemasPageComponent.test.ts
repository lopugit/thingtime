import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { resolveTemplate } from '../../components/ComponentsLibrary/componentTemplate';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { LEGACY_ROW_SLOT_NAMES, SCHEMAS_PAGE_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_SCHEMAS_PAGE, SCHEMAS_PAGE_PARTS } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { thingtimeComponentKey } from './navComponents';
import { thingtimeSchemasPageComponent } from './schemasPageComponent';

// What a person can do on the native schemas page (Schemas/SchemasBrowsePage.tsx)
// outside its native parts: search, switch the view, sort, show all, mine or
// the library, open the Schema builder, open the reference docs, load more,
// and on each card open the schema's page, show every field, create a thing
// and search things of that kind.
const CARD_COMMANDS = ['schemas.open', 'schemas.fields', 'schemas.create-thing', 'schemas.search-things'];
const NATIVE_COMMANDS = ['schemas.submit', 'schemas.view', 'schemas.sort', 'schemas.show', 'schemas.create', 'schemas.docs', 'schemas.more', ...CARD_COMMANDS];
// Each card's live parts, keyed by the card.
const CARD_SLOTS = ['schemas-card-sample', 'schemas-card-reactions', 'schemas-card-library', 'schemas-card-fork'];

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
	if (node && typeof node === 'object') {
		const { children, ttIf } = node as Record<string, any>;
		return ttIf ? textOf(ttIf.then) : textOf(children);
	}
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

// A flex column measures every card again whenever a step of the list adds one.
test('Schemas page: the card list is a plain block, spaced by margins in the feed', () => {
	const rule = (selector: string) => root.props.rules.find((entry: { selector: string }) => entry.selector === selector)?.declarations;
	assert.equal(rule('.ttsc-cards').display, 'block');
	assert.equal(rule('.ttsc-cards[data-user-view="feed"] .ttsc-card + .ttsc-card')['margin-top'], '12px');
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
		// A card's top part opens the schema's page like native's linked region;
		// its title link inside is the keyboard path.
		else if (node.tag === 'div') {
			assert.equal(node.props.className, 'ttsc-region');
			assert.equal(node.ttActionInputs.name, 'schemas.open');
		} else {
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
	// Every card command names its card.
	for (const name of CARD_COMMANDS) for (const inputs of commands.get(name) || []) assert.deepEqual(inputs, { id: '{item.id}' }, `${name} does not name its card`);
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
		if (CARD_SLOTS.includes(name)) assert.equal(node.props['data-user-shell-key'], '{item.id}', `${name} is not keyed by its card`);
	});
	assert.deepEqual(slots, ['schemas-query', 'schemas-builder', ...CARD_SLOTS, 'schemas-sentinel']);
	assert.deepEqual([...new Set(slots)].sort(), [...SCHEMAS_PAGE_SLOT_NAMES].sort());
	for (const name of SCHEMAS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of SCHEMAS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.schemasPage.has.${part}"`), `${part} is always shown`);
	// One card template, keyed by its schema.
	assert.equal(json.split('"arg":"shell.schemasPage.cards","keyField":"id"').length - 1, 1);
	// The whole-card slot stays only for pages saved before the row template.
	assert.ok(!json.includes('"data-user-shell-slot":"schemas-card"'));
	assert.ok((LEGACY_ROW_SLOT_NAMES as readonly string[]).includes('schemas-card'));
	assert.ok(!(SCHEMAS_PAGE_SLOT_NAMES as readonly string[]).includes('schemas-card'));
});

const cardTemplate = (): Record<string, any> => {
	let found: Record<string, any> | null = null;
	walk(root, (node) => {
		if (node.ttEach?.arg === 'shell.schemasPage.cards') found = node.ttEach;
	});
	assert.ok(found, 'no card template');
	return found;
};

test('Schemas page: each card is a row template that draws every field as its own block', () => {
	const each = cardTemplate();
	assert.equal(each.keyField, 'id');
	assert.equal(each.node.props.className, 'ttsc-card');
	// No opaque block: the card holds its fields, and only the live parts are slots.
	const json = JSON.stringify(each.node);
	const [example, platform] = EXAMPLE_SHELL_SCHEMAS_PAGE.cards;
	for (const field of Object.keys(example)) assert.ok(json.includes(`{item.${field}`) || json.includes(`"arg":"item.${field}`), `${field} is not drawn`);
	for (const field of ['via', 'thingtime', 'target', 'crystal']) assert.ok(json.includes(`{item.create.${field}}`) || json.includes(`"arg":"item.create.${field}"`), `create.${field} is not drawn`);
	// The inherited schemas, the field chips and the stamped fields are lists of their own, keyed.
	for (const [arg, keyField] of [['item.inherits', 'id'], ['item.fields', 'path'], ['item.adds', 'name']]) assert.ok(json.includes(`"ttEach":{"arg":"${arg}","keyField":"${keyField}"`), `${arg} is not a keyed list`);
	for (const field of ['title', 'summary', 'path', 'type', 'required', 'system', 'description', 'name']) assert.ok(json.includes(`{item.${field}}`) || json.includes(`"arg":"item.${field}"`), `${field} is not drawn`);
	// The title and Docs are real links.
	assert.ok(json.includes('"tag":"a","props":{"href":"{item.href}"'));
	assert.ok(json.includes('"tag":"a","props":{"href":"{item.docsHref}"'));
	// The editor example shows every row: a community fork with its byline, uses,
	// required and more fields, and a platform schema made through its own route with Docs.
	assert.ok(example.community && example.forked && example.uses && example.author && example.authorDetail && example.description && example.fieldsMore.visible && example.searchable);
	assert.ok(example.fields.some((field) => field.required) && platform.fields.some((field) => field.system));
	assert.ok(platform.platform && platform.docsHref && platform.create.via && !example.create.via && !platform.author);
	assert.ok(example.creatable && example.inherits.length && example.adds.length);
});

test('Schemas page: each card control and live part names its own card, and the rows follow the fields', () => {
	const drawn = resolveTemplate(root, { shell: { schemasPage: EXAMPLE_SHELL_SCHEMAS_PAGE } });
	const controls: { name: string; inputs: Record<string, unknown> }[] = [];
	const slots: string[] = [];
	const texts: string[] = [];
	walk(drawn, (node) => {
		const inputs = node.props?.['data-tt-action-inputs'];
		if (typeof inputs === 'string') {
			const { op: _op, name, ...rest } = JSON.parse(inputs);
			if (CARD_COMMANDS.includes(name)) controls.push({ name, inputs: rest });
		}
		if (node.props?.['data-user-shell-key']) slots.push(`${node.props['data-user-shell-slot']}:${node.props['data-user-shell-key']}`);
	});
	walk(drawn, (node) => {
		if (Array.isArray(node.children) && node.children.every((child: unknown) => typeof child === 'string')) texts.push(node.children.join(''));
	});
	const [first, second] = EXAMPLE_SHELL_SCHEMAS_PAGE.cards;
	const of = (name: string) => controls.filter((control) => control.name === name).map(({ inputs }) => inputs);
	// The top part and the title link open the schema's page; "+N more" only past 8 fields.
	assert.deepEqual(of('schemas.open'), [{ id: first.id }, { id: first.id }, { id: second.id }, { id: second.id }]);
	assert.deepEqual(of('schemas.fields'), [{ id: first.id }]);
	for (const name of ['schemas.create-thing', 'schemas.search-things']) assert.deepEqual(of(name), [{ id: first.id }, { id: second.id }]);
	// The reactions and Add to library only on community cards.
	assert.deepEqual(slots, [
		...['sample', 'reactions', 'library', 'fork'].map((part) => `schemas-card-${part}:${first.id}`),
		...['sample', 'fork'].map((part) => `schemas-card-${part}:${second.id}`)
	]);
	// The text splits like native's and keeps its literal braces.
	for (const text of ['3 things use this', 'Ada · guest · 5m', 'thingtime: ["data"]', `crystal: { ${first.create.crystal} }`, 'acl?', `via ${second.create.via}`, 'text *', 'number ⚙', '+6 more', 'shareId: id'])
		assert.ok(texts.includes(text), `${text} is not drawn`);
	// A platform schema has no byline and no shape chips when it is made through its own route.
	assert.ok(!texts.some((text) => text.startsWith('thingtime: ["file"]')));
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
	for (const path of ['signedIn', 'creating', 'count', 'cards', 'cards.0.title', 'cards.1.docsHref', 'empty.visible', 'empty.text', 'more.visible', 'view.feed', 'sort.newest', 'show.all', ...SCHEMAS_PAGE_PARTS.map((part) => `has.${part}`)])
		assert.ok(path.split('.').reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_SCHEMAS_PAGE), `${path} is empty on the editor canvas`);
});

test('Schemas page: the title, labels and button texts are blocks a person can edit', () => {
	const texts: string[] = [];
	walk(root, (node) => {
		for (const child of node.children || []) if (typeof child === 'string' && child.trim()) texts.push(child.trim());
	});
	for (const text of ['Schemas', 'shapes for every thing — browse, fork, build your own', 'Reference docs', 'Search', 'view', 'Feed', 'Grid', 'Columns', 'sort', 'Newest', 'Popular', 'Oldest', 'show', 'All', 'Mine', 'Library', 'Create a Schema', 'Load more', 'inherits', 'fields', 'on create', 'thingtime adds', 'forked', 'Create a thing', 'Search things', 'Docs'])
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
	assert.ok(saved.includes('"data-user-shell-key":"{item.id}"'), 'the card key lost');
	for (const field of ['{item.href}', '{item.docsHref}', '{item.path}', '{item.create.crystal}']) assert.ok(saved.includes(field), `${field} lost`);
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
