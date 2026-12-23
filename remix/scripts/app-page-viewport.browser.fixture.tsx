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
// a long list and a map. ?ordinary draws the same blocks without `viewport`.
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
const componentBlocks: WebpageBlock[] = [{ id: 'app', type: 'component', component: 'fixture-list', css: { height: '100%' } }];

function Fixture() {
	const search = new URLSearchParams(useLocation().search);
	const single = search.has('component');
	const drawn = single ? componentBlocks : blocks;
	const componentsByRef = single ? { 'fixture-list': component } : {};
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
const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user: { id: 'fixture-owner', accountKind: 'user' }, dataPlane: 'home' }),
	children: [{ path: '/p/:id', element: page }, { path: '/t/:id', element: page }, { path: '/builder', element: page },
		{ path: '/elsewhere', element: <MainFrame><MainContent><h1>Another page</h1></MainContent><MainFooter /></MainFrame> }]
}]);
(window as any).fixtureNavigate = (to: string) => router.navigate(to);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {} } };
createRoot(document.getElementById('root')!).render(<React.StrictMode><ChakraProvider>
	<ThingtimeContext.Provider value={settings as React.ContextType<typeof ThingtimeContext>}>
		<RouterProvider router={router} />
	</ThingtimeContext.Provider>
</ChakraProvider></React.StrictMode>);
