import assert from 'node:assert/strict';
import test from 'node:test';

import { MAX_TEMPLATE_DEPTH, TemplateRowCache, createTemplateResolver, resolveDrawing, resolveTemplate, rowKeyOf, shareUnchanged, visitStoredTemplateActions, iterateStoredTemplateActions } from './componentTemplate';
import { DEFAULT_FEATURE_LIMITS } from '../../api/utils/subscriptions/featureLimits';
import { compositionAttachmentIds } from '../../api/utils/actions/compositionMediaCore';
import { rewriteComposition } from '../../api/utils/actions/forkCompositionCore';

const text = (value: unknown): string => JSON.stringify(value);

const card = {
	tag: 'article',
	props: { className: 'card' },
	children: [{ tag: 'h3', children: ['{props.title}'] }, { tag: 'p', children: ['{secret}'] }, { ttSlot: 'actions', fallback: { tag: 'span', children: ['No actions'] } }, { ttSlot: 'default' }]
};

test('ttUse draws a named child template from its props, isolated from the caller', () => {
	const out = resolveTemplate(
		{ ttTemplates: { card }, node: { tag: 'div', children: [{ ttUse: 'card', props: { title: '{name}' }, children: [{ tag: 'em', children: ['{name} inside'] }] }] } },
		{ name: 'Van', secret: 'caller-only' }
	) as Record<string, any>;
	const article = out.children[0];
	assert.equal(article.tag, 'article');
	assert.deepEqual(article.children[0], { tag: 'h3', children: ['Van'] });
	assert.deepEqual(article.children[1], { tag: 'p', children: [''] }, 'a template sees props and page context only');
	assert.deepEqual(article.children[2], { tag: 'span', children: ['No actions'] }, 'missing slot draws its fallback');
	assert.deepEqual(article.children[3], { tag: 'em', children: ['Van inside'] }, 'children are the default slot, drawn in the caller scope');
});

test('slots and render slots draw in the caller scope with values bound by the template', () => {
	const list = {
		tag: 'ul',
		children: [{ ttEach: { arg: 'props.items', node: { tag: 'li', children: [{ ttSlot: 'row', bind: { item: { ttArg: 'item' }, n: '{n}' } }] } } }]
	};
	const out = resolveTemplate(
		{
			ttTemplates: { list },
			node: { ttUse: 'list', props: { items: { ttArg: 'vans' } }, slots: { row: { tag: 'span', children: ['{slot.n}. {slot.item.name} for {viewer.name}'] } } }
		},
		{ vans: [{ id: 'a', name: 'Kombi' }, { id: 'b', name: 'Hiace' }], viewer: { name: 'Ana' } }
	);
	assert.equal(text(out), text({ tag: 'ul', children: [{ tag: 'li', children: [{ tag: 'span', children: ['1. Kombi for Ana'] }] }, { tag: 'li', children: [{ tag: 'span', children: ['2. Hiace for Ana'] }] }] }));
});

test('page context reaches templates; unknown names draw the fallback; recursion is bounded', () => {
	const tree = {
		tag: 'li',
		children: ['{props.node.name}', { ttIf: { arg: 'props.node.children', op: 'exists', then: { tag: 'ul', children: [{ ttEach: { arg: 'props.node.children', node: { ttUse: 'tree', props: { node: { ttArg: 'item' } } } } }] } } }]
	};
	const out = resolveTemplate(
		{ ttTemplates: { tree, badge: { tag: 'b', children: ['{query.sort}'] } }, node: [{ ttUse: 'tree', props: { node: { ttArg: 'root' } } }, { ttUse: 'badge' }, { ttUse: 'nope', fallback: 'missing' }] },
		{ root: { name: 'A', children: [{ name: 'B', children: [{ name: 'C' }] }] }, query: { sort: 'price' } }
	);
	assert.match(text(out), /"A".*"B".*"C"/);
	assert.match(text(out), /\{"tag":"b","children":\["price"\]\}/);
	assert.match(text(out), /"missing"/);
	const loop = resolveTemplate({ ttTemplates: { me: { tag: 'i', children: [{ ttUse: 'me' }] } }, node: { ttUse: 'me' } });
	let depth = 0;
	for (let node: any = loop; node?.tag === 'i'; node = node.children?.[0]) depth++;
	assert.equal(depth, MAX_TEMPLATE_DEPTH, 'self-use stops at the depth guard');
	assert.equal(text(resolveTemplate({ ttTemplates: { __proto__x: card, 'bad name': card }, node: { ttUse: 'bad name', fallback: 'no' } })), '"no"');
	assert.equal(text(resolveTemplate({ node: { ttUse: 'card' }, ttTemplates: { card } }, { name: 'x' })).includes('article'), true, 'key order does not matter');
});

test('a memoised row redraws when a template it draws reads changed page context', () => {
	const cache = new TemplateRowCache();
	const resolve = createTemplateResolver({ rowCache: cache });
	const template = {
		ttTemplates: { price: { tag: 'span', children: ['{props.amount} {query.currency}'] } },
		node: { ttEach: { arg: 'vans', node: { tag: 'div', children: [{ ttUse: 'price', props: { amount: '{item.price}' } }] } } }
	};
	const vans = [{ id: 'a', price: 10 }];
	const first = text(resolve(template, { vans, query: { currency: 'AUD' } }));
	const second = text(resolve(template, { vans, query: { currency: 'NZD' } }));
	assert.match(first, /10 AUD/);
	assert.match(second, /10 NZD/, 'not a stale memoised row');
});

test('discovery: literal actions in templates and controls in slots are found; props never grant one', () => {
	const template = {
		ttTemplates: {
			button: { tag: 'button', ttAction: 'save-van', children: ['{props.label}'] },
			chosen: { tag: 'button', ttAction: '{props.action}', children: ['x'] },
			frame: { tag: 'section', children: [{ ttSlot: 'default' }] }
		},
		node: [
			{ ttUse: 'button', props: { label: 'Save' } },
			{ ttUse: 'chosen', props: { action: 'delete-everything' } },
			{ ttUse: 'frame', children: [{ tag: 'button', ttAction: '{kind}-van', children: ['Go'] }] }
		]
	};
	const seen: string[] = [];
	visitStoredTemplateActions(template, { kind: 'book' }, (action) => seen.push(action));
	assert.deepEqual(seen.sort(), ['book-van', 'save-van']);
	assert.throws(() => [...iterateStoredTemplateActions(template, { kind: 'book' })], /Runtime-dependent executable Action reference/, 'the strict walker refuses a props-chosen action');
	const strict = [...iterateStoredTemplateActions({ ...template, ttTemplates: { ...template.ttTemplates, chosen: { tag: 'i' } } }, { kind: 'book' })].filter(Boolean).map((step) => step!.action);
	assert.deepEqual(strict.sort(), ['book-van', 'save-van']);
});

test('media in template props and bodies is discovered, and forks rewrite actions inside templates and slots', () => {
	const id = '0123456789abcdef01234567';
	const render = {
		ttTemplates: { photo: { tag: 'img', props: { src: '{props.src}', alt: '' } }, logo: { tag: 'img', props: { src: `/api/v1/attachments/content?id=${id}` } }, act: { tag: 'button', ttAction: 'book-van' } },
		node: [{ ttUse: 'photo', props: { src: `/api/v1/attachments/content?id=${'f'.repeat(24)}` } }, { ttUse: 'logo' }, { ttUse: 'act', slots: { extra: { tag: 'button', ttAction: 'cancel-van' } } }]
	};
	const ids = compositionAttachmentIds(['component'], { render });
	assert.ok(ids.has(id), 'a literal src inside a template');
	assert.ok(ids.has('f'.repeat(24)), 'a URL passed as a prop');
	const copied = rewriteComposition(['component'], { render }, (_kind, ref) => `copy-${ref}`);
	assert.equal(copied.render.ttTemplates.act.ttAction, 'copy-book-van');
	assert.equal(copied.render.node[2].slots.extra.ttAction, 'copy-cancel-van');
});

test('ttTemplates can sit on the root element, so a saved Component keeps an element-shaped render', async () => {
	const { validateThingtimeCrystal } = await import('../../schemas/registry');
	const render = {
		tag: 'section',
		props: { className: 'vans' },
		ttTemplates: { card: { tag: 'article', ttAction: 'open-van', children: ['{props.title}', { ttSlot: 'default', fallback: 'none' }, { ttExpr: ['add', 1, '{props.n}'] }] } },
		children: [
			{ tag: 'tt-style', props: { container: true, keyframes: { fade: { from: { opacity: 0 }, to: { opacity: 1 } } }, rules: [{ selector: '.a', minWidth: 600, colorScheme: 'dark', declarations: { animation: 'fade 1s' } }] } },
			{ tag: 'tt-effect', props: { on: 'key', keys: ['Escape'], run: { op: 'dialog', target: 'filters', action: 'close' } } },
			{ ttLet: { bind: { total: { ttExpr: ['sum', { ttArg: 'prices' }] } }, node: '{total}' } },
			{ ttUse: 'card', props: { title: '{name}', n: 2 }, slots: { default: 'slot text' } }
		]
	};
	const saved = validateThingtimeCrystal(['component'], { name: 'Vans', args: [], render }) as any;
	assert.equal(saved.ok, true, saved.error);
	assert.deepEqual(saved.crystal.render, render, 'the server keeps the new syntax unchanged');
	const out = resolveTemplate(render, { name: 'Kombi', prices: [3, 4] }) as Record<string, any>;
	assert.equal(out.tag, 'section');
	assert.equal('ttTemplates' in out, false);
	assert.deepEqual(out.children.at(-1), { tag: 'article', children: ['Kombi', 'slot text', 3], props: { 'data-tt-action': 'open-van' } });
	assert.equal(out.children.at(-2), '7');
	const seen: string[] = [];
	visitStoredTemplateActions(render, {}, (action) => seen.push(action));
	assert.deepEqual(seen, ['open-van']);
	assert.deepEqual([...iterateStoredTemplateActions(render, {})].filter(Boolean).map((step) => step!.action), ['open-van']);
});

test('a keyed row keeps its resolved node across draws whether the list is read directly or passed through props, a slot bind or ttLet', () => {
	const row = { tag: 'p', children: ['{item.title} {itemState.open}'] };
	const each = (arg: string) => ({ ttEach: { arg, node: row } });
	const shapes: Record<string, unknown> = {
		direct: { tag: 'div', children: [each('result.rows')] },
		props: { tag: 'div', ttTemplates: { board: { tag: 'section', children: [each('props.rows')] } }, children: [{ ttUse: 'board', props: { rows: { ttArg: 'result.rows' } } }] },
		slotBind: {
			tag: 'div',
			ttTemplates: { frame: { tag: 'section', children: [{ ttSlot: 'body', bind: { rows: { ttArg: 'props.rows' } } }] } },
			children: [{ ttUse: 'frame', props: { rows: { ttArg: 'result.rows' } }, slots: { body: [each('slot.rows')] } }]
		},
		ttLet: { tag: 'div', children: [{ ttLet: { bind: { rows: '{result.rows}' }, node: each('rows') } }] },
		rowTemplate: {
			tag: 'div',
			ttTemplates: {
				row: { tag: 'p', children: ['{props.title} {props.open} {query.currency}'] },
				board: { tag: 'section', children: [{ ttEach: { arg: 'props.rows', node: { ttUse: 'row', props: { title: '{item.title}', open: '{itemState.open}' } } } }] }
			},
			children: [{ ttUse: 'board', props: { rows: { ttArg: 'result.rows' } } }]
		}
	};
	const rows = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
	const drawnRows = (tree: unknown): Map<string, unknown> => {
		const found = new Map<string, unknown>();
		const walk = (node: unknown) => {
			if (!node || typeof node !== 'object') return;
			if (Array.isArray(node)) return node.forEach(walk);
			const key = rowKeyOf(node);
			if (key !== undefined) found.set(key.split(':').pop()!, node);
			walk((node as { children?: unknown }).children);
		};
		walk(tree);
		return found;
	};
	for (const [name, template] of Object.entries(shapes)) {
		const cache = new TemplateRowCache();
		const scope = { result: { rows }, query: { other: '1' }, itemStates: {} };
		const first = drawnRows(resolveDrawing(template, scope, { rowCache: cache }));
		assert.equal(first.size, 3, `${name}: three keyed rows`);
		// One row's $ui state changes: only that row is a new node.
		const second = drawnRows(resolveDrawing(template, { ...scope, itemStates: { b: { open: true } } }, { rowCache: cache }));
		assert.equal(second.get('a'), first.get('a'), `${name}: row a is reused after another row's state changed`);
		assert.equal(second.get('c'), first.get('c'), `${name}: row c is reused after another row's state changed`);
		assert.notEqual(second.get('b'), first.get('b'), `${name}: the changed row redraws`);
		assert.match(text(second.get('b')), /B true/);
		// An unrelated page-state change redraws nothing.
		const third = drawnRows(resolveDrawing(template, { ...scope, itemStates: { b: { open: true } }, query: { other: '2' } }, { rowCache: cache }));
		for (const key of ['a', 'b', 'c']) assert.equal(third.get(key), second.get(key), `${name}: row ${key} is reused after an unrelated page-state change`);
		// The source refetches with one row changed; structural sharing keeps the rest.
		const refetched = shareUnchanged(rows, JSON.parse(JSON.stringify(rows).replace('"B"', '"B2"'))) as typeof rows;
		const fourth = drawnRows(resolveDrawing(template, { ...scope, result: { rows: refetched }, itemStates: { b: { open: true } }, query: { other: '2' } }, { rowCache: cache }));
		assert.equal(fourth.get('a'), third.get('a'), `${name}: an unchanged row is reused after a refetch`);
		assert.notEqual(fourth.get('b'), third.get('b'), `${name}: the refetched row redraws`);
		assert.match(text(fourth.get('b')), /B2/);
	}
});

test('shareUnchanged keeps every deep-equal part of a refetched value', () => {
	const before = { rows: [{ id: 'a', tags: ['x'] }, { id: 'b', n: 1 }], total: 2 };
	const same = shareUnchanged(before, JSON.parse(JSON.stringify(before)));
	assert.equal(same, before, 'an equal refetch is the previous value');
	const after = shareUnchanged(before, { rows: [{ id: 'a', tags: ['x'] }, { id: 'b', n: 2 }], total: 2 }) as typeof before;
	assert.notEqual(after, before);
	assert.equal(after.rows[0], before.rows[0]);
	assert.notEqual(after.rows[1], before.rows[1]);
	assert.deepEqual(after, { rows: [{ id: 'a', tags: ['x'] }, { id: 'b', n: 2 }], total: 2 });
	assert.deepEqual(shareUnchanged([1, 2], [1]), [1], 'a shorter list is not the longer one');
	assert.deepEqual(shareUnchanged({ a: 1 }, { a: 1, b: undefined }), { a: 1, b: undefined }, 'an added key is a change');
});

test('a list passed through props resolves to the same frozen copy while its source is unchanged', () => {
	const template = { ttTemplates: { show: { tag: 'i', props: { 'data-rows': { ttArg: 'props.rows' } } } }, node: { ttUse: 'show', props: { rows: { ttArg: 'rows' } } } };
	const rows = [{ id: 'a', nested: { n: 1 } }];
	const resolve = createTemplateResolver();
	const first = (resolve(template, { rows }) as any).props['data-rows'];
	const second = (resolve(template, { rows }) as any).props['data-rows'];
	assert.equal(first, second, 'same copy for the same source');
	assert.notEqual(first, rows, 'still a copy, not the caller’s object');
	assert.ok(Object.isFrozen(first) && Object.isFrozen(first[0]) && Object.isFrozen(first[0].nested), 'shared copies cannot be changed');
	const changed = (resolve(template, { rows: [rows[0], { id: 'b' }] }) as any).props['data-rows'];
	assert.equal(changed[0], first[0], 'an unchanged item keeps its copy inside a new list');
	// A finite tier budget still counts every value, so it never shares a copy.
	const counted = createTemplateResolver({ limits: { ...DEFAULT_FEATURE_LIMITS, renderedValues: 1_000 } });
	assert.notEqual((counted(template, { rows }) as any).props['data-rows'], first);
});
