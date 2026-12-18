import assert from 'node:assert/strict';
import test from 'node:test';

import { iterateStoredTemplateActions, resolveDrawing, resolveTemplate, TemplateRowCache, visitStoredTemplateActions } from './componentTemplate';
import { expressionReads, templateExpressions, TemplateExpressionError } from './templateExpressions';
import { templateReads } from './templateRows';
import { DEFAULT_FEATURE_LIMITS } from '../../api/utils/subscriptions/featureLimits';

const vans = [
	{ id: 'a', title: 'Hiace', price: 18000, year: 2016, body: 'van' },
	{ id: 'b', title: 'Transit', price: 32000, year: 2021, body: 'van' },
	{ id: 'c', title: 'Coaster', price: 54000, year: 2019, body: 'bus' }
];

test('ttExpr computes a value from the closed catalogue and draws it like ttArg', () => {
	assert.deepEqual(resolveTemplate({ tag: 'p', children: [{ ttExpr: ['mul', '{price}', 1.1] }] }, { price: 100 }), { tag: 'p', children: [110.00000000000001] });
	assert.deepEqual(resolveTemplate({ tag: 'p', children: [{ ttExpr: ['concat', '{a}', ' & ', '{b}'] }] }, { a: 'x', b: 'y' }), { tag: 'p', children: ['x & y'] });
	// A whole "{path}" token passes the raw value, so lists stay lists.
	assert.equal(resolveTemplate({ ttExpr: ['count', '{result.items}', { ttExpr: ['gt', '$item.price', 20000] }] }, { result: { items: vans } }), 2);
	assert.equal(resolveTemplate({ ttExpr: ['sum', { ttArg: 'result.items' }, '$item.price'] }, { result: { items: vans } }), 104000);
	assert.deepEqual(resolveTemplate({ ttExpr: ['pluck', { ttExpr: ['sortBy', '{items}', '$item.price', 'desc'] }, 'title'] }, { items: vans }), ['Coaster', 'Transit', 'Hiace']);
	// Expression values are data: a computed object never becomes template syntax.
	assert.deepEqual(resolveTemplate({ ttExpr: ['merge', { ttArg: 'a' }, { tag: 'script' }] }, { a: { ttArg: 'secret' } }), { ttArg: 'secret', tag: 'script' });
});

test('a failing or refused expression draws onError, never throws out of the page', () => {
	assert.equal(resolveTemplate({ ttExpr: ['div', 1, 0], onError: '—' }), '—');
	assert.equal(resolveTemplate({ ttExpr: ['div', 1, 0] }), undefined);
	assert.equal(resolveTemplate({ ttExpr: ['astro.today', 'x'], onError: 'no' }), 'no', 'server packs are refused');
	assert.equal(resolveTemplate({ ttExpr: ['nope'], onError: 'no' }), 'no');
	assert.equal(resolveTemplate({ ttExpr: ['constructor'], onError: 'no' }), 'no', 'inherited names are not functions');
	assert.equal(resolveTemplate({ ttExpr: ['upper', '$input.x'], onError: 'no' }), 'no', 'Action refs are not template values');
	assert.equal(resolveTemplate({ ttExpr: ['upper', '$item'], onError: 'no' }), 'no', '$item only inside a lambda');
	assert.equal(resolveTemplate({ ttExpr: 'mul', onError: 'no' }), 'no');
	assert.equal(resolveTemplate({ ttExpr: ['upper', '$$item'] }), '$ITEM', '$$ escapes a literal dollar');
});

test('random functions work in templates and give every draw and every row its own value', () => {
	const roll = resolveTemplate({ ttExpr: ['randomInt', 1, 6], onError: 'no' });
	assert.ok(Number.isInteger(roll) && (roll as number) >= 1 && (roll as number) <= 6, `randomInt draws a die roll, got ${String(roll)}`);
	const fraction = resolveTemplate({ ttExpr: ['random'] });
	assert.ok(typeof fraction === 'number' && fraction >= 0 && fraction < 1);
	assert.equal(typeof resolveTemplate({ ttExpr: ['chance', 0.5] }), 'boolean');
	const pickedVan = resolveTemplate({ ttExpr: ['randomPick', '{items}'] }, { items: vans }) as { id: string };
	assert.ok(vans.some((van) => van.id === pickedVan.id));
	assert.equal(resolveTemplate({ ttExpr: ['get', { ttExpr: ['randomPick', '{items}'] }, 'body'] }, { items: [vans[0]] }), 'van', 'random nests inside other calls');

	// The same template node drawn again rolls again: random is never memoised.
	const die = { tag: 'p', children: [{ ttExpr: ['randomInt', 1, 1_000_000_000] }] };
	const draws = new Set(Array.from({ length: 5 }, () => (resolveTemplate(die, {}) as { children: number[] }).children[0]));
	assert.ok(draws.size > 1, 'a redraw rolls again');
	// Every row of a list gets its own value, even though the rows share one node.
	const rows = resolveTemplate({ tag: 'ul', children: [{ ttEach: { arg: 'items', keyField: 'id', node: { tag: 'li', children: [{ ttExpr: ['randomInt', 1, 1_000_000_000] }] } } }] }, { items: vans }) as { children: Array<{ children: number[] }> };
	assert.equal(new Set(rows.children.map((row) => row.children[0])).size, vans.length, 'each row rolls its own number');
	// ttLet binds a random value once per draw, so every reader in the node agrees.
	const pair = resolveTemplate({ ttLet: { bind: { n: { ttExpr: ['randomInt', 1, 1_000_000_000] } }, node: { tag: 'p', children: ['{n}', '=', '{n}'] } } }) as { children: string[] };
	assert.equal(pair.children[0], pair.children[2], 'one bound roll reads the same everywhere in its node');
	// A non-random expression next to a random one keeps its memo.
	const memo = { ttExpr: ['concat', { ttExpr: ['upper', '{name}'] }, '!'] };
	assert.equal(resolveTemplate(memo, { name: 'van' }), 'VAN!');
});

test('ttLet binds names in order for its node; reserved names are refused', () => {
	const template = {
		ttLet: {
			bind: {
				cheap: { ttExpr: ['filter', '{result.items}', { ttExpr: ['lt', '$item.price', 40000] }] },
				label: { ttExpr: ['concat', { ttExpr: ['len', '{cheap}'] }, ' under $40k'] }
			},
			node: { tag: 'p', children: ['{label}', { ttEach: { arg: 'cheap', node: { tag: 'span', children: ['{item.title}'] } } }] }
		}
	};
	assert.deepEqual(resolveTemplate(template, { result: { items: vans } }), {
		tag: 'p',
		children: ['2 under $40k', { tag: 'span', children: ['Hiace'] }, { tag: 'span', children: ['Transit'] }]
	});
	assert.equal(resolveTemplate({ ttLet: { bind: { query: 'x' }, node: '{query}', onError: 'refused' } }), 'refused');
	assert.equal(resolveTemplate({ ttLet: { bind: { __proto__: 'x' }, node: 'ok' } }), 'ok', 'a literal __proto__ key is not an own bind');
	assert.equal(resolveTemplate({ ttLet: { bind: { 'bad name': 1 }, node: 'ok', onError: 'refused' } }), 'refused');
	assert.equal(resolveTemplate({ ttLet: { bind: { a: '{x}' }, node: '{a}' } }, { x: 'raw' }), 'raw');
	assert.equal(resolveTemplate({ ttLet: { bind: { a: '' }, node: { ttIf: { arg: 'a', op: 'empty', then: 'empty' } } } }), 'empty', 'an empty literal stays empty');
});

test('ttIf.expr tests a computed value; a failing expr tests as empty', () => {
	const card = (item: unknown) => resolveTemplate({ ttIf: { expr: ['gte', '{item.year}', 2020], then: 'new', else: 'older' } }, { item });
	assert.equal(card(vans[1]), 'new');
	assert.equal(card(vans[0]), 'older');
	assert.equal(resolveTemplate({ ttIf: { expr: ['len', '{items}'], op: 'gt', value: 2, then: 'many', else: 'few' } }, { items: vans }), 'many');
	assert.equal(resolveTemplate({ ttIf: { expr: ['div', 1, 0], then: 'yes', else: 'no' } }), 'no');
});

test('expressions are memoised on what they read and stay correct when it changes', () => {
	let calls = 0;
	const tools = templateExpressions({ read: (path) => (path === 'n' ? 2 : undefined), limits: DEFAULT_FEATURE_LIMITS });
	assert.equal(tools.call(['add', '{n}', 1]), 3);
	assert.throws(() => tools.call(['nope']), TemplateExpressionError);
	assert.deepEqual([...expressionReads(['add', '{a.b}', { ttArg: 'c' }, 'x {d} y', '$item.e'])], ['a.b', 'c', 'd']);
	const items = vans.map((van) => ({ ...van }));
	const template = { tag: 'p', children: [{ ttExpr: ['sum', '{items}', '$item.price'] }] };
	const draw = (scope: Record<string, unknown>) => resolveDrawing(template, scope, { rowCache: new TemplateRowCache() }) as { children: unknown[] };
	const first = draw({ items, other: 1 });
	calls = first.children[0] as number;
	assert.equal(draw({ items, other: 2 }).children[0], calls, 'an unrelated value leaves the result');
	assert.equal(draw({ items: [...items, { price: 1 }], other: 2 }).children[0], calls + 1, 'a new list is summed again');
});

test('row templates count expression reads, so a memoised row redraws when they change', () => {
	const row = { tag: 'li', children: [{ ttExpr: ['mul', '{item.price}', '{rate}'] }, { ttIf: { expr: ['gt', { ttArg: 'item.year' }, '{since}'], then: 'new' } }] };
	assert.deepEqual([...(templateReads(row) ?? [])].sort(), ['item.price', 'item.year', 'rate', 'since']);
	const list = { tag: 'ul', children: [{ ttEach: { arg: 'items', node: row } }] };
	const cache = new TemplateRowCache();
	const draw = (rate: number) => JSON.stringify(resolveDrawing(list, { items: vans, rate, since: 2018 }, { rowCache: cache }));
	assert.match(draw(2), /36000/);
	assert.match(draw(3), /54000/, 'a changed outside value redraws the row');
});

test('discovery walks ttLet and onError branches with bound names unbound', () => {
	const template = {
		ttLet: { bind: { picked: { ttExpr: ['first', '{items}'] } }, node: { tag: 'button', ttAction: 'save-{picked}', children: ['x'] }, onError: { tag: 'button', ttAction: 'retry' } },
		children: [{ ttExpr: ['len', '{items}'], onError: { tag: 'button', ttAction: 'report' } }]
	};
	const seen: string[] = [];
	visitStoredTemplateActions({ tag: 'div', children: [template, { ttExpr: ['len', '{x}'], onError: { tag: 'a', ttAction: 'help' } }] }, {}, (action) => seen.push(action));
	assert.deepEqual(seen.sort(), ['help', 'retry'], 'a runtime-bound action name is not a literal grant');
	const iterated: string[] = [];
	for (const step of iterateStoredTemplateActions({ tag: 'div', children: [{ ttLet: { bind: { a: 1 }, node: { tag: 'button', ttAction: 'go' } } }, { ttExpr: ['x'], onError: { tag: 'a', ttAction: 'help' } }] }, {})) if (step) iterated.push(step.action);
	assert.deepEqual(iterated.sort(), ['go', 'help']);
});
