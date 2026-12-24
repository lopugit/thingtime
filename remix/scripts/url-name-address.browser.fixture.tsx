import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, Link, Outlet, RouterProvider, ScrollRestoration, useLocation } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import LiveWebpage from '../app/components/Builder/LiveWebpage';
import { useWebpageDraft } from '../app/components/Builder/useWebpage';
import { useThingAddress } from '../app/components/Sharing/useThingAddress';
import { scrollRestorationKey } from '../app/components/Shell/scrollRestorationKey';
import { TimelineProvider } from '../app/timeline/TimelineProvider';
import ThingPage from '../app/routes/thing';

// The real /p, /t and /thing pages, on the same routes as app/routes.tsx. The
// probe lists every location the router reports: a change of address that is no
// navigation adds none.
const seen: string[] = ((window as any).fixtureLocations = []);
function Probe({ children }: { children: React.ReactNode }) {
	const location = useLocation();
	React.useEffect(() => { seen.push(location.key); }, [location.key]);
	return <>{children}</>;
}
// /p shows a page only; ?draft edits it, as an editor that is open by its name does.
function Draft() {
	const refresh = React.useRef<() => void>(() => undefined);
	const { reference, onOpen } = useThingAddress(undefined, () => refresh.current());
	const global = new URLSearchParams(useLocation().search).get('draft') === 'global';
	const draft = useWebpageDraft(React.useMemo(() => global ? { kind: 'global' as const } : { kind: 'id' as const, id: reference! }, [global, reference]));
	refresh.current = draft.refresh;
	const page = draft.resolved?.page;
	React.useEffect(() => onOpen(page, draft.dirty), [onOpen, page, draft.dirty]);
	(window as any).fixtureSave = draft.save;
	(window as any).fixtureReset = draft.resetToDefault;
	// The save of a render that has not drawn the edit before it.
	(window as any).fixtureEditAndSave = () => { draft.setBlocks([{ id: 'mine', type: 'text', text: 'Mine' }]); return draft.save(); };
	return <>
		<p id="fixture-draft">{`${page?.id} ${draft.dirty ? 'dirty' : 'clean'} ${draft.loading ? 'loading' : 'ready'}: ${draft.blocks.map((block) => block.id).join(',')}`}</p>
		<button onClick={() => draft.setBlocks([{ id: 'mine', type: 'text', text: 'Mine' }])}>Change blocks</button>
		<button onClick={draft.discardDraft}>Discard</button>
	</>;
}
const PublicPage = () => new URLSearchParams(useLocation().search).has('draft') ? <Draft /> : <LiveWebpage />;
const page = <Probe><PublicPage /></Probe>, thing = <Probe><ThingPage /></Probe>;
const BuilderFixture = () => <TimelineProvider><LiveWebpage builderPageId={new URLSearchParams(useLocation().search).get('page')!} /></TimelineProvider>;
const user = { id: 'fixture-owner', username: 'ada', accountKind: 'user' };
const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user, dataPlane: 'home' }), shouldRevalidate: () => false,
	// As in AppLayoutHost. ?tall gives the page its height before its data arrives.
	element: <div style={{ minHeight: new URLSearchParams(window.location.search).has('tall') ? 4000 : undefined }}><Outlet /><ScrollRestoration getKey={scrollRestorationKey} /></div>,
	children: [
		{ path: '/start', element: <Link to={`${new URLSearchParams(window.location.search).get('to')}`}>Open it</Link> },
		{ path: '/p/:id', element: page }, { path: '/p/:username/:name', element: page },
		{ path: '/t/:id', element: page }, { path: '/t/:username/:name', element: page },
		{ path: '/builder', element: <BuilderFixture /> },
		{ path: '/thing/:id', element: thing }, { path: '/thing/:username/:name', element: thing }
	]
}]);
(window as any).fixtureNavigate = (to: string) => router.navigate(to);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {}, events: { next: () => {}, subscribe: () => ({ unsubscribe: () => {} }) } } };
createRoot(document.getElementById('root')!).render(<React.StrictMode><ChakraProvider>
	<ThingtimeContext.Provider value={settings as unknown as React.ContextType<typeof ThingtimeContext>}><RouterProvider router={router} /></ThingtimeContext.Provider>
</ChakraProvider></React.StrictMode>);
