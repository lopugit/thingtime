import { createThingStorageClient } from '../components/Things/thingStorageClient';
import { ThingtimeApiError } from '../hooks/apiFailure';
import { getElectronBridge, selectedDesktopApiOrigin } from '../utils/electronBridge';

/** Sets cloud sync on the account copy, if there is one: the same switch as
 * Sync with cloud / Keep on this device on any other Thing. */
export async function setAccountCloudSync(ownerId: string, thingId: string, cloudSync: boolean, transport?: Parameters<typeof createThingStorageClient>[2]) {
	// The desktop app serves this page from a local origin and forwards API
	// calls to the selected server, so the request must name that server.
	const rendererOrigin = window.location.origin;
	const bridge = getElectronBridge();
	const info = await bridge?.getInfo?.();
	const origin = bridge ? info && selectedDesktopApiOrigin(rendererOrigin, info) : rendererOrigin;
	if (!origin) throw new Error('The selected API server could not be verified.');
	const client = createThingStorageClient(
		{ origin, rendererOrigin, ownerId, dataPlane: 'home' },
		{ signal: AbortSignal.timeout(30_000), assertCurrent: () => {}, onIdentityChange: () => {} },
		transport
	);
	let current;
	try {
		current = await client.read(thingId);
	} catch (error) {
		if (error instanceof ThingtimeApiError && error.status === 404) return;
		throw error;
	}
	if (current.policy.cloudSync === cloudSync) return;
	await client.save({ id: thingId, expectedSourceRevision: current.source.revision, expectedPolicyRevision: current.policy.revision, policy: { cloudSync } });
}
