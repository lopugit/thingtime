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
// it expands into (?expanded), without marker children (?pins), with its button
// handed in through a child template's slot (?slot) and with a marker that takes
// long to work out (?heavy). ?paged has pins and an Action button, over a source
// of three pages.
const search = new URLSearchParams(window.location.search);
const marker = [
	{ tag: 'strong', children: ['{point.label} on {day}'] },
	// In its own element, so the field below keeps its place (and its draft).
	{ tag: 'div', children: [{ ttIf: { arg: 'point.selected', then: { tag: 'em', children: ['Chosen'] } } }] },
	{ tag: 'p', children: [{ ttExpr: ['concat', 'Note: ', '{item.crystal.note}'] }] },
	{ tag: 'input', props: { name: 'note', defaultValue: '{item.crystal.note}', 'aria-label': 'Note for {point.label}' } },
	{ tag: 'input', props: { name: 'guest', required: true, defaultValue: '{item.crystal.guest}', 'aria-label': 'Guest for {point.label}' } },
	{ tag: 'button', ttAction: 'fixture-visit', ttActionInputs: { stop: '{point.id}' }, props: { type: 'button' }, children: ['Visit {point.label}'] },
	{ tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'query', scope: 'page', params: { stop: '{point.id}' } }, props: { type: 'button' }, children: ['Show {point.label}'] },
	{ tag: 'button', ttAction: '$ui', ttActionInputs: { op: 'query', scope: 'page', form: true, params: { note: null } }, props: { type: 'button' }, children: ['Keep {point.label}'] }
];
const visit = { tag: 'button', ttAction: 'fixture-visit', ttActionInputs: { stop: '{point.id}', row: '{item.id}' }, props: { type: 'button' }, children: ['Visit {point.label}'] };
const inner = search.has('heavy') ? [{ tag: 'b', props: { title: { ttRepeat: { count: 200_000, node: '{point.id}' } } }, children: ['{point.label}'] }]
	: search.has('slot') ? [{ ttSlot: 'default' }] : marker;
const mapNode = { tag: 'tt-mapbox', props: { title: 'Component map', height: 480, vaultId: 'synthetic-vault', favouritesSource: { action: 'fixture-stops' }, selectedFavouriteId: '{query.stop}' }, ...(search.has('pins') || search.has('paged') ? {} : { children: inner }) };
const render = search.has('slot')
	? { tag: 'section', ttTemplates: { frame: mapNode }, children: [{ ttUse: 'frame', children: [visit] }] }
	: { tag: 'section', children: [{ tag: 'p', children: ['Open stop: {query.stop}. Kept: {query.note}'] }, ...(search.has('paged') ? [{ tag: 'button', ttAction: 'fixture-visit', props: { type: 'button' }, children: ['Save'] }] : []), mapNode] };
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
