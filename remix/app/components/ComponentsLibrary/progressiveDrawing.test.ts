import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_FEATURE_LIMITS } from '../../api/utils/subscriptions/featureLimits';
import { WorkGuardError, createWorkGuard } from '../../utils/workGuard';
import { DRAW_SLICE, TemplateRowCache, createTemplateResolver, deferredListOf, resolveDrawing, resolvePreview, resolveTemplate } from './componentTemplate';

// Synthetic catalogue: 80 cards, each with its own list of 40 photos.
const cards = Array.from({ length: 80 }, (_, card) => ({ id: card, photos: Array.from({ length: 40 }, (_, photo) => ({ src: `/synthetic/${card}/${photo}.jpg` })) }));
const card = { tag: 'article', children: [{ tag: 'h2', children: ['Card {item.id}'] }, { tag: 'div', children: [{ ttEach: { arg: 'item.photos', node: { tag: 'img', props: { src: '{item.src}', alt: '' } } } }] }] };
const page = { tag: 'section', children: [{ ttEach: { arg: 'cards', node: card } }] };

/** Everything a viewer would reach by scrolling. */
const everything = (node: any): any => {
	if (Array.isArray(node)) return node.flatMap((child) => {
		const list = deferredListOf(child);
		return list ? Array.from({ length: list.count }, (_, index) => everything([list.row(index)].flat())).flat() : [everything(child)];
	});
	return node && typeof node === 'object' ? { ...node, ...(node.children ? { children: everything(node.children) } : {}) } : node;
};
const images = (node: any): any[] => (Array.isArray(node) ? node.flatMap(images) : !node || typeof node !== 'object' ? [] : node.tag === 'img' ? [node] : images(node.children));

test('unlimited lists and nested lists resolve every item', () => {
	const resolved = resolveTemplate(page, { cards }) as any;
	assert.equal(resolved.children.length, 80);
	assert.equal(images(resolved).length, 3200);
	assert.equal((resolveTemplate({ ttRepeat: { count: 5000, node: '{n}' } }) as unknown[]).length, 5000);
	assert.equal((resolveTemplate('{a}'.repeat(200), { a: 'x'.repeat(2000) }) as string).length, 400_000);
});

test('a live surface draws a first slice, then the rest on demand, and loses nothing', () => {
	const first = resolveDrawing(page, { cards }) as any;
	const drawnCards = first.children.filter((child: any) => child.tag === 'article');
	assert.ok(drawnCards.length > 0 && drawnCards.length < 40, `${drawnCards.length} cards drawn at once`);
	// A card's own photos finish with the card rather than popping in later.
	assert.deepEqual(new Set(drawnCards.map((entry: any) => images(entry).length)), new Set([40]));
	const all = everything(first);
	assert.equal(all.children.length, 80);
	assert.deepEqual(images(all).map((image) => image.props.src), images(resolveTemplate(page, { cards })).map((image) => image.props.src));
});

test('a component that fits the first slice draws exactly as before, apart from lazy repeated images', () => {
	const small = { tag: 'div', children: [{ tag: 'img', props: { src: '/hero.jpg' } }, { ttEach: { arg: 'rows', node: { tag: 'p', children: ['{item}'] } } }] };
	const scope = { rows: Array.from({ length: 160 }, (_, index) => index) };
	assert.deepEqual(resolveDrawing(small, scope), resolveTemplate(small, scope));
	const [image] = images(resolveDrawing(page, { cards: cards.slice(0, 1) }));
	assert.deepEqual([image.props.loading, image.props.decoding], ['lazy', 'async']);
	const eager = { ttEach: { arg: 'rows', node: { tag: 'img', props: { src: '{item}', loading: 'eager' } } } };
	assert.equal((resolveDrawing(eager, { rows: [1] }) as any[])[0].props.loading, 'eager');
});

test('lists that cannot arrive later stay whole: options, Action inputs and props', () => {
	const rows = Array.from({ length: 9000 }, (_, index) => index);
	const each = { ttEach: { arg: 'rows', node: '{item}' } };
	const options = resolveDrawing({ tag: 'div', children: [{ tag: 'select', children: [{ ttEach: { arg: 'rows', node: { tag: 'option', children: ['{item}'] } } }] }] }, { rows }) as any;
	assert.equal(options.children[0].children.length, 9000);
	const control = resolveDrawing({ tag: 'button', ttAction: 'save', ttActionInputs: { rows: each } }, { rows }) as any;
	assert.equal(JSON.parse(control.props['data-tt-action-inputs']).rows.length, 9000);
});

test('a carousel resolves no slide until it is shown', () => {
	const tree = resolveDrawing({ tag: 'tt-carousel', children: [{ ttEach: { arg: 'photos', node: { tag: 'img', props: { src: '{item.src}' } } } }] }, { photos: cards[0].photos }) as any;
	const list = deferredListOf(tree.children[0])!;
	assert.equal(list.count, 40);
	assert.equal((list.row(39) as any).props.src, '/synthetic/0/39.jpg');
});

test('stored markup cannot forge a deferred list', () => {
	assert.equal(deferredListOf(resolveTemplate({ tag: 'tt-deferred-list', props: { list: { count: 1e9, placeholder: 'div', rowCost: 1 } } })), null);
});

test('hostile nested repeats stay responsive on a live surface and in a preview', () => {
	let node: unknown = { tag: 'span', children: ['x'] };
	for (let level = 0; level < 11; level++) node = { tag: 'div', children: [{ ttRepeat: { count: 24, node } }] };
	const started = Date.now();
	assert.ok(resolveDrawing(node));
	assert.ok(resolvePreview(node));
	assert.ok(resolveDrawing({ tag: 'ul', children: [{ ttRepeat: { count: 1e9, node: { tag: 'li', children: ['{n}'] } } }] }));
	assert.ok(Date.now() - started < 2000);
	assert.ok(DRAW_SLICE > 0);
});

test('work that cannot be deferred is stopped by time, never by size', () => {
	let inputs: unknown = 'x';
	for (let level = 0; level < 11; level++) inputs = { ttRepeat: { count: 24, node: [inputs, inputs] } };
	const bomb = { tag: 'button', ttAction: 'run', ttActionInputs: { inputs } };
	assert.throws(() => resolveDrawing(bomb, {}, { holdMs: 50 }), WorkGuardError);
	let clock = 0;
	const guard = createWorkGuard({ holdMs: 100, now: () => clock });
	for (let step = 0; step < 100_000; step++) guard.step();
	clock = 101;
	assert.throws(() => { for (let step = 0; step < 2048; step++) guard.step(); }, WorkGuardError);
	guard.resume();
	for (let step = 0; step < 2048; step++) guard.step();
});

test('a finite tier cuts a live list, its repeats and its total, including later rows', () => {
	const limits = { ...DEFAULT_FEATURE_LIMITS, listItems: 12 };
	assert.equal(everything(resolveDrawing(page, { cards }, { limits })).children.length, 12);
	assert.equal((resolveDrawing({ ttRepeat: { count: 99, node: 'x' } }, {}, { limits: { ...DEFAULT_FEATURE_LIMITS, repeatItems: 24 } }) as unknown[]).length, 24);
	const few = images(everything(resolveDrawing(page, { cards }, { limits: { ...DEFAULT_FEATURE_LIMITS, renderedValues: 6000 } })));
	assert.ok(few.length > 100 && few.length < 1600, `${few.length} images inside a 6,000 value tier`);
	assert.equal(createTemplateResolver({ limits: { ...DEFAULT_FEATURE_LIMITS, renderedChars: 5 } })('{a}', { a: 'abcdefgh' }), 'abcde');
});

test('a keyed list that drew in steps keeps every row in one keyed container', () => {
	const rowCache = new TemplateRowCache();
	const first = resolveDrawing(page, { cards }, { rowCache }) as any;
	const list = deferredListOf(first.children[0])!;
	assert.ok(list, 'the whole list is one deferred container');
	assert.equal(list.count, 80);
	assert.ok(list.ready && list.ready.length > 0 && list.ready.length < 80, `${list.ready?.length} rows ready at once`);
	assert.equal(list.row(0), list.ready[0], 'ready rows are not resolved again');
	assert.equal(list.keys!.length, 80);
	assert.deepEqual(images(everything(first)).map((image) => image.props.src), images(resolveTemplate(page, { cards })).map((image) => image.props.src));
	// Narrowed so every row fits, the list stays in that container: a card that
	// crosses the first-screen boundary keeps its key, and kept rows are reused.
	const narrow = resolveDrawing(page, { cards: cards.slice(0, 3) }, { rowCache }) as any;
	const small = deferredListOf(narrow.children[0])!;
	assert.equal(small.count, 3);
	assert.equal(small.ready!.length, 3);
	assert.deepEqual(small.keys, list.keys!.slice(0, 3));
	assert.equal(small.ready![0], list.ready[0]);
	// A list that never needed steps draws inline, exactly as before.
	const plain = resolveDrawing(page, { cards: cards.slice(0, 3) }, { rowCache: new TemplateRowCache() }) as any;
	assert.equal(plain.children.filter((child: any) => child.tag === 'article').length, 3);
});
