import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import { snapDrawerExample, snapSheetExample } from '../app/docs/builderGuide';

// The two ttSnap examples of the Builder guide on a live page, with made-up
// places. Driven by scripts/test-builder-snap-ui.mjs. ?drawer shows the drawer.

const names = ['Harbour steps', 'Glass pavilion', 'Fern gully', 'Old signal box', 'Paper mill', 'Tidal pool', 'North lookout', 'Clay studio', 'Orchard gate', 'Sundial court'];
const items = Array.from({ length: 30 }, (_, index) => ({ id: `place-${index}`, title: `${index + 1}. ${names[index % names.length]}` }));
(window as any).snapFixture = { api: { v1: { actions: { run: async () => ({ status: 'ok', result: { items } }) } } } };

// Another Component that reads the same keys: randomInt rolls again each time it is drawn.
const other = { tag: 'header', props: { style: { position: 'absolute', top: 0, left: 80, right: 0, padding: '16px' } }, children: [
	{ tag: 'h1', props: { style: { fontSize: '20px', fontWeight: 600 } }, children: ['Made-up places'] },
	{ tag: 'p', props: { className: 'stop' }, children: ['Size: {query.sheet}{query.drawer}'] },
	{ tag: 'p', props: { className: 'roll', hidden: true }, children: [{ ttExpr: ['randomInt', 1, 1000000000] }] },
	{ tag: 'button', props: { type: 'button', className: 'off', hidden: true }, ttAction: '$ui', ttActionInputs: { op: 'set', scope: 'page', key: 'wide', value: true }, children: ['Turn dragging off'] }
] };
const render = location.search.includes('drawer') ? snapDrawerExample : snapSheetExample;
const blocks = [
	{ id: 'other', type: 'component', component: 'other', css: { position: 'absolute', width: '100%' } },
	{ id: 'example', type: 'component', component: 'example', source: { action: 'list-places' } }
] as any;
const componentsByRef = { example: { id: 'example', crystal: { name: 'Example', render } }, other: { id: 'other', crystal: { name: 'Other', render: other } } } as any;
// A page runs its sources only with the statements of what it drew.
const drawn = { documents: { 'snap-page': 'made-up statement' } };
const router = createMemoryRouter([{ id: 'root', path: '/p/:id', element: (
	<ChakraProvider>
		<WebpageRuntimeProvider pageId="snap-page" pageKey={null} suiteKey={null} source="user" drawn={drawn}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive /></PageActionSurface>
		</WebpageRuntimeProvider>
	</ChakraProvider>
) }], { initialEntries: ['/p/snap-page'] });
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
