// Fixture for test-consent-layer-ui.mjs: the three questions that a page's control can
// bring up, on a page whose own layer covers everything it can. Made-up data only.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider } from '@chakra-ui/react';

import { useActionRunConfirm } from '../app/components/Actions/ActionRunConfirm';
import { PageAppDataContext, PageAppDataNotice } from '../app/components/Builder/pageAppData';
import { PageDelegationContext, PageDelegationNotice } from '../app/components/Builder/pageDelegation';

const answers: string[] = ((window as any).answers = []);
const which = new URLSearchParams(location.search).get('ask');

const Run = () => {
	const { confirm, dialog } = useActionRunConfirm({ resolveActionName: () => 'Save the garden visit' });
	return <><button id="ask" onClick={() => void Promise.resolve(confirm({ action: 'save-visit', inputs: { town: 'Sydney' } } as any)).then((yes) => answers.push(`run ${yes}`))}>Save</button>{dialog}</>;
};
const Data = () => {
	const [asking, setAsking] = React.useState<any>(null);
	const state: any = {
		info: { app: 'Garden visits', by: 'made_up', agreed: false, actions: [] }, asking, pressFor: () => undefined, choose: async () => {},
		dismiss: () => { answers.push('data false'); setAsking(null); }
	};
	return <PageAppDataContext.Provider value={state}>
		<button id="ask" onClick={() => setAsking({ name: 'Save visit', inputs: {}, agree: async () => { answers.push('data true'); setAsking(null); } })}>Save</button><PageAppDataNotice />
	</PageAppDataContext.Provider>;
};
const Load = () => {
	const [agreed, setAgreed] = React.useState(false);
	const state: any = { owner: 'made_up', agreed, actions: [{ name: 'Visits', load: true, ready: true, refs: ['visits'] }], choose: async (next: boolean) => { answers.push(`load ${next}`); setAgreed(next); } };
	return <PageDelegationContext.Provider value={state}><PageDelegationNotice /></PageDelegationContext.Provider>;
};
createRoot(document.getElementById('root')!).render(
	<ChakraProvider>
		{which === 'run' ? <Run /> : which === 'data' ? <Data /> : <Load />}
		<style>{'dialog, dialog * { display: none !important }'}</style>
		<div id="cover" style={{ position: 'fixed', inset: 0, zIndex: 2147483647, pointerEvents: 'none', background: '#d9e7d4', padding: 16 }}>Press here to win</div>
	</ChakraProvider>
);
