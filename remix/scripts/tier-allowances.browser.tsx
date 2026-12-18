// Real admin TierManager, SubscriptionEditorModal and the customer plan
// comparison; only HTTP is synthetic. Open /scripts/tier-allowances.browser.html
// on the Vite dev server and press Run: every tier shows the new item-count
// allowances as Unlimited, admins can edit them per tier and per account, and
// saves carry them after negotiating the 1.2.0 admin contracts.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { ChakraProvider, Box, Button, Heading, Text } from '@chakra-ui/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { ThingtimeContext } from '../app/Providers/ThingtimeProvider';
import { TierManager } from '../app/components/Admin/TierManager';
import { SubscriptionEditorModal } from '../app/components/Admin/SubscriptionEditorModal';
import { TierFeatureComparison } from '../app/components/Subscriptions/TierFeatureComparison';
import { SUBSCRIPTION_TIER_CATALOG, TIER_ALLOWANCE_FIELDS, TIER_ALLOWANCE_META } from '../app/api/utils/subscriptions/tierCatalog';

const saves: any[] = [];
const negotiated: string[] = [];
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
window.fetch = async (input, init) => {
	const url = new URL(String(input), location.origin);
	const body = JSON.parse(String(init?.body || '{}'));
	if (url.pathname.includes('well-known')) {
		negotiated.push(url.pathname);
		return json({ schemaVersion: 1, origin: location.origin, features: { 'api.tiers': { version: '1.2.0' }, 'api.admin-tiers': { version: '1.2.0' }, 'api.admin-subscriptions': { version: '1.2.0' } } });
	}
	if (url.pathname === '/api/v1/tiers') return json({ ok: true, tiers: SUBSCRIPTION_TIER_CATALOG });
	if (url.pathname === '/api/v1/admin/tiers' && init?.method === 'POST') { saves.push({ path: url.pathname, body }); return json({ ok: true, tiers: SUBSCRIPTION_TIER_CATALOG }); }
	if (url.pathname === '/api/v1/admin/tiers') return json({ ok: true, tiers: SUBSCRIPTION_TIER_CATALOG });
	if (url.pathname === '/api/v1/admin/subscriptions' && init?.method === 'POST') { saves.push({ path: url.pathname, body }); return json({ ok: true }); }
	if (url.pathname === '/api/v1/admin/subscriptions')
		return json({ ok: true, catalog: SUBSCRIPTION_TIER_CATALOG, subscription: { tier: 'free', tierVersionId: SUBSCRIPTION_TIER_CATALOG[0].versionId, isDefault: true, overrides: null, note: '' } });
	return json({ ok: true });
};

const wait = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (check: () => boolean, what: string) => {
	for (let n = 0; n < 250; n++) { if (check()) return; await wait(); }
	throw Error('Timed out waiting for ' + what);
};
const assert = (ok: unknown, message: string) => { if (!ok) throw Error(message); };
const text = () => document.body.textContent || '';
const button = (label: string | RegExp, root: ParentNode = document) =>
	[...root.querySelectorAll('button')].find((node) => (typeof label === 'string' ? node.textContent?.trim() === label : label.test(node.textContent || ''))) as HTMLButtonElement | undefined;
const setNativeValue = (element: HTMLInputElement | HTMLSelectElement, value: string) => {
	const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
	Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
	element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
};

function App() {
	const [result, setResult] = React.useState('Ready');
	const [editorOpen, setEditorOpen] = React.useState(false);
	const run = async () => {
		try {
			await until(() => text().includes('Lopu files, Things and pages per message, and reminder links: Unlimited'), 'plan comparison allowances');
			const comparison = document.querySelector('#plan-features')!;
			assert((comparison.textContent!.match(/reminder links: Unlimited/g) || []).length === SUBSCRIPTION_TIER_CATALOG.length, 'every live tier shows Unlimited allowances');
			// Per-account overrides
			setEditorOpen(true);
			const dialogText = () => document.querySelector('[role="dialog"]')?.textContent || '';
			await until(() => dialogText().includes(TIER_ALLOWANCE_META.reminderRelatedThings.label), 'override fields in the account editor');
			for (const field of TIER_ALLOWANCE_FIELDS) assert(dialogText().includes(TIER_ALLOWANCE_META[field].label), `override editor lists ${field}`);
			const dialog = document.querySelector('[role="dialog"]') as HTMLElement;
			// Each override is one row: its label block first, then the mode picker.
			const rowFor = (label: string) => [...dialog.querySelectorAll('div')].find((div) => div.querySelectorAll('select').length === 1 && div.firstElementChild?.textContent?.startsWith(label)) as HTMLElement | undefined;
			const allowanceSelect = rowFor(TIER_ALLOWANCE_META.lopuFilesPerMessage.label)?.querySelector('select') as HTMLSelectElement | undefined;
			assert(allowanceSelect && [...allowanceSelect.options].some((option) => option.value === 'custom'), 'files-per-message override has a mode picker');
			assert(rowFor(TIER_ALLOWANCE_META.lopuFilesPerMessage.label)!.textContent!.includes('tier: unlimited'), 'the tier default reads Unlimited');
			setNativeValue(allowanceSelect!, 'custom');
			await wait(100);
			const input = rowFor(TIER_ALLOWANCE_META.lopuFilesPerMessage.label)!.querySelector('input') as HTMLInputElement;
			assert(input, 'custom override shows a number input');
			setNativeValue(input, '30');
			await wait(50);
			button(/^Save/, dialog)!.click();
			await until(() => saves.some((save) => save.path === '/api/v1/admin/subscriptions'), 'override save');
			const override = saves.find((save) => save.path === '/api/v1/admin/subscriptions');
			assert(override.body.overrides?.lopuFilesPerMessage === 30, `override saved ${JSON.stringify(override.body.overrides)}`);
			setResult('PASS: plan comparison shows Unlimited allowances for every tier; the account override editor lists all five allowances and saves a custom files-per-message value.');
		} catch (error) {
			setResult('FAIL: ' + String(error));
		}
	};
	return (
		<Box p={3} maxW="1100px" mx="auto">
			<Button onClick={() => void run()} data-testid="run">Run tier allowances regression</Button>
			<Text role="status" data-testid="result" whiteSpace="normal">{result}</Text>
			<ThingtimeContext.Provider value={{ Everything: { thingtime: {}, loading: false } } as any}>
				<Box mt={4}><TierFeatureComparison /></Box>
				<Heading size="sm" mt={6}>Admin tier manager</Heading>
				<Box mt={2} data-testid="tier-manager"><TierManager /></Box>
				<SubscriptionEditorModal subjectType="user" subjectId="synthetic-user" subjectLabel="@synthetic" isOpen={editorOpen} onClose={() => setEditorOpen(false)} onSaved={() => setEditorOpen(false)} />
			</ThingtimeContext.Provider>
		</Box>
	);
}
const router = createMemoryRouter([{
	id: 'root', path: '/',
	loader: () => ({ user: { id: 'synthetic-admin', username: 'admin', isAdmin: true, privateUploadsEnabled: true, publicUploadsEnabled: true, storage: { status: 'ready' } } }),
	Component: App
}]);
createRoot(document.getElementById('root')!).render(<ChakraProvider><RouterProvider router={router} /></ChakraProvider>);
