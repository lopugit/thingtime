import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DEFAULT_FEATURE_LIMITS } from '../../api/utils/subscriptions/featureLimits';
import { isPageStateInput, localFieldInput, reducePageState } from '../Actions/localUiAction';
import { resolveTemplate } from '../ComponentsLibrary/componentTemplate';
import { CarouselPositions, carouselSlides } from './ComponentCarousel';
import { LiveTemplate, useThingSource } from './liveComponent';
import { WebpageRuntimeProvider } from './webpageRuntime';

// The browser half (typing, selecting and toggling on a built page) is
// scripts/test-large-pages-ui.mjs.
const items = [
	{ id: 'a', title: 'Red boat', price: 900, year: 2019, tags: ['sail'], sold: false },
	{ id: 'b', title: 'Blue boat', price: 12000, year: 2023, tags: ['motor'], sold: true },
	{ id: 'c', title: 'Green canoe', price: 400, year: 2021, tags: ['paddle'], sold: false },
	{ id: 'd', title: 'Boat trailer', year: 2020, tags: [], sold: false }
];
const list = {
	arg: 'items', node: '{item.id}', empty: 'none',
	where: [
		{ path: 'price', op: 'lte', valueArg: 'query.max', any: ['0'] },
		{ path: 'sold', op: 'eq', value: false },
		{ path: 'tags', op: 'includes', valueArg: 'query.tag', any: 'all' }
	],
	search: { valueArg: 'query.q', paths: ['title'] },
	sort: { valueArg: 'query.sort', options: { cheap: { path: 'price' }, dear: { path: 'price', dir: 'desc' }, new: [{ path: 'year', dir: 'desc' }] } }
};
const ids = (query: Record<string, string>) => {
	const drawn = resolveTemplate({ ttEach: list }, { items, query });
	return Array.isArray(drawn) ? drawn.join('') : drawn;
};

test('where, search and sort re-evaluate from page state', () => {
	assert.equal(ids({}), 'acd', 'an unset filter does not narrow the list');
	assert.equal(ids({ max: '500' }), 'c', 'an item with no price is not "up to $500"');
	assert.equal(ids({ max: '0', tag: 'all' }), 'acd', 'the "any" choices do not narrow the list');
	assert.equal(ids({ tag: 'sail' }), 'a');
	assert.equal(ids({ q: 'boat RED' }), 'a');
	assert.equal(ids({ sort: 'cheap' }), 'cad', 'unknown values sort last');
	assert.equal(ids({ sort: 'dear' }), 'acd');
	assert.equal(ids({ sort: 'new' }), 'cda');
	assert.equal(ids({ q: 'nothing like it' }), 'none');
	assert.equal(resolveTemplate({ ttCount: { arg: 'items', where: list.where } }, { items, query: { max: '1000' } }), 2);
	const many = { ttEach: { arg: 'items', node: '{item.id}', where: { path: 'id', op: 'in', valueArg: 'query.ids' } } };
	assert.deepEqual(resolveTemplate(many, { items, query: { ids: '["b","d"]' } }), ['b', 'd']);
	assert.equal((resolveTemplate(many, { items, query: { ids: '[]' } }) as unknown[]).length, 4);
});

test('one control change updates only its own page state', () => {
	let state: Record<string, string> = { view: 'grid' };
	const change = (input: Record<string, unknown>) => { assert.ok(isPageStateInput({ scope: 'page', ...input })); state = reducePageState(state, { scope: 'page', ...input }); };
	change({ op: 'set', key: 'max', value: 500 });
	change({ op: 'toggle', key: 'fav' });
	assert.deepEqual(state, { view: 'grid', max: '500', fav: 'true' });
	change({ op: 'toggle', key: 'fav' });
	change({ op: 'cycle', key: 'sort', values: ['cheap', 'new'] });
	assert.deepEqual(state, { view: 'grid', max: '500', fav: 'false', sort: 'cheap' });
	change({ op: 'reset', keys: ['max', 'fav', 'sort'] });
	assert.deepEqual(state, { view: 'grid' });
	for (const key of ['key', 'mode', 'viewer', '__proto__', 'a.b']) assert.equal(reducePageState(state, { scope: 'page', op: 'set', key, value: 'x' }), state, key);
	assert.equal(reducePageState(state, { op: 'set', key: 'more', value: 'x' }, { ...DEFAULT_FEATURE_LIMITS, pageStateValues: 1 }), state, 'a finite tier is enforced');
	assert.equal(isPageStateInput({ op: 'set', key: 'draft', value: 'x' }), false, 'existing component-only controls are unchanged');
});

test('an emptied number filter clears instead of becoming zero, and component state keeps its old reading', () => {
	const field = { type: 'number', value: '' } as HTMLInputElement;
	assert.equal(localFieldInput(field, { scope: 'page', key: 'max' }).value, '');
	assert.equal(localFieldInput(field, { key: 'max' }).value, 0);
	assert.equal(localFieldInput({ type: 'checkbox', checked: true } as HTMLInputElement, { scope: 'page', key: 'fav' }).value, true);
});

function Bound({ render }: { render: unknown }) {
	const { scope } = useThingSource({ source: null, cacheId: 'test', argValues: {}, interactive: true });
	return <LiveTemplate render={render} scope={{ items, ...scope }} interactive />;
}
const drawPage = (search: string) => {
	const filters = { tag: 'select', props: { name: 'max', value: '{query.max}' }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'max' }, children: [{ tag: 'option', props: { value: '' }, children: ['Any'] }, { tag: 'option', props: { value: '500' }, children: ['500'] }] };
	const cards = { tag: 'ul', children: [{ ttEach: { ...list, node: { tag: 'li', children: ['{item.title}'] }, empty: 'none' } }] };
	const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: <ChakraProvider><WebpageRuntimeProvider pageId="page" pageKey={null} suiteKey={null} source="user"><Bound render={filters} /><Bound render={cards} /></WebpageRuntimeProvider></ChakraProvider> }], {
		initialEntries: [`/p/page${search}`], hydrationData: { loaderData: { root: { user: { id: 'owner' } } } }
	});
	try { return renderToStaticMarkup(<RouterProvider router={router} />); } finally { router.dispose(); }
};

test('a filters component and a separate list component read the same page state', () => {
	const all = drawPage('');
	assert.match(all, /Red boat/);
	const cheap = drawPage('?max=500');
	assert.match(cheap, /<option value="500" selected="">/);
	assert.match(cheap, /Green canoe/);
	assert.doesNotMatch(cheap, /Red boat/);
});

test('a carousel mounts the current slide and its neighbours only', () => {
	assert.deepEqual(carouselSlides(1300, 0, 0, true), [0]);
	assert.deepEqual(carouselSlides(1300, 5, 1, true), [5, 6, 4]);
	assert.deepEqual(carouselSlides(1300, 0, 1, true), [0, 1, 1299]);
	assert.deepEqual(carouselSlides(1300, 0, 1, false), [0, 1]);
	assert.deepEqual(carouselSlides(2, 0, 5, true).sort(), [0, 1]);
	const positions = new CarouselPositions();
	let heard = 0;
	const stop = positions.subscribe('photos-a', () => heard++);
	positions.move({ op: 'slide', carousel: 'photos-a', to: '7' });
	positions.move({ op: 'slide', carousel: 'photos-b', by: 1 });
	positions.move({ op: 'slide', carousel: 'photos-a', to: 'x' });
	assert.deepEqual([positions.get('photos-a'), positions.get('photos-b'), heard], [7, 1, 1]);
	stop();
});
