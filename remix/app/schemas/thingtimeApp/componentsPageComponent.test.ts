import assert from 'node:assert/strict';
import test from 'node:test';
import { componentStyleRules } from '../../components/Builder/componentStyleRules';
import { templateToBlocks } from '../../components/Builder/templateBlocks';
import { COMPONENT_LIBRARY_LABELS } from '../../components/ComponentsLibrary/componentBrowseTypes';
import { allowsAuthoredHtmlAttribute } from '../../components/Kinds/htmlRenderPolicy';
import { SHELL_COMMANDS } from '../../components/Shell/shellCommands';
import { resolveTemplate } from '../../components/ComponentsLibrary/componentTemplate';
import { COMPONENTS_PAGE_SLOT_NAMES, LEGACY_ROW_SLOT_NAMES, SHELL_SLOT_NAMES } from '../../components/Shell/shellContext';
import { COMPONENTS_PAGE_LIBRARIES, COMPONENTS_PAGE_PARTS, COMPONENTS_PAGE_SCOPES, COMPONENTS_PAGE_SORTS, COMPONENTS_PAGE_VIEWS, DEFAULT_SHELL_SCOPE, EXAMPLE_SHELL_COMPONENTS_PAGE } from '../../components/Shell/shellScope';
import { sanitizeWebpageBlocks } from '../registry';
import { COMPONENTS_PAGE_LIBRARY_PILLS, thingtimeComponentsPageComponent } from './componentsPageComponent';
import { thingtimeComponentKey } from './navComponents';

// What a person can do on the native Components library
// (ComponentsLibrary/ComponentsBrowsePage.tsx) outside its native parts: search,
// open /schemas, pick a library, a view, a sort and (signed in) a scope, load
// more, and on each card show a design, toggle a reaction, add it to the
// library and open the save-version panel.
const CARD_COMMANDS = ['components.design', 'components.react', 'components.library', 'components.version'];
const NATIVE_COMMANDS = ['components.submit', 'components.schemas', 'components.lib', 'components.view', 'components.sort', 'components.scope', 'components.more', ...CARD_COMMANDS];
// Each card's live parts, keyed by the card.
const CARD_SLOTS = ['components-card-preview', 'components-card-editor', 'components-card-react', 'components-card-save'];

const root = thingtimeComponentsPageComponent.render as Record<string, any>;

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

test('Components page: the root is one tt-style and every rule compiles in full', () => {
	assert.equal(thingtimeComponentKey(thingtimeComponentsPageComponent.key), 'app-thingtime-components');
	assert.equal(root.tag, 'tt-style');
	for (const rule of root.props.rules) {
		const css = componentStyleRules([rule], 'scope', undefined, root.props.keyframes);
		assert.ok(css, `rule dropped: ${rule.selector}`);
		const rest = css.slice(css.lastIndexOf(':where([data-tt-style="scope"])'));
		const body = rest.slice(rest.indexOf('{') + 1, rest.indexOf('}'));
		assert.equal(body.split(';').length, Object.keys(rule.declarations).length, `declaration dropped in ${rule.selector}: ${css}`);
	}
});

// Slot content is native (the importer, the query box and each card) and draws
// inside the template's DOM, so a rule that reached it would restyle it.
test('Components page: no rule reaches into native slot content', () => {
	for (const rule of root.props.rules as { selector: string }[])
		for (const part of rule.selector.split(',')) assert.match(part.trim().split(/\s+|>/).filter(Boolean).pop()!, /^\.ttco-[a-z-]+/, `${rule.selector} can match native content`);
});

test('Components page: offers every native command, each on a named button', () => {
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
	assert.deepEqual(commands.get('components.lib'), COMPONENTS_PAGE_LIBRARIES.map((lib) => ({ lib })));
	assert.deepEqual(commands.get('components.view'), COMPONENTS_PAGE_VIEWS.map((view) => ({ view })));
	assert.deepEqual(commands.get('components.sort'), COMPONENTS_PAGE_SORTS.map((sort) => ({ sort })));
	assert.deepEqual(commands.get('components.scope'), COMPONENTS_PAGE_SCOPES.map((scope) => ({ scope })));
});

test('Components page: each library pill has its own block, labelled like native', () => {
	assert.deepEqual(
		COMPONENTS_PAGE_LIBRARY_PILLS.map(([key]) => key),
		[...COMPONENTS_PAGE_LIBRARIES]
	);
	for (const [key, label] of COMPONENTS_PAGE_LIBRARY_PILLS) assert.equal(label, key === 'all' ? 'All' : COMPONENT_LIBRARY_LABELS[key] || key);
});

test('Components page: every pill shows whether it is chosen, and the busy buttons show their spinner', () => {
	const json = JSON.stringify(root);
	const groups: [string, readonly string[]][] = [
		['lib', COMPONENTS_PAGE_LIBRARIES],
		['view', COMPONENTS_PAGE_VIEWS],
		['sort', COMPONENTS_PAGE_SORTS],
		['scope', COMPONENTS_PAGE_SCOPES]
	];
	for (const [group, keys] of groups)
		for (const key of keys) assert.ok(json.includes(`"aria-pressed":{"ttIf":{"arg":"shell.componentsPage.${group}.${key}","then":"true","else":"false"}}`), `${group} ${key} has no pressed state`);
	for (const busy of ['shell.componentsPage.busy', 'shell.componentsPage.moreBusy']) assert.ok(json.includes(`"arg":"${busy}"`), `${busy} has no busy state`);
	// The All / Mine / Library pills need an account.
	assert.ok(json.includes('"arg":"shell.componentsPage.signedIn"'));
});

test('Components page: pills lighten on hover without dimming and dim only while pressed, like native', () => {
	const rule = (selector: string) => root.props.rules.find((entry: { selector: string }) => entry.selector === selector)?.declarations;
	// Native's pill _hover sets only the background, which replaces the theme's hover opacity.
	assert.equal(rule('.ttco-pill:hover')?.opacity, undefined);
	assert.equal(rule('.ttco-pill:active')?.opacity, '0.75');
	const order = root.props.rules.map((entry: { selector: string }) => entry.selector);
	assert.ok(order.indexOf('.ttco-pill[aria-pressed="true"]') > order.indexOf('.ttco-pill:hover'), 'a chosen pill keeps its ink background while hovered');
});

test('Components page: every native part is a slot, shown only when it has content, and labelled for the editor', () => {
	const slots: string[] = [];
	walk(root, (node) => {
		const name = node.props?.['data-user-shell-slot'];
		if (!name) return;
		slots.push(name);
		assert.ok(textOf(node).trim(), `${name} has no label in the editor`);
	});
	assert.deepEqual([...slots].sort(), [...COMPONENTS_PAGE_SLOT_NAMES].sort());
	for (const name of COMPONENTS_PAGE_SLOT_NAMES) assert.ok((SHELL_SLOT_NAMES as readonly string[]).includes(name));
	const json = JSON.stringify(root);
	for (const part of COMPONENTS_PAGE_PARTS) assert.ok(json.includes(`"arg":"shell.componentsPage.has.${part}"`), `${part} is always shown`);
	// One card per family, keyed by its key; its live parts are keyed by the card.
	assert.ok(json.includes('"ttEach":{"arg":"shell.componentsPage.cards","keyField":"id"'));
	assert.equal(json.split('"data-user-shell-key":"{item.id}"').length - 1, CARD_SLOTS.length);
	for (const name of CARD_SLOTS) assert.ok(json.includes(`"data-user-shell-slot":"${name}","data-user-shell-key":"{item.id}"`), `${name} is not keyed by its card`);
	// The whole-card slot stays only for pages saved before the row template.
	assert.ok(!json.includes('"data-user-shell-slot":"components-card"'));
	assert.ok((LEGACY_ROW_SLOT_NAMES as readonly string[]).includes('components-card'));
	assert.ok(!(COMPONENTS_PAGE_SLOT_NAMES as readonly string[]).includes('components-card'));
});

const cardTemplate = (): Record<string, any> => {
	let found: Record<string, any> | null = null;
	walk(root, (node) => {
		if (node.ttEach?.arg === 'shell.componentsPage.cards') found = node.ttEach;
	});
	assert.ok(found, 'no card template');
	return found;
};

test('Components page: each card is a row template that draws every field as its own block', () => {
	const each = cardTemplate();
	assert.equal(each.keyField, 'id');
	assert.equal(each.node.props.className, 'ttco-card');
	// No opaque block: the card holds its fields, and only the live parts are slots.
	const json = JSON.stringify(each.node);
	const [example] = EXAMPLE_SHELL_COMPONENTS_PAGE.cards;
	for (const field of Object.keys(example)) assert.ok(json.includes(`{item.${field}`) || json.includes(`"arg":"item.${field}`), `${field} is not drawn`);
	// The designs and reactions are lists of their own, keyed, each naming its card.
	for (const [arg, keyField] of [['item.designs.items', 'id'], ['item.reactions', 'token'], ['item.tags', 'tag']]) assert.ok(json.includes(`"ttEach":{"arg":"${arg}","keyField":"${keyField}"`), `${arg} is not a keyed list`);
	for (const field of ['card', 'id', 'label', 'active']) assert.ok(json.includes(`{item.${field}}`) || json.includes(`"arg":"item.${field}"`), `design ${field} is not drawn`);
	for (const field of ['token', 'count', 'mine', 'tag', 'attribution']) assert.ok(json.includes(`{item.${field}}`) || json.includes(`"arg":"item.${field}"`), `${field} is not drawn`);
	// The title and Docs are real links.
	assert.ok(json.includes('"tag":"a","props":{"href":"{item.href}"'));
	assert.ok(json.includes('"tag":"a","props":{"href":"{item.docsHref}"'));
	// The editor example shows every row: designs, reactions (one the viewer's), tags with attribution, both badges and the save panel.
	assert.ok(example.designs.visible && example.designs.items.some((design) => design.active) && example.designs.items.some((design) => !design.active));
	assert.ok(example.reactions.some((reaction) => reaction.mine) && example.reactions.some((reaction) => !reaction.mine));
	assert.ok(example.tags.some((tag) => tag.attribution) && example.tags.some((tag) => !tag.attribution));
	assert.ok(example.version && example.versions && example.description && example.versionOpen);
	assert.ok(EXAMPLE_SHELL_COMPONENTS_PAGE.cards.some((card) => card.saved) && EXAMPLE_SHELL_COMPONENTS_PAGE.cards.some((card) => !card.saved));
});

test('Components page: each card control sends its own card id, and the open states follow the fields', () => {
	const drawn = resolveTemplate(root, { shell: { componentsPage: EXAMPLE_SHELL_COMPONENTS_PAGE } });
	const controls: { name: string; inputs: Record<string, unknown>; pressed?: string }[] = [];
	const slots: string[] = [];
	walk(drawn, (node) => {
		const inputs = node.props?.['data-tt-action-inputs'];
		if (typeof inputs === 'string') {
			const { op: _op, name, ...rest } = JSON.parse(inputs);
			if (CARD_COMMANDS.includes(name)) controls.push({ name, inputs: rest, pressed: node.props['aria-pressed'] });
		}
		if (node.props?.['data-user-shell-key']) slots.push(`${node.props['data-user-shell-slot']}:${node.props['data-user-shell-key']}`);
	});
	const [first, second] = EXAMPLE_SHELL_COMPONENTS_PAGE.cards;
	const of = (name: string) => controls.filter((control) => control.name === name);
	assert.deepEqual(
		of('components.design').map(({ inputs, pressed }) => [inputs, pressed]),
		first.designs.items.map((design) => [{ id: first.id, design: design.id }, String(design.active)])
	);
	assert.deepEqual(
		of('components.react').map(({ inputs, pressed }) => [inputs, pressed]),
		first.reactions.map((reaction) => [{ id: first.id, token: reaction.token }, String(reaction.mine)])
	);
	for (const name of ['components.library', 'components.version']) assert.deepEqual(of(name).map(({ inputs }) => inputs), [{ id: first.id }, { id: second.id }]);
	// The save panel shows only on the card whose panel is open.
	assert.deepEqual(slots, [
		...['preview', 'editor', 'react', 'save'].map((part) => `components-card-${part}:${first.id}`),
		...['preview', 'editor', 'react'].map((part) => `components-card-${part}:${second.id}`)
	]);
});

// The card list and the column follow the chosen view, like native's three containers.
test('Components page: the column and the card list lay themselves out by the chosen view', () => {
	const viewed: string[] = [];
	walk(root, (node) => {
		if (node.props?.['data-user-view'] === '{shell.componentsPage.view.name}') viewed.push(node.props.className);
	});
	assert.deepEqual(viewed.sort(), ['ttco-cards', 'ttco-column']);
	const selectors = (root.props.rules as { selector: string }[]).map((rule) => rule.selector);
	for (const view of ['feed', 'columns']) assert.ok(selectors.includes(`.ttco-cards[data-user-view="${view}"]`), `${view} has no layout`);
	assert.ok(selectors.includes('.ttco-column[data-user-view="feed"]'), 'the feed is not narrower');
	assert.ok(COMPONENTS_PAGE_VIEWS.includes(DEFAULT_SHELL_SCOPE.componentsPage.view.name as (typeof COMPONENTS_PAGE_VIEWS)[number]));
});

// States the example leaves off so the editor shows each control's usual look.
const OFF_IN_EXAMPLE = /^(busy|moreBusy|empty\.(mine|library)|(lib|view|sort|scope)\.[a-z]+)$/;

test('Components page: every shell value it reads has a default outside the app, and the editor example shows every part', () => {
	const paths = new Set<string>();
	walk(root, (node) => {
		if (typeof node.ttIf?.arg === 'string') paths.add(node.ttIf.arg);
		if (typeof node.ttEach?.arg === 'string') paths.add(node.ttEach.arg);
	});
	for (const match of JSON.stringify(root).matchAll(/\{(shell\.[a-zA-Z.]+)\}/g)) paths.add(match[1]);
	const shellPaths = [...paths].filter((path) => path.startsWith('shell.'));
	assert.ok(shellPaths.length >= 30);
	for (const path of shellPaths) {
		assert.ok(path.startsWith('shell.componentsPage.'), `${path} is not the page's own scope`);
		const value = path.split('.').slice(1).reduce<any>((current, key) => current?.[key], DEFAULT_SHELL_SCOPE);
		assert.notEqual(value, undefined, `${path} has no default`);
		const rest = path.split('.').slice(2);
		if (OFF_IN_EXAMPLE.test(rest.join('.'))) continue;
		const example = rest.reduce<any>((current, key) => current?.[key], EXAMPLE_SHELL_COMPONENTS_PAGE);
		assert.ok(Array.isArray(example) ? example.length : example, `${path} is empty on the editor canvas`);
	}
});

test('Components page: expands into editable blocks that pass the page gate and keep their behaviour', () => {
	let index = 0;
	const blocks = templateToBlocks(root, (kind) => `${kind}-${++index}`);
	assert.equal(blocks.length, 1);
	const checked = sanitizeWebpageBlocks(blocks);
	assert.equal(checked.ok, true, JSON.stringify(checked).slice(0, 400));
	const saved = JSON.stringify(checked);
	for (const name of NATIVE_COMMANDS) assert.ok(saved.includes(name), `${name} lost`);
	for (const slot of COMPONENTS_PAGE_SLOT_NAMES) assert.ok(saved.includes(`"data-user-shell-slot":"${slot}"`), `${slot} slot lost`);
	assert.ok(saved.includes('"data-user-shell-key":"{item.id}"'), 'the card key lost');
	for (const field of ['{item.card}', '{item.token}', '{item.href}', '{item.docsHref}']) assert.ok(saved.includes(field), `${field} lost`);
	assert.ok(saved.includes('"data-user-view":"{shell.componentsPage.view.name}"'), 'the view lost');
});

// Native's icon is a bare flex item beside the full-width query box, so it gives up width.
test('Components page: the query icon is the field\'s own flex item, like native', () => {
	let field: Record<string, any> | undefined;
	walk(root, (node) => {
		if (node.props?.className === 'ttco-field') field = node;
	});
	assert.ok(field, 'no query field');
	const first = field!.children[0];
	assert.equal(first.tag, 'svg');
	assert.match(first.props.className, /\bttco-field-icon\b/);
});

test('Components page: every attribute it writes and every selector it relies on survives the render policy', () => {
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
