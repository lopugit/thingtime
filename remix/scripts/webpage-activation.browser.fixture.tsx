import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, RouterProvider, useLocation } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import LiveWebpage, { LiveWebpageView } from '../app/components/Builder/LiveWebpage';
import { useWebpageDraft, type UseWebpageDraft } from '../app/components/Builder/useWebpage';
import type { WebpageBlock } from '../app/components/Builder/webpageBlocks';

const setup = new URLSearchParams(window.location.search);
/** Three sources, of which one names the key that the activation sets. */
const sourceBlocks = (kind: string): WebpageBlock[] => [
	{ id: 'title', type: 'element', tag: 'h1', text: 'Daily workspace' },
	{ id: 'manual', type: 'element', tag: 'button', text: 'Choose different record',
		props: { 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'query', scope: 'page', params: { selectedId: 'manual' } } } },
	...(kind === 'list' ? [
		{ id: 'list', type: 'component', component: 'list' },
		// The argument names the key; the Component's own source reads the argument.
		{ id: 'bound', type: 'component', component: 'bound', argBindings: { itemId: '{query.selectedId}' } }
	] : [{ id: 'selected', type: 'element', tag: 'p', text: 'Selected: {result.name} ({state})',
		source: { action: 'read-selected', inputs: { id: '{query.selectedId}' } } }]) as WebpageBlock[],
	{ id: 'today', type: 'element', tag: 'p', text: 'Today: {result.name}', source: { action: 'list-today' } },
	{ id: 'other', type: 'element', tag: 'p', text: 'Other: {result.name}', source: { action: 'list-other', inputs: { size: 5 } } }
];
const component = (id: string, render: unknown, more = {}) => ({ id, thingtime: ['component'], crystal: { name: id, render, ...more } });
const componentsByRef = {
	list: component('list', { tag: 'tt-collection', props: { label: 'Entries', empty: 'No entries', size: 'all', hideSearch: true, hideSize: true, hideCount: true,
		source: { action: 'list-entries', inputs: { parent: '{query.selectedId}' } }, itemTemplate: { ttTemplate: { tag: 'span', children: ['Entry {item.name}'] } } } }),
	bound: component('bound', { tag: 'p', children: ['Bound: {result.name}'] }, {
		args: [{ name: 'itemId', type: 'string' }], source: { action: 'read-selected', inputs: { id: '{itemId}' } } })
};
function Fixture() {
	const location = useLocation();
	const edit = location.pathname === '/builder';
	const shared = setup.has('shared');
	const reads = setup.get('reads');
	const [refreshed, setRefreshed] = React.useState(0);
	const blocks: WebpageBlock[] = reads ? sourceBlocks(reads) : [
		{ id: 'title', type: 'element', tag: 'h1', text: 'Daily workspace' },
		{ id: 'selection', type: 'element', tag: 'p', text: 'Selection: {query.selectedId}' },
		{ id: 'manual', type: 'element', tag: 'button', text: 'Choose different record',
			props: { 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'query', scope: 'page', params: { selectedId: 'manual' } } } },
		{ id: 'refresh', type: 'element', tag: 'button', text: 'Refresh displayed data', props: { 'data-tt-action': '$refresh' } },
		{ id: 'end', type: 'element', tag: 'p', text: 'End of the workspace', css: { 'margin-top': '850px' } }
	];
	const revision = '2026-11-08T11:55:00.000Z';
	const refresh = React.useCallback(() => setRefreshed(1), []);
	const draft = {
		resolved: {
			page: {
				id: 'fixture-activation', author: { id: shared ? 'other-account' : 'fixture-owner' },
				updatedAt: revision, acl: [shared ? 'tt:all' : 'tt:user'],
				crystal: { name: 'Daily workspace', blocks, ...(!setup.has('unconfigured') ? {
					activationAction: { action: 'fixture-ensure', cadence: 'day', timeZone: 'Australia/Melbourne',
						dayInput: 'day', ...(setup.has('keyless') ? {} : { queryResult: { selectedId: 'record.id' } }),
						...(setup.has('readAfter') ? { readAfter: setup.getAll('readAfter') } : {}),
						...(setup.has('schedule') ? { cutoffTime: { thingId: 'settings', schemaId: 'settings-schema', field: 'cutoffTime' } } : {}) }
				} : {}) }
			},
			...(setup.has('schedule') ? { activationSchedule: { cutoffTime: '00:00', revision: 'schedule-' + refreshed } } : {}),
			source: shared ? 'system' : 'user', componentsByRef
		},
		refresh,
		blocks, componentsByRef, loading: false, error: false, dirty: false,
		branch: setup.has('branch') ? { id: 'history', name: 'Archived branch', locked: true, componentNotice: 'Historical composition', canRefresh: () => false } : undefined
	} as unknown as UseWebpageDraft;
	return <LiveWebpageView builderPageId={edit ? 'fixture-activation' : undefined} draft={draft} />;
}

/** The real page read (stubbed in the browser script), so that a test counts it. */
function SavedPage({ builder = false }) {
	const draft = useWebpageDraft({ kind: 'id', id: 'fixture-activation' }, { editable: true });
	(window as any).editDraft = () => draft.setBlocks([...draft.blocks, { id: 'typed', type: 'element', tag: 'p', text: 'Not saved yet' }]);
	return <LiveWebpageView builderPageId={builder ? 'fixture-activation' : undefined} draft={draft} />;
}

const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user: { id: 'fixture-owner', username: 'fixture', accountKind: 'user' }, dataPlane: 'home' }),
	children: [{ path: '/p/:id', element: setup.has('named') ? <LiveWebpage /> : setup.has('saved') ? <SavedPage /> : <Fixture /> },
		{ path: '/p/:username/:name', element: <LiveWebpage /> }, { path: '/builder', element: setup.has('saved') ? <SavedPage builder /> : <Fixture /> }]
}]);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {} } };
createRoot(document.getElementById('root')!).render(<React.StrictMode><ChakraProvider>
	<ThingtimeContext.Provider value={settings as React.ContextType<typeof ThingtimeContext>}>
		<RouterProvider router={router} />
	</ThingtimeContext.Provider>
</ChakraProvider></React.StrictMode>);
