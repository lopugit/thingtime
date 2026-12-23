import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, RouterProvider, useLocation } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import { LiveWebpageView } from '../app/components/Builder/LiveWebpage';
import { MainContent, MainFooter, MainFrame } from '../app/components/Layout/Main';
import type { UseWebpageDraft } from '../app/components/Builder/useWebpage';
import type { WebpageBlock } from '../app/components/Builder/webpageBlocks';

// A synthetic page inside the real page frame and footer (Main.tsx): a toolbar,
// a long list and a map. As in AppLayoutHost, /t/ pages get no frame at all. ?ordinary draws the same blocks without `viewport`.
const ui = (inputs: Record<string, unknown>) => ({ 'data-tt-action': '$ui', 'data-tt-action-inputs': inputs });
const blocks: WebpageBlock[] = [{
	id: 'app', type: 'element', tag: 'section', css: { display: 'flex', 'flex-direction': 'column', height: '100%' }, children: [
		{ id: 'bar', type: 'element', tag: 'div', children: [
			{ id: 'more', type: 'element', tag: 'button', text: 'Raise sheet', props: ui({ op: 'set', scope: 'page', key: 'sheet', value: 180 }) },
			{ id: 'state', type: 'element', tag: 'p', text: 'Sheet: {query.sheet} Tapped: {query.tapped}' }
		] },
		{ id: 'map', type: 'element', tag: 'tt-mapbox', props: {
			vaultId: 'fixture-vault', title: 'Fixture map', height: 200, points: [{ id: 'one', coordinates: [145, -37], label: 'First point' }],
			fitPadding: { bottom: '{query.sheet}', top: 12 }, onSelectState: 'chosen',
			onMapClick: [{ op: 'set', scope: 'page', key: 'tapped', value: 'yes' }, { op: 'set', scope: 'page', key: 'sheet', value: '' }]
		} },
		{ id: 'list', type: 'element', tag: 'div', css: { flex: '1', 'min-height': '0', overflow: 'auto' }, props: { id: 'fixture-list' },
			children: Array.from({ length: 60 }, (_, index): WebpageBlock => ({ id: `row-${index}`, type: 'element', tag: 'p', text: `Row ${index + 1}` })) }
	]
}];

// The same layout as one saved Component whose own root fills the page.
const component = { id: 'fixture-component', crystal: { name: 'List', componentKey: 'fixture-list', render: {
	tag: 'section', props: { style: { height: '100%', display: 'flex', flexDirection: 'column' } }, children: [
		{ tag: 'p', children: ['Header'] },
		{ tag: 'div', props: { id: 'fixture-list', style: { flex: 1, minHeight: 0, overflow: 'auto' } }, children: Array.from({ length: 60 }, (_, index) => ({ tag: 'p', children: [`Row ${index + 1}`] })) }
	]
} } };
// A map in a Component whose marker label reads the selection the marker sets.
const mapComponent = { id: 'fixture-map', crystal: { name: 'Map', componentKey: 'fixture-map', args: [{ name: 'chosen', default: 'none' }, { name: 'tapped', default: 'no' }], render: {
	tag: 'div', children: [
		{ tag: 'tt-mapbox', props: { vaultId: 'fixture-vault', title: 'Component map', height: 200, onSelectState: 'chosen', onMapClick: { op: 'set', key: 'tapped', value: 'yes' },
			points: [{ id: 'one', coordinates: [145, -37], label: 'Stop {chosen}' }] } },
		{ tag: 'p', children: ['Chosen {chosen}, background {tapped}'] },
		{ tag: 'p', children: ['Row 1'] }
	]
} } };
const mapBlocks: WebpageBlock[] = [{ id: 'app', type: 'component', component: 'fixture-map' }];
const componentBlocks: WebpageBlock[] = [{ id: 'app', type: 'component', component: 'fixture-list', css: { height: '100%' } }];
// The same Component as the flexible part of a fixed-height column on a page.
const boxed = (css: Record<string, string>): WebpageBlock[] => [{
	id: 'column', type: 'element', tag: 'section', props: { id: 'fixture-column' }, css: { display: 'flex', 'flex-direction': 'column', height: '400px' }, children: [
		{ id: 'title', type: 'element', tag: 'p', text: 'Fixed column' },
		{ id: 'part', type: 'component', component: 'fixture-list', css: { flex: '1', 'min-height': '0', ...css } }
	]
}];

function Fixture() {
	const search = new URLSearchParams(useLocation().search);
	const single = search.has('component');
	const display = search.get('boxed');
	const drawn = display ? boxed(display === 'grid' ? { display, 'grid-template-rows': 'minmax(0, 1fr)' } : { display }) : search.has('map') ? mapBlocks : single ? componentBlocks : blocks;
	const componentsByRef = { 'fixture-list': component, 'fixture-map': mapComponent };
	const draft = {
		resolved: {
			page: {
				id: 'fixture-app', author: { id: 'fixture-owner' }, updatedAt: '2026-12-23T00:00:00.000Z', acl: ['tt:user'],
				crystal: { name: 'Fixture app', blocks: drawn, ...(search.has('ordinary') ? {} : { viewport: 'app' }) }
			},
			source: 'user', componentsByRef
		},
		blocks: drawn, componentsByRef, loading: false, error: false, dirty: false, save: async (options: unknown) => {
			(window as any).fixtureSaved = options;
			return { ok: true, id: 'fixture-app' };
		}
	} as unknown as UseWebpageDraft;
	return <LiveWebpageView builderPageId={window.location.pathname === '/builder' ? 'fixture-app' : undefined} draft={draft} />;
}

const page = <MainFrame><MainContent><Fixture /></MainContent><MainFooter /></MainFrame>;
// A viewer's saved app layout can put its own block beside the page frame.
const LayoutBlock = () => new URLSearchParams(useLocation().search).has('layoutblock') ? <div id="layout-block" style={{ height: 120 }}>Layout block</div> : null;
const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user: { id: 'fixture-owner', accountKind: 'user' }, dataPlane: 'home' }),
	children: [{ path: '/p/:id', element: <>{page}<LayoutBlock /></> }, { path: '/t/:id', element: <Fixture /> }, { path: '/builder', element: page },
		{ path: '/elsewhere', element: <MainFrame><MainContent><h1>Another page</h1></MainContent><MainFooter /></MainFrame> }]
}]);
(window as any).fixtureNavigate = (to: string) => router.navigate(to);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {} } };
createRoot(document.getElementById('root')!).render(<React.StrictMode><ChakraProvider>
	<ThingtimeContext.Provider value={settings as React.ContextType<typeof ThingtimeContext>}>
		<RouterProvider router={router} />
	</ThingtimeContext.Provider>
</ChakraProvider></React.StrictMode>);
