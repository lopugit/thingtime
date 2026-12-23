import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { buildComponentsByRef, WebpageBlocksRenderer } from '../app/components/Builder/WebpageBlocksRenderer';
import { PageActionSurface } from '../app/components/Builder/PageActionSurface';
import { templateToBlocks } from '../app/components/Builder/templateBlocks';
import { WebpageRuntimeProvider } from '../app/components/Builder/webpageRuntime';
import type { WebpageBlock } from '../app/components/Builder/webpageBlocks';

// One synthetic map, drawn as a saved Component (/p/fixture-map), as the blocks
// it expands into (?expanded) and without marker children (?pins).
const search = new URLSearchParams(window.location.search);
const marker = [
	{ tag: 'strong', children: ['{point.label} on {day}'] },
	// In its own element, so the field below keeps its place (and its draft).
	{ tag: 'div', children: [{ ttIf: { arg: 'point.selected', then: { tag: 'em', children: ['Chosen'] } } }] },
	{ tag: 'p', children: [{ ttExpr: ['concat', 'Note: ', '{item.crystal.note}'] }] },
	{ tag: 'input', props: { name: 'note', defaultValue: '{item.crystal.note}', 'aria-label': 'Note for {point.label}' } },
	{ tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'query', scope: 'page', params: { stop: '{point.id}' } }, props: { type: 'button' }, children: ['Show {point.label}'] },
	{ tag: 'button', ttAction: 'fixture-visit', ttActionInputs: { stop: '{point.id}' }, props: { type: 'button' }, children: ['Visit {point.label}'] }
];
const render = { tag: 'section', children: [
	{ tag: 'p', children: ['Open stop: {query.stop}'] },
	{ tag: 'tt-mapbox', props: { title: 'Component map', height: 480, vaultId: 'synthetic-vault', favouritesSource: { action: 'fixture-stops' }, selectedFavouriteId: '{query.stop}' }, ...(search.has('pins') ? {} : { children: marker }) }
] };
const componentsByRef = buildComponentsByRef({
	refs: { 'fixture-map': 'fixture-map' },
	components: [{ id: 'fixture-map', crystal: { args: [{ name: 'day', type: 'string', default: 'Monday' }], render } }]
});
let next = 0;
const blocks: WebpageBlock[] = search.has('expanded')
	? [{ id: 'expanded', type: 'element', tag: 'div', args: { day: 'Monday' }, children: templateToBlocks(render, (kind) => `${kind}-${++next}`) }]
	: [{ id: 'map', type: 'component', component: 'fixture-map', args: {} }];

const Fixture = () => (
	<ChakraProvider>
		<WebpageRuntimeProvider pageId="fixture-map" pageKey={null} suiteKey={null} source="user" shared={false}>
			<PageActionSurface actionEnabled><WebpageBlocksRenderer blocks={blocks} componentsByRef={componentsByRef} interactive /></PageActionSurface>
		</WebpageRuntimeProvider>
	</ChakraProvider>
);
const router = createBrowserRouter([{ id: 'root', path: '/p/:id', element: <Fixture />, loader: () => ({ dataPlane: 'home', user: { id: 'fixture-owner', username: 'fixture-owner' } }) }]);
createRoot(document.getElementById('root')!).render(<RouterProvider router={router} />);
