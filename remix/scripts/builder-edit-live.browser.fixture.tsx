import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router';
import { theme } from '~/Providers/Chakra/theme';
import { MIDNIGHT_THEME, THINGTIME_THEME, themeToCssVars } from '~/theme/tokens';
import { ThingtimeContext } from '~/Providers/ThingtimeProvider';
import { LiveWebpageView } from '~/components/Builder/LiveWebpage';
import type { UseWebpageDraft } from '~/components/Builder/useWebpage';
import type { WebpageBlock } from '~/components/Builder/webpageBlocks';

// A synthetic app page for the Builder's Edit mode: its activation makes the
// day it shows, a mount effect picks the first view, one list has 51 rows, one
// has none, and the two views are branches of a condition.
const ui = (inputs: unknown) => ({ type: 'button', 'data-tt-action': '$ui', 'data-tt-action-inputs': inputs });
const view = (value: string) => ui({ op: 'set', scope: 'page', key: 'view', value, persist: 'local' });
const list = (action: string) => ({ transparent: true, templateEach: true, source: { action, itemsPath: 'items' } });
const ordinary: WebpageBlock[] = [
	{ id: 'first-view', type: 'element', tag: 'tt-effect', props: { on: 'mount', run: { op: 'set', scope: 'page', key: 'ready', value: 'yes' } } },
	{ id: 'count-mounts', type: 'element', tag: 'tt-effect', props: { on: 'mount', run: { op: 'increment', scope: 'page', key: 'mounts' } } },
	{ id: 'mounts', type: 'element', tag: 'p', text: 'Mounted {query.mounts}' },
	{ id: 'title', type: 'element', tag: 'h1', text: 'Garden visits' },
	{ id: 'day', type: 'element', tag: 'p', text: 'Day {query.dayId}, ready {query.ready}, size {query.size}' },
	{ id: 'views', type: 'element', tag: 'div', css: { display: 'flex', gap: '8px' }, children: [
		{ id: 'show-list', type: 'element', tag: 'button', text: 'Visits', props: view('list') },
		{ id: 'show-map', type: 'element', tag: 'button', text: 'Map', props: view('map') },
		{ id: 'write', type: 'element', tag: 'button', text: 'Plan again', props: { type: 'button', 'data-tt-action': 'fixture-write' } },
		{ id: 'away', type: 'element', tag: 'a', text: 'Help', props: { href: '/elsewhere' } }
	] },
	{ id: 'linked', type: 'element', tag: 'a', props: { href: '/elsewhere' }, children: [{ id: 'linked-name', type: 'element', tag: 'strong', text: 'Open {query.dayId}' }] },
	{ id: 'link-list', type: 'element', tag: 'a', text: 'List link', props: { href: '?view=list' } },
	{ id: 'step-list', type: 'element', tag: 'button', text: 'List step', props: ui({ op: 'query', params: { view: 'list' }, merge: true }) },
	{ id: 'step-back', type: 'element', tag: 'button', text: 'Back', props: ui({ op: 'back' }) },
	{ id: 'choose', type: 'element', tag: 'tt-change', props: { inputPath: 'value', 'data-tt-action': '$ui', 'data-tt-action-inputs': { op: 'set', scope: 'page', key: 'size', persist: 'local' } }, children: [
		{ id: 'size', type: 'element', tag: 'select', props: { name: 'value', 'aria-label': 'Size' }, children: [
			{ id: 'small', type: 'element', tag: 'option', text: 'Small', props: { value: 'small' } },
			{ id: 'large', type: 'element', tag: 'option', text: 'Large', props: { value: 'large' } }
		] }
	] },
	{ id: 'note', type: 'element', tag: 'input', props: { name: 'note', 'aria-label': 'Note' } },
	{ id: 'secret', type: 'element', tag: 'p', text: 'Hidden on the page', props: { hidden: true } },
	{ id: 'map-view', type: 'condition', condition: { arg: 'query.view', equals: 'map' }, children: [
		{ id: 'map-title', type: 'element', tag: 'h2', text: 'Map of visits' },
		{ id: 'map', type: 'element', tag: 'tt-mapbox', props: { vaultId: 'fixture-vault', title: 'Visits map', height: 200, points: [{ id: 'one', coordinates: [145, -37], label: 'First visit' }] } }
	] },
	{ id: 'list-view', type: 'condition', condition: { arg: 'query.view', equals: 'map', negate: true }, children: [
		{ id: 'list-title', type: 'element', tag: 'h2', text: 'All visits' },
		{ id: 'visits', type: 'collection', props: list('fixture-visits'), children: [
			{ id: 'row', type: 'element', tag: 'article', css: { display: 'flex', gap: '12px', 'align-items': 'center', padding: '8px 0', 'border-bottom': '1px solid var(--tt-border, #ddd)' }, children: [
				{ id: 'row-let', type: 'element', tag: 'div', wrap: { ttLet: { bind: { label: { ttExpr: ['concat', 'Stop ', '{item.id}'] } } } }, children: [
					{ id: 'row-label', type: 'element', tag: 'small', text: '{label}' }
				] },
				{ id: 'row-name', type: 'element', tag: 'strong', text: '{item.name}' },
				{ id: 'row-chip', type: 'component', component: 'fixture-chip', argBindings: { street: '{item.street}' } },
				{ id: 'row-done', type: 'element', tag: 'button', text: 'Done', props: { type: 'button', 'data-tt-action': 'fixture-write', 'data-tt-action-inputs': { id: '{item.id}' } } }
			] }
		] }
	] },
	{ id: 'late', type: 'collection', props: list('fixture-none'), children: [
		{ id: 'late-row', type: 'element', tag: 'p', text: 'Late: {item.name}' },
		{ id: 'late-empty', type: 'element', tag: 'p', part: 'empty', text: 'Nothing is late' }
	] },
	{ id: 'end', type: 'element', tag: 'p', text: 'End of the page' }
];
// The same visits on a page that fills the screen: a map as high as the page
// beside a panel whose list scrolls in its own region.
const app: WebpageBlock[] = [{ id: 'app', type: 'element', tag: 'section', css: { height: '100%', display: 'flex' }, children: [
	{ id: 'app-map', type: 'element', tag: 'tt-mapbox', css: { flex: '1', 'min-width': '0', height: '100%' }, props: { vaultId: 'fixture-vault', title: 'Visits map', height: '100%', points: [{ id: 'one', coordinates: [145, -37], label: 'First visit' }] } },
	{ id: 'app-panel', type: 'element', tag: 'aside', css: { width: '50%', 'max-width': '320px', height: '100%', display: 'flex', 'flex-direction': 'column' }, children: [
		{ id: 'app-title', type: 'element', tag: 'h1', text: 'Day {query.dayId}', css: { 'font-size': '20px', padding: '12px' } },
		{ id: 'app-list', type: 'element', tag: 'div', css: { flex: '1', 'min-height': '0', overflow: 'auto', padding: '0 12px' }, children: [
			{ id: 'app-visits', type: 'collection', props: list('fixture-visits'), children: [
				{ id: 'app-row', type: 'element', tag: 'article', css: { padding: '12px 0', 'border-bottom': '1px solid var(--tt-border, #ddd)' }, children: [
					{ id: 'app-name', type: 'element', tag: 'strong', text: '{item.name}' },
					{ id: 'app-if', type: 'condition', condition: { arg: 'item.id', equals: '30' }, children: [{ id: 'app-next', type: 'element', tag: 'p', text: 'Next stop' }] }
				] }
			] }
		] }
	] }
] }];
// Dialogs, a container that was just added, and a block with its own source.
const extras: WebpageBlock[] = [
	{ id: 'extras-title', type: 'element', tag: 'h1', text: 'Extras' },
	{ id: 'open-help', type: 'element', tag: 'button', text: 'Open help', props: ui({ op: 'dialog', target: 'help', action: 'open' }) },
	{ id: 'help-block', type: 'element', tag: 'tt-dialog', props: { id: 'help', trigger: false, title: 'Help' }, children: [{ id: 'help-text', type: 'element', tag: 'p', text: 'How this works' }] },
	{ id: 'welcome-block', type: 'element', tag: 'tt-dialog', props: { id: 'welcome', autoOpen: true, closeDisabled: true, title: 'Welcome' }, children: [{ id: 'welcome-text', type: 'element', tag: 'p', text: 'Read this first' }] },
	{ id: 'spacer', type: 'element', tag: 'div' },
	{ id: 'empty', type: 'element', tag: 'div', css: { display: 'flex', 'flex-direction': 'column' }, children: [] },
	{ id: 'sourced', type: 'element', tag: 'div', source: { action: 'fixture-today' }, children: [
		{ id: 'sourced-open', type: 'element', tag: 'button', text: 'Mark', props: ui({ op: 'set', key: 'marked', value: 'yes' }) },
		{ id: 'sourced-text', type: 'element', tag: 'p', text: 'Marked: {marked}' }
	] }
] as WebpageBlock[];
// Two markers in one place and one apart, with the page's own label for the two.
const overlap = [
	{ id: 'stops', type: 'element', tag: 'tt-mapbox', props: { vaultId: 'fixture-vault', title: 'Stops map', height: 240, markerOverlap: 'group', points: [
		{ id: 'one', coordinates: [145.02, -37.06], label: 'Stop 1' }, { id: 'two', coordinates: [145.025, -37.06], label: 'Stop 2' }, { id: 'three', coordinates: [145.2, -37.14], label: 'Stop 3' }
	] }, children: [
		{ id: 'stop', type: 'element', tag: 'button', text: '{point.label}', props: { type: 'button' } },
		{ id: 'stops-label', type: 'element', tag: 'span', part: 'overlap', text: '{markerGroup.count} stops' }
	] }
] as WebpageBlock[];
// The two in one place, on a map with no room for their grid.
const overlapSame = overlap.map((block) => ({ ...block, css: { width: '120px' }, props: { ...block.props, height: 60, points: ['Stop 1', 'Stop 2'].map((label) => ({ id: label, coordinates: [145.02, -36.99], label })) } })) as WebpageBlock[];
const componentsByRef = { 'fixture-chip': { id: 'fixture-chip', thingtime: ['component'], crystal: {
	name: 'Street', args: [{ name: 'street', type: 'string' }], render: { tag: 'span', children: [{ tag: 'em', children: ['{street}'] }] }
} } };

function Fixture() {
	const [search] = React.useState(() => new URLSearchParams(window.location.search));
	const fills = search.has('app');
	const saved = fills ? app : search.has('extras') ? extras : search.get('overlap') === 'same' ? overlapSame : search.has('overlap') ? overlap : ordinary;
	const [revision, setRevision] = React.useState(0);
	const [setup, setSetup] = React.useState('fixture-today');
	(window as any).fixtureSetup = setSetup;
	const [saving, setSaving] = React.useState(false);
	(window as any).fixtureSaving = setSaving;
	const [blocks, setBlocks] = React.useState(saved);
	(window as any).fixtureBlocks = blocks;
	const inBuilder = window.location.pathname === '/builder';
	const draft = {
		resolved: {
			page: { id: 'fixture-visits', author: { id: 'fixture-owner' }, updatedAt: new Date(Date.UTC(2026, 11, 23) + revision).toISOString(), acl: ['tt:user'], crystal: {
				name: 'Garden visits', ...(fills ? { viewport: 'app' } : {}), blocks: saved, ...(search.has('still') ? {} : { activationAction: { action: setup, cadence: 'open', queryResult: { dayId: 'day.id' } } })
			} },
			source: 'user', componentsByRef
		},
		blocks, setBlocks, componentsByRef, loading: false, error: false, dirty: blocks !== saved, ...(saving ? { history: { saving, recoverable: [] } } : {}),
		discardDraft: () => setBlocks(saved), refresh: () => {}, save: async (options: unknown) => { (window as any).fixtureSaved = JSON.stringify({ blocks, options }); setRevision((value) => value + 1); return { ok: true, id: 'fixture-visits' }; }
	} as unknown as UseWebpageDraft;
	return <LiveWebpageView builderPageId={inBuilder ? 'fixture-visits' : undefined} draft={draft} />;
}

// The page frame that Main.tsx puts around a page.
const Frame = () => <div className="mainFlexRoot" style={{ display: 'flex' }}><div className="mainShiftContainer" style={{ width: '100%' }}>
	<div className="mainFlexChildrenContainer" style={{ display: 'flex', flexDirection: 'column' }}><div className="ttSiteBlocksPage"><Outlet /></div><footer className="thingtimeFooter">Footer</footer></div>
</div></div>;

const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user: { id: 'fixture-owner', accountKind: 'user' }, dataPlane: 'home' }),
	element: <ChakraProvider theme={theme}><Frame /></ChakraProvider>,
	children: [{ path: '/p/:id', element: <Fixture /> }, { path: '/builder', element: <Fixture /> }, { path: '/elsewhere', element: <h1>Another page</h1> }]
}]);
const dark = matchMedia('(prefers-color-scheme: dark)').matches;
for (const [name, value] of Object.entries(themeToCssVars(dark ? MIDNIGHT_THEME : THINGTIME_THEME))) document.documentElement.style.setProperty(name, value);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {} } };
// StrictMode runs every mount effect twice, so the page that counts them goes without.
const Mode = new URLSearchParams(window.location.search).has('still') ? React.Fragment : React.StrictMode;
createRoot(document.getElementById('root')!).render(<Mode>
	<ThingtimeContext.Provider value={settings as React.ContextType<typeof ThingtimeContext>}>
		<RouterProvider router={router} />
	</ThingtimeContext.Provider>
</Mode>);
