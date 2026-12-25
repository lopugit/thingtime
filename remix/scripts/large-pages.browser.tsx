import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { DEFAULT_FEATURE_LIMITS } from '../app/api/utils/subscriptions/featureLimits';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';

// Actions run only from content that says what was drawn.
const drawn = { documents: {} };

// Synthetic, account-independent data: 60 cards (or ?cards=N) with 24 photos
// each (1,440), a filters component and a separate list component.
const kinds = ['sail', 'motor', 'paddle'];
const cards = Number(new URLSearchParams(location.search).get('cards')) || 60;
const items = Array.from({ length: cards }, (_, index) => ({
	id: `item-${index}`, title: `Boat ${index}`, kind: kinds[index % 3], price: 1000 + ((index * 37) % 60) * 100, saved: index % 5 === 0,
	// A nested row replaces `item`, so each photo carries its card's id.
	photos: Array.from({ length: 24 }, (_, photo) => ({ card: `item-${index}`, src: `/photo/${index}/${photo}.svg` }))
}));
(window as any).largePageFixture = { runs: 0, api: { v1: { actions: { run: async () => { (window as any).largePageFixture.runs++; return { status: 'ok', result: { items } }; } } } } };

const field = (key: string, extra: Record<string, unknown> = {}) => ({ ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key, ...extra } });
const option = (value: string, label: string) => ({ tag: 'option', props: { value }, children: [label] });
const filters = {
	tag: 'fieldset', children: [
		{ tag: 'select', props: { 'aria-label': 'Kind', value: '{query.kind}' }, ...field('kind'), children: [option('', 'Any kind'), ...kinds.map((kind) => option(kind, kind))] },
		{ tag: 'select', props: { 'aria-label': 'Sort', value: '{query.sort}' }, ...field('sort'), children: [option('', 'Newest'), option('cheap', 'Cheapest')] },
		{ tag: 'input', props: { type: 'search', 'aria-label': 'Search', value: '{query.q}' }, ...field('q') },
		{ tag: 'label', children: [{ tag: 'input', props: { type: 'checkbox', checked: { ttIf: { arg: 'query.saved', then: true, else: false } } }, ...field('saved') }, 'Saved only'] },
		{ tag: 'button', props: { type: 'button' }, ttAction: '$ui', ttActionInputs: { op: 'reset', scope: 'page', keys: ['kind', 'sort', 'q', 'saved'] }, children: ['Clear'] }
	]
};
const where = [{ path: 'kind', valueArg: 'query.kind' }, { path: 'saved', valueArg: 'query.saved', any: ['false'] }];
const search = { valueArg: 'query.q', paths: ['title'] };
const list = {
	tag: 'section', children: [
		{ tag: 'p', props: { role: 'status' }, children: [{ ttCount: { arg: 'result.items', where, search } }, ' boats'] },
		{ ttEach: { arg: 'result.items', where, search, sort: { valueArg: 'query.sort', options: { cheap: { path: 'price' } } }, empty: { tag: 'p', children: ['No boats'] }, node: {
			tag: 'article', props: { className: 'card' }, children: [
				{ tag: 'h2', children: ['{item.title}'] }, { tag: 'p', props: { className: 'price' }, children: ['{item.price}'] },
				{ tag: 'tt-carousel', props: { name: '{item.id}', label: '{item.title} photos', preload: 1 }, children: [{ ttEach: { arg: 'item.photos', node: { tag: 'img', props: { src: '{item.src}', alt: '', style: { width: '100%', height: 220, objectFit: 'cover' } } } } }] },
				{ tag: 'div', props: { className: 'thumbs', style: { display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 4 } }, children: [{ ttEach: { arg: 'item.photos', node: {
					tag: 'button', props: { type: 'button', 'aria-label': 'Photo {n}' }, ttAction: '$ui', ttActionInputs: { op: 'slide', carousel: '{item.card}', to: '{index}' },
					children: [{ tag: 'img', props: { src: '{item.src}?thumb', alt: '', style: { width: '100%', height: 44, objectFit: 'cover' } } }]
				} } }] }
			]
		} } }
	]
};
const blocks = [{ id: 'filters', type: 'component', component: 'filters' }, { id: 'list', type: 'component', component: 'list', source: { action: 'list-boats' } }] as any;
const componentsByRef = { filters: { id: 'filters', crystal: { name: 'Filters', render: filters } }, list: { id: 'list', crystal: { name: 'List', render: list } } } as any;
const finite = new URLSearchParams(location.search).get('finite');
const limits = finite ? { ...DEFAULT_FEATURE_LIMITS, listItems: Number(finite) } : undefined;
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<WebpageRuntimeProvider pageId="page" pageKey={null} suiteKey={null} source="user" limits={limits} drawn={drawn}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive /></PageActionSurface>
		</WebpageRuntimeProvider>
	</ChakraProvider>
) }], { initialEntries: ['/p/page'] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
