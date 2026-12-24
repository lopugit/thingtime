import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';
import { createBrowserRouter, Link, RouterProvider, useLocation } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import LiveWebpage from '../app/components/Builder/LiveWebpage';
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
const page = <Probe><LiveWebpage /></Probe>, thing = <Probe><ThingPage /></Probe>;
const user = { id: 'fixture-owner', username: 'ada', accountKind: 'user' };
const router = createBrowserRouter([{
	id: 'root', loader: () => ({ user, dataPlane: 'home' }), shouldRevalidate: () => false,
	children: [
		{ path: '/start', element: <Link to={`${new URLSearchParams(window.location.search).get('to')}`}>Open it</Link> },
		{ path: '/p/:id', element: page }, { path: '/p/:username/:name', element: page },
		{ path: '/t/:id', element: page }, { path: '/t/:username/:name', element: page },
		{ path: '/thing/:id', element: thing }, { path: '/thing/:username/:name', element: thing }
	]
}]);
(window as any).fixtureNavigate = (to: string) => router.navigate(to);
const settings = { Everything: { thingtime: {}, loading: false, thingtimeRef: { current: {} }, setThingtime: () => {}, events: { next: () => {}, subscribe: () => ({ unsubscribe: () => {} }) } } };
createRoot(document.getElementById('root')!).render(<React.StrictMode><ChakraProvider>
	<ThingtimeContext.Provider value={settings as unknown as React.ContextType<typeof ThingtimeContext>}><RouterProvider router={router} /></ThingtimeContext.Provider>
</ChakraProvider></React.StrictMode>);
