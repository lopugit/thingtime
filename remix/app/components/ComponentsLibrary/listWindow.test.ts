import assert from 'node:assert/strict';
import test from 'node:test';

// @ts-ignore Node executes this TypeScript test directly and requires the .ts extension.
import { DeferredList, TemplateRowCache, deferredListOf, resolveDrawing, resolveTemplate, rowKeyOf, visitStoredTemplateActions, iterateStoredTemplateActions } from './componentTemplate.ts';
// @ts-ignore
import { itemKeyOf, listKeys, listWindow, paginates, virtualOptionsOf } from './listWindow.ts';
// @ts-ignore
import { templateReads } from './templateRows.ts';

const items = Array.from({ length: 69 }, (_, index) => ({ id: `v${index}`, title: `Van ${index}`, price: 1000 + index }));
const read = (scope: Record<string, unknown>) => (path: string) => path.split('.').reduce<any>((value, key) => (value == null ? undefined : value[key]), scope);

test('listWindow: offsetArg, maxArg and pageArg read page state, arguments or $ui values', () => {
	const spec = { max: 12, maxArg: 'query.limit', offsetArg: 'query.offset' };
	assert.deepEqual(listWindow(spec, read({ query: {} }), 69, null).count, 12, 'an unset maxArg falls back to max');
	const second = listWindow(spec, read({ query: { offset: '12' } }), 69, null);
	assert.equal(second.offset, 12);
	assert.equal(second.count, 12);
	assert.deepEqual(
		{ page: second.info!.page, totalPages: second.info!.totalPages, startIndex: second.info!.startIndex, endIndex: second.info!.endIndex, from: second.info!.from, to: second.info!.to, hasMore: second.info!.hasMore, hasPrevious: second.info!.hasPrevious, nextOffset: second.info!.nextOffset, previousOffset: second.info!.previousOffset },
		{ page: 2, totalPages: 6, startIndex: 12, endIndex: 24, from: 13, to: 24, hasMore: true, hasPrevious: true, nextOffset: 24, previousOffset: 0 }
	);
	const all = listWindow(spec, read({ query: { limit: 'all', offset: '12' } }), 69, null);
	assert.equal(all.count, 57, '"all" removes the page size; the offset still applies');
	assert.equal(listWindow(spec, read({ query: { limit: '' } }), 69, null).count, 12, 'an empty value is "not set", like an empty filter');
	assert.equal(listWindow(spec, read({ query: { limit: '0' } }), 69, null).count, 69, '0 shows everything');
	assert.equal(listWindow({ maxArg: 'pageSize' }, read({ pageSize: 5 }), 69, null).count, 5, 'a component argument works too');
	const paged = listWindow({ max: 12, pageArg: 'query.page' }, read({ query: { page: '6' } }), 69, null);
	assert.deepEqual([paged.offset, paged.count, paged.info!.hasMore, paged.info!.nextPage, paged.info!.previousPage], [60, 9, false, 6, 5]);
});

test('listWindow: a shrinking list never strands the viewer past the end, and tier limits still cut', () => {
	const past = listWindow({ max: 12, offsetArg: 'offset' }, read({ offset: 48 }), 20, null);
	assert.deepEqual([past.offset, past.count, past.info!.page], [12, 8, 2], 'an offset past the end shows the last page');
	assert.deepEqual([listWindow({ offset: 5 }, read({}), 0, null).count, listWindow({ offset: 5 }, read({}), 0, null).info!.totalPages], [0, 0]);
	assert.equal(listWindow({ maxArg: 'n' }, read({ n: 50 }), 69, 7).count, 7, 'a finite listItems setting still applies');
	assert.equal(listWindow({ max: 3 }, read({}), 69, null).count, 3, 'without a window key, max behaves exactly as before');
	assert.equal(listWindow({ max: 3 }, read({}), 69, null).info, undefined);
	assert.equal(paginates({ max: 3 }), false);
	assert.equal(paginates({ after: { tag: 'nav' } }), true);
});

test('listKeys: keyField, key, the id default, object entries, plain values and duplicates', () => {
	assert.deepEqual(listKeys([{ id: 'a' }, { id: 2 }, { title: 'no id' }], {}), ['a', '2', undefined]);
	assert.deepEqual(listKeys([{ vin: 'x', id: 'a' }], { keyField: 'vin' }), ['x']);
	assert.deepEqual(listKeys([{ meta: { slug: 's' } }], { key: 'meta.slug' }), ['s']);
	assert.deepEqual(listKeys([{ id: 'a' }], { key: false }), [undefined], 'key: false switches keying off');
	assert.deepEqual(listKeys([{ key: 'k', value: 1 }], {}), ['k'], 'object entries use their key');
	assert.deepEqual(listKeys(['/a.jpg', '/b.jpg', '/a.jpg'], {}), ['/a.jpg', '/b.jpg', '/a.jpg~1'], 'a repeated identity stays unique');
	assert.equal(itemKeyOf({ __proto__: { id: 'inherited' } }, undefined), undefined, 'only own fields identify an item');
	assert.deepEqual(virtualOptionsOf(true), { estimate: 320, overscan: 1200 });
	assert.deepEqual(virtualOptionsOf({ estimate: 600, overscan: 0 }), { estimate: 600, overscan: 0 });
	assert.equal(virtualOptionsOf(false), null);
});

test('ttEach with a window draws one page and binds list for rows and the before/after pager', () => {
	const template = {
		ttEach: {
			arg: 'items', max: 12, maxArg: 'query.limit', pageArg: 'query.page', node: '{item.id}@{position}',
			before: { tag: 'p', children: ['Showing {list.from}–{list.to} of {list.total}'] },
			after: { tag: 'nav', children: ['Page {list.page} of {list.totalPages}'] }
		}
	};
	const drawn = resolveTemplate(template, { items, query: { page: '2' } }) as unknown[];
	assert.deepEqual(drawn[0], { tag: 'p', children: ['Showing 13–24 of 69'] });
	assert.equal(drawn[1], 'v12@13', 'rows know their position in the whole list');
	assert.equal(drawn[12], 'v23@24');
	assert.deepEqual(drawn[13], { tag: 'nav', children: ['Page 2 of 6'] });
	assert.equal((resolveTemplate(template, { items, query: { limit: 'all' } }) as unknown[]).length, 71, '"Show all 69" is one page-state value');
	assert.deepEqual(resolveTemplate({ ttEach: { ...template.ttEach, empty: 'none' } }, { items: [], query: {} }), 'none', 'an empty list shows empty, without a pager');
	assert.deepEqual(resolveTemplate({ ttEach: { arg: 'items', max: 2, node: '{item.id}' } }, { items }), ['v0', 'v1'], 'max alone is unchanged');
});

test('keyed rows carry their item identity; strings and unkeyed rows do not', () => {
	const drawn = resolveTemplate({ ttEach: { arg: 'items', max: 3, node: { tag: 'li', children: ['{item.title}'] } } }, { items }) as object[];
	const keys = drawn.map(rowKeyOf);
	assert.ok(keys.every((key) => typeof key === 'string' && key.endsWith(`:v${keys.indexOf(key)}`)), JSON.stringify(keys));
	assert.equal(new Set(keys).size, 3);
	assert.deepEqual(drawn[0], { tag: 'li', children: ['Van 0'] }, 'the resolved tree keeps its exact shape');
	const unkeyed = resolveTemplate({ ttEach: { arg: 'items', max: 1, key: false, node: { tag: 'li' } } }, { items }) as object[];
	assert.equal(rowKeyOf(unkeyed[0]), undefined);
});

test('a live component reuses an unchanged keyed row as the same object', () => {
	const cache = new TemplateRowCache();
	const template = {
		tag: 'div', children: [{ ttEach: {
			arg: 'result.items', where: [{ path: 'price', op: 'lte', valueArg: 'query.max' }], sort: { valueArg: 'query.sort', options: { dear: { path: 'price', dir: 'desc' } } },
			node: { tag: 'article', children: ['{item.title}', { tag: 'b', children: ['{query.currency}'] }] }
		} }]
	};
	const draw = (query: Record<string, string>) => (resolveDrawing(template, { result: { items }, query }, { rowCache: cache }) as any).children as object[];
	const first = draw({ currency: 'AUD' });
	const filtered = draw({ currency: 'AUD', max: '1010' });
	assert.equal(filtered.length, 11);
	assert.equal(filtered[0], first[0], 'a filter that keeps a row hands back the very same row');
	const sorted = draw({ currency: 'AUD', max: '1010', sort: 'dear' });
	assert.equal(sorted[0], first[10], 'a sort moves rows without resolving them again');
	const changed = draw({ currency: 'NZD', max: '1010', sort: 'dear' });
	assert.notEqual(changed[0], sorted[0], 'a value the row reads redraws it');
	assert.deepEqual(changed[0], { tag: 'article', children: ['Van 10', { tag: 'b', children: ['NZD'] }] });
	const replaced = (resolveDrawing(template, { result: { items: items.map((item) => ({ ...item })) }, query: { currency: 'NZD', max: '1010', sort: 'dear' } }, { rowCache: cache }) as any).children;
	assert.notEqual(replaced[0], changed[0], 'a new result (new item objects) redraws');
	const uncached = (resolveDrawing(template, { result: { items }, query: {} }) as any).children;
	assert.notEqual(uncached[0], first[0], 'without a cache every resolve is fresh');
});

// Days with stops: a keyed list inside each row of a keyed list.
const nestedDays = () => Array.from({ length: 3 }, (_, day) => ({ id: `d${day}`, stops: Array.from({ length: 4 }, (_, stop) => ({ id: `d${day}s${stop}`, title: `Stop ${day}.${stop}` })) }));
const stopsList = { ttEach: { arg: 'item.stops', node: { tag: 'li', children: ['{item.title} {itemState.open}'] } } };
const nestedShapes: Record<string, unknown> = {
	'inside an element': { tag: 'section', children: ['{item.id} {query.unit}', stopsList] },
	'as the whole row': stopsList
};
const stopsOf = (tree: any): Map<string, any> => {
	const found = new Map<string, any>();
	const walk = (node: any) => (Array.isArray(node) ? node.forEach(walk) : node?.tag === 'li' ? void found.set(String(node.children[0]).split(' ')[1], node) : node && walk(node.children));
	walk(tree);
	return found;
};

for (const [shape, node] of Object.entries(nestedShapes)) {
	test(`a list nested ${shape} redraws only the row whose state changed, however long the rest was left alone`, () => {
		const cache = new TemplateRowCache();
		const template = { tag: 'div', children: [{ ttEach: { arg: 'days', node } }] };
		const days = nestedDays();
		let itemStates: Record<string, unknown> = {};
		const draw = (extra: Record<string, unknown> = {}) => stopsOf(resolveDrawing(template, { days, itemStates, ...extra }, { rowCache: cache }));
		let before = draw();
		const keys = new Map([...before].map(([stop, row]) => [stop, rowKeyOf(row)]));
		assert.equal(before.size, 12);
		const redrawn = (after: Map<string, any>) => [...after].filter(([stop, row]) => row !== before.get(stop)).map(([stop]) => stop);
		// Draws that reuse every day without looking inside it.
		for (let draws = 0; draws < 5; draws++) assert.deepEqual(redrawn(draw({ unread: draws })), []);
		for (let open = 1; open <= 5; open++) {
			itemStates = { ...itemStates, d1s2: { open } };
			const after = draw();
			assert.deepEqual(redrawn(after), ['1.2'], `change ${open}`);
			assert.deepEqual(after.get('1.2').children, [`Stop 1.2 ${open}`]);
			before = after;
			for (let draws = 0; draws < 3; draws++) assert.deepEqual(redrawn(draw({ unread: draws })), []);
		}
		// An enclosing row that resolves again leaves the React keys as they were.
		assert.deepEqual(new Map([...before].map(([stop, row]) => [stop, rowKeyOf(row)])), keys);
	});
}

test('one day that keeps changing does not make the others forget their stops', () => {
	const cache = new TemplateRowCache();
	const template = { tag: 'div', children: [{ ttEach: { arg: 'days', node: nestedShapes['inside an element'] } }] };
	let days = nestedDays();
	const draw = (unit = 'km') => stopsOf(resolveDrawing(template, { days, query: { unit } }, { rowCache: cache }));
	const first = draw();
	for (let draws = 0; draws < 4; draws++) {
		days = days.map((day, index) => (index === 1 ? { ...day } : day));
		draw();
	}
	const all = draw('miles');
	for (const [stop, row] of all) assert.equal(row, first.get(stop), `stop ${stop}`);
});

test('a row that leaves the list takes the rows nested in it with it', () => {
	const cache = new TemplateRowCache();
	const list = { arg: 'days', node: nestedShapes['inside an element'] as Record<string, unknown> };
	const template = { tag: 'div', children: [{ ttEach: list }] };
	// A week that moves on: each draw drops the first day and adds a new one.
	const day = (n: number) => ({ id: `d${n}`, stops: [{ id: `d${n}s0`, title: `Stop ${n}.0` }] });
	let days = [day(0), day(1), day(2)];
	for (let draws = 0; draws < 50; draws++) {
		resolveDrawing(template, { days }, { rowCache: cache });
		days = [...days.slice(1), day(draws + 3)];
	}
	const kept = [...cache.tables!.get(list.node)!.rows.values()];
	assert.ok(kept.length <= 5, `${kept.length} days kept`);
	for (const entry of kept) assert.equal(entry.tables!.get(stopsList.ttEach.node)!.rows.size, 1);
	assert.equal(cache.tables!.get(stopsList.ttEach.node), undefined, 'nested rows are held by their day only');
});

test('row reads see through nested loops, path-valued keys and tokens', () => {
	const reads = templateReads({
		tag: 'article', children: [
			'{item.title} {query.currency}',
			{ ttIf: { arg: 'item.sold', op: 'eq', valueArg: 'query.state', then: 'x' } },
			{ ttEach: { arg: 'item.photos', where: [{ path: 'kind', valueArg: 'query.kind' }], node: { tag: 'img', props: { src: '{item.src}', alt: '{index} of {count}' } } } },
			{ ttFormat: { arg: 'item.listed', kind: 'elapsed' } },
			{ tag: 'span', children: ['{itemState.open}'] }
		]
	});
	assert.deepEqual([...reads!].sort(), ['clock.now', 'item.listed', 'item.photos', 'item.sold', 'item.title', 'itemState.open', 'query.currency', 'query.kind', 'query.state'].sort());
	assert.ok(!reads!.includes('index'), 'an inner loop’s index is not a read of the outer row');
	assert.ok(templateReads(stopsList)!.includes('itemStates'), 'an inner row’s own state is a read of the component’s item states');
});

test('a tick over a page selection redraws only the rows whose answer changed', () => {
	const picked = (value: string) => ({ ttIf: { arg: 'page.picked', op: 'includes', valueArg: value, then: 'on', else: 'off' } });
	const row = { tag: 'li', children: ['{item.id} ', picked('item.id')] };
	const template = { tag: 'ul', children: [{ ttEach: { arg: 'items', node: row } }] };
	assert.deepEqual([...templateReads(row)!].sort(), ['item.id', 'page.picked∋item.id']);
	const cache = new TemplateRowCache();
	const draw = (list: unknown) => (resolveDrawing(template, { items, page: { picked: list } }, { rowCache: cache }) as { children: { children: unknown[] }[] }).children;
	const before = draw(['v1']), after = draw(['v1', 'v2']);
	assert.deepEqual(after.slice(0, 3).map((node) => node.children[1]), ['off', 'on', 'on']);
	assert.deepEqual(after.flatMap((node, index) => (node === before[index] ? [] : [index])), [2], 'one row drawn again');
	assert.deepEqual(draw([]).slice(0, 2).map((node) => node.children[1]), ['off', 'off'], 'an empty list');
	const empty = draw([]), none = draw(undefined);
	assert.ok(none.every((node, index) => node === empty[index]), 'the first tick ever draws one row too');
	// Anything that reads the list itself still follows the list.
	assert.ok(templateReads({ children: [picked('item.id'), { ttCount: { arg: 'page.picked' } }] })!.includes('page.picked'));
	assert.deepEqual(templateReads({ ttIf: { arg: 'page.picked', op: 'includes', valueArg: 'query.id', then: 'on' } }), ['page.picked', 'query.id']);
	assert.ok(templateReads({ ttEach: { arg: 'item.stops', node: picked('item.id') } })!.includes('page.picked'), 'an inner row is not the outer row');
	assert.ok(templateReads({ ttLet: { bind: { item: '{item.next}' }, node: picked('item.id') } })!.includes('page.picked'), 'nor is an item bound again');
});

test('per-item state reaches only its own row', () => {
	const template = { ttEach: { arg: 'items', max: 3, node: '{item.id}:{itemState.open}:{itemKey}' } };
	assert.deepEqual(resolveTemplate(template, { items, itemStates: { v1: { open: true } } }), ['v0::v0', 'v1:true:v1', 'v2::v2']);
	assert.deepEqual(resolveTemplate(template, { items, itemStates: { __proto__: { open: true } } }), ['v0::v0', 'v1::v1', 'v2::v2']);
});

test('virtualize defers every keyed row to the windowed renderer on a live surface', () => {
	const drawn = resolveDrawing({ tag: 'div', children: [{ ttEach: { arg: 'items', virtualize: { estimate: 500 }, node: { tag: 'article', children: ['{item.title}'] } } }] }, { items }) as any;
	const list = deferredListOf(drawn.children[0]) as DeferredList;
	assert.ok(list instanceof DeferredList);
	assert.equal(list.count, 69);
	assert.deepEqual(list.virtual, { estimate: 500, overscan: 1200 });
	assert.equal(list.keys!.length, 69);
	assert.ok(String(list.keys![3]).endsWith(':v3'));
	assert.deepEqual(list.row(3), { tag: 'article', children: ['Van 3'] });
	const flat = resolveTemplate({ ttEach: { arg: 'items', virtualize: true, max: 2, node: '{item.id}' } }, { items });
	assert.deepEqual(flat, ['v0', 'v1'], 'non-live resolution (server, previews) is unaffected');
});

test('discovery visits pager nodes and every row a window could show', () => {
	const template = { ttEach: { arg: 'items', max: 1, maxArg: 'query.limit', node: { tag: 'button', ttAction: 'open-{item.id}' }, after: { tag: 'button', ttAction: 'next-page' } } };
	const seen: string[] = [];
	visitStoredTemplateActions(template, { items: items.slice(0, 3) }, (action) => seen.push(action));
	assert.deepEqual(seen.sort(), ['next-page', 'open-v0', 'open-v1', 'open-v2']);
	const iterated = [...iterateStoredTemplateActions(template, { items: items.slice(0, 3) })].filter(Boolean).map((step) => step!.action);
	assert.deepEqual(iterated.sort(), ['next-page', 'open-v0', 'open-v1', 'open-v2']);
});
