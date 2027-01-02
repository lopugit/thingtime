import React from 'react';

import { requireThingtimeCapability } from '~/api/utils/capabilities/requireCapability.client';
import { useLopu } from '~/components/Lopu/useLopu';

export type SecretRow = { id: string; label: string; createdAt: string; updatedAt: string };
export type EndpointRow = {
	id: string;
	label: string;
	provider: 'vercel' | 'generic';
	origin: string;
	secretId: string;
	allowedPathPrefixes: string[];
	allowRead: boolean;
	writeMode: 'none' | 'create-only' | 'write';
};
export type AuditRow = { id: string; endpointId: string; operation: string; path: string; status: number; outcome: string; createdAt: string };

type Metadata = { vaultConfigured: boolean; secrets: SecretRow[]; endpoints: EndpointRow[]; audit: AuditRow[] };

const PATH = '/api/v1/admin/integrations';
// Environments and Integrations stay mounted side by side; a change in one refreshes both.
const CHANGED = 'thingtime-admin-integrations-changed';

/**
 * The admin vault's names, endpoint rules and recent calls. Secret values only
 * travel out, in a direct request: never through useApi or its DevKit log.
 */
export const useAdminIntegrations = () => {
	const lopu = useLopu();
	const [metadata, setMetadata] = React.useState<Metadata | null>(null);
	const [refreshing, setRefreshing] = React.useState(true);
	const [failed, setFailed] = React.useState(false);
	const [busy, setBusy] = React.useState<string | null>(null);
	const pending = React.useRef<AbortController | null>(null);

	const refresh = React.useCallback(async () => {
		pending.current?.abort();
		const controller = new AbortController();
		pending.current = controller;
		setRefreshing(true);
		setFailed(false);
		try {
			const response = await fetch(PATH, {
				headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store',
				redirect: 'error', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(20_000)])
			});
			if ([401, 403].includes(response.status) && !controller.signal.aborted) setMetadata(null);
			const body = response.ok ? await response.json() : null;
			controller.signal.throwIfAborted();
			if (body?.ok !== true) throw new Error('Vault metadata request failed.');
			setMetadata({
				vaultConfigured: body.vaultConfigured === true,
				secrets: body.secrets || [],
				endpoints: body.endpoints || [],
				audit: body.audit || []
			});
		} catch {
			if (!controller.signal.aborted) setFailed(true);
		} finally {
			if (!controller.signal.aborted) setRefreshing(false);
		}
	}, []);

	React.useEffect(() => {
		const onChanged = () => void refresh();
		onChanged();
		window.addEventListener(CHANGED, onChanged);
		return () => {
			window.removeEventListener(CHANGED, onChanged);
			pending.current?.abort();
		};
	}, [refresh]);

	const changed = React.useCallback(() => window.dispatchEvent(new Event(CHANGED)), []);

	const act = async (key: string, payload: Record<string, unknown>, success: string) => {
		setBusy(key);
		try {
			await requireThingtimeCapability('api.admin-integrations', payload.action === 'replace-secret' ? '1.1.0' : '1.0.0');
			const response = await fetch(PATH, {
				method: 'POST', credentials: 'same-origin', cache: 'no-store', redirect: 'error',
				headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
			});
			const body = await response.json().catch(() => null);
			if (!body?.ok) throw new Error(body?.error || 'The change could not be confirmed. Refresh before trying again.');
			lopu({ title: success, status: 'success', duration: 4500 });
			changed();
			return body;
		} catch (error: any) {
			lopu({ title: 'Could not save that change', description: error?.message, status: 'error' });
			return null;
		} finally {
			setBusy(null);
		}
	};

	return { metadata, refreshing, failed, busy, refresh, changed, act };
};
