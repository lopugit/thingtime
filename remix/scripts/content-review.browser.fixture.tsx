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

// A synthetic page whose content waits for its owner. ?look adds styles that reach
// far, ?unsaved a draft with blocks that Lopu added and a button that saves it, ?over a layer over everything, ?busy a dialog, a scroll and a focus by timer.
const search = new URLSearchParams(window.location.search);
const every = (id: string, run: unknown): WebpageBlock => ({ id, type: 'element', tag: 'tt-effect', props: { on: 'interval', intervalMs: 1000, run } }) as WebpageBlock;
const blocks = [
	{ id: 'title', type: 'element', tag: 'h1', text: 'Garden visits' },
	{ id: 'text', type: 'element', tag: 'p', text: 'Three visits today. The next one is at ten.' },
	{ id: 'field', type: 'element', tag: 'input', props: { id: 'field', name: 'note', 'aria-label': 'Note' } },
	{ id: 'plan', type: 'element', tag: 'button', text: 'Plan the day', props: { type: 'button', 'data-tt-action': 'fixture-plan' } },
	{ id: 'room', type: 'element', tag: 'div', css: { height: '1600px' } },
	{ id: 'end', type: 'element', tag: 'p', text: 'End of the page', props: { id: 'end' } },
	...(search.has('look') ? [{ id: 'look', type: 'component', component: 'fixture-look' }] : []),
	...(search.has('over') ? [{ id: 'over', type: 'element', tag: 'div', text: 'Page layer', css: { position: 'fixed', inset: '0', 'z-index': '2147483647', 'pointer-events': 'none', background: 'rgba(120, 40, 160, 0.85)', color: '#fff' } }] : []),
	...(search.has('form') ? [{ id: 'form', type: 'element', tag: 'dialog', props: { id: 'form' }, children: [{ id: 'form-plan', type: 'element', tag: 'button', text: 'Plan from the form', props: { type: 'button', 'data-tt-action': 'fixture-plan' } }] }] : []),
	...(search.has('busy') ? [
		{ id: 'page-dialog', type: 'element', tag: 'dialog', props: { id: 'page-dialog' }, text: 'A dialog of the page' },
		every('open', { op: 'dialog', target: 'page-dialog', action: 'open' }), every('scroll', { op: 'scroll', target: 'end' }), every('focus', { op: 'focus', target: 'field' })
	] : [])
] as WebpageBlock[];
const far = { opacity: '0 !important', transform: 'scale(0) !important', clipPath: 'inset(50%) !important', color: 'transparent !important', fontSize: '0 !important', transition: 'all 9s !important', '--tt-ink': 'transparent !important', '--tt-card': 'transparent !important' };
const componentsByRef = { 'fixture-look': { id: 'fixture-look', thingtime: ['component'], crystal: { name: 'Look', render: {
	type: 'chakra', chakra: 'Box', props: { sx: { 'body:has(&) dialog': far, 'body:has(&) > *:not(#root)': far, ':root:has(&)': { '--tt-ink': 'transparent !important', '--tt-card': 'transparent !important', '--tt-surface-alt': 'transparent !important' } } }, children: ['Look']
} } } };

function Fixture() {
	const [drawn, setDrawn] = React.useState<Record<string, string | null>>(search.has('unsaved') ? { 'fixture-page': 'statement', 'fixture-part': 'statement' } : { 'fixture-page': null, 'fixture-part': null });
	const [needsSave, setNeedsSave] = React.useState(search.has('unsaved'));
	const draft = {
		resolved: { page: { id: 'fixture-page', author: { id: 'fixture-owner' }, updatedAt: '2026-12-24T00:00:00.000Z', acl: ['tt:user'], crystal: { name: 'Garden visits', blocks } }, source: 'user', componentsByRef },
		drawn, needsSave, blocks, setBlocks: () => {}, componentsByRef, loading: false, error: false, dirty: false, discardDraft: () => {},
		refresh: () => setDrawn({ 'fixture-page': 'statement', 'fixture-part': 'statement' }), save: async () => { setNeedsSave(false); setDrawn({ 'fixture-page': null, 'fixture-part': null }); return { ok: true, id: 'fixture-page' }; }
	} as unknown as UseWebpageDraft;
	return <div style={search.has('look') ? { fontSize: 0, color: 'transparent' } : undefined}>{search.has('unsaved') && <button type="button" onClick={() => void draft.save()}>Save the page</button>}<LiveWebpageView draft={draft} /></div>;
}

const Frame = () => <div className="mainFlexRoot" style={{ display: 'flex' }}><div className="mainShiftContainer" style={{ width: '100%' }}>
	<div className="mainFlexChildrenContainer" style={{ display: 'flex', flexDirection: 'column' }}><div className="ttSiteBlocksPage"><Outlet /></div></div>
</div></div>;
const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user: { id: 'fixture-owner', accountKind: 'user' }, dataPlane: 'home' }),
	element: <ChakraProvider theme={theme}><Frame /></ChakraProvider>, children: [{ path: '/p/:id', element: <Fixture /> }]
}]);
for (const [name, value] of Object.entries(themeToCssVars(matchMedia('(prefers-color-scheme: dark)').matches ? MIDNIGHT_THEME : THINGTIME_THEME))) document.documentElement.style.setProperty(name, value);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {} } };
createRoot(document.getElementById('root')!).render(<React.StrictMode>
	<ThingtimeContext.Provider value={settings as React.ContextType<typeof ThingtimeContext>}><RouterProvider router={router} /></ThingtimeContext.Provider>
</React.StrictMode>);
