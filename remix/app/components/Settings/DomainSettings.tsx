import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Box } from '@chakra-ui/react';

import { DNS_RECORD_TYPES, parseDnsRecord, type DomainChange, type DomainsView } from '~/api/utils/domains/dnsRecords';
import { useLopu } from '~/components/Lopu/useLopu';
import { readLocalCache, writeLocalCache } from '~/hooks/localCache';
import { useApi } from '~/hooks/useApi';
import { TransientBlockHost } from '../Builder/TransientBlockHost';
import { WebpageBlocksRenderer } from '../Builder/WebpageBlocksRenderer';
import { SettingsDocumentHost } from './SettingsDocumentHost';
import { DOMAIN_BLOCKS } from './domainBlocks';
import { domainScope, draftOfRecord, EMPTY_DOMAIN_DRAFT, parseDomainsView, type DomainDraft } from './domainScope';

const cacheKeyFor = (userId: string) =>
	`tt-domains:${typeof window === 'undefined' ? '' : window.location.origin}:${userId}`;

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

export function DomainSettings({ userId }: { userId: string }) {
	const api = useApi().v1.domains;
	const lopu = useLopu();
	const cacheKey = cacheKeyFor(userId);
	const [view, setView] = useState<DomainsView | null>(() => parseDomainsView(readLocalCache(cacheKey)));
	const [loading, setLoading] = useState(true);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [draft, setDraft] = useState<DomainDraft | null>(null);
	const [draftError, setDraftError] = useState('');
	const [confirmingId, setConfirmingId] = useState<string | null>(null);
	const request = useRef<AbortController | null>(null);
	const changing = useRef(false);
	const refs = useRef({ api, lopu });
	refs.current = { api, lopu };

	const accept = useCallback((value: unknown) => {
		const next = parseDomainsView(value);
		if (!next) throw new Error('Thingtime returned an unexpected reply.');
		setView(next);
		writeLocalCache(cacheKey, next);
	}, [cacheKey]);

	const load = useCallback(async () => {
		if (changing.current) return;
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		setLoading(true);
		try {
			const result = await refs.current.api.get({ signal: controller.signal });
			if (controller.signal.aborted) return;
			accept(result);
			setError(null);
		} catch (cause) {
			// Keep the last-known records on screen; say why they may be stale.
			if (!controller.signal.aborted) setError(errorMessage(cause, 'Could not load your domain.'));
		} finally {
			if (request.current === controller) {
				request.current = null;
				setLoading(false);
			}
		}
	}, [accept]);

	useEffect(() => {
		void load();
		return () => {
			request.current?.abort();
			request.current = null;
		};
	}, [load]);

	/** Null when the change was saved, otherwise the reason it was not. */
	const change = async (body: DomainChange): Promise<string | null> => {
		// A change returns the fresh list, so it supersedes a background load.
		request.current?.abort();
		const controller = new AbortController();
		request.current = controller;
		changing.current = true;
		setBusy(true);
		setLoading(false);
		try {
			const result = await refs.current.api.change(body, { signal: controller.signal });
			if (controller.signal.aborted) return '';
			accept(result);
			setError(null);
			return null;
		} catch (cause) {
			return controller.signal.aborted ? '' : errorMessage(cause, 'The change was not saved. Try again.');
		} finally {
			changing.current = false;
			if (request.current === controller) request.current = null;
			setBusy(false);
		}
	};

	const openForm = (next: DomainDraft) => {
		setConfirmingId(null);
		setDraftError('');
		setDraft(next);
		requestAnimationFrame(() => document.getElementById('domain-name-field-input')?.focus());
	};
	const edit = (part: Partial<DomainDraft>) => {
		setDraftError('');
		setDraft((current) => current && { ...current, ...part });
	};

	const save = async () => {
		if (!draft || !view?.domain || changing.current) return;
		const { id, ...fields } = draft;
		const parsed = parseDnsRecord(fields, view.domain);
		if (parsed.ok === false) return setDraftError(parsed.error);
		const refused = await change({ operation: 'save', ...(id ? { id } : {}), ...fields, ttl: parsed.payload.ttl });
		if (refused !== null) return setDraftError(refused);
		setDraft(null);
		refs.current.lopu({ title: id ? 'Record saved' : 'Record added', description: `It can take a few minutes for ${parsed.payload.name} to work everywhere.`, status: 'success', duration: 4000 });
	};

	const remove = async (id: string) => {
		if (changing.current) return;
		const refused = await change({ operation: 'delete', id });
		if (refused !== null) return void refs.current.lopu({ title: 'Record not deleted', description: refused, status: 'error', duration: 6000 });
		setConfirmingId(null);
		if (draft?.id === id) setDraft(null);
		refs.current.lopu({ title: 'Record deleted', status: 'success', duration: 4000 });
	};

	const scope = useMemo(
		() => ({ domain: domainScope({ view, draft, draftError, busy, loading, error, confirmingId }) }),
		[view, draft, draftError, busy, loading, error, confirmingId]
	);

	return (
		<Box id="domains" width="100%" scrollMarginTop="calc(var(--tt-nav-clearance, 54px) + 16px)">
			<SettingsDocumentHost documentKey="domains" defaultDocument={DOMAIN_BLOCKS} scopeKey={userId} title="Your domain layout" layoutEditingDisabled={busy} clearMobileLaunchers>
				{({ blocks, chrome, editing }) => (
					<TransientBlockHost scopeKey={userId} scope={scope} enabled={!editing} actions={{
						'domain.reload': () => load(),
						'domain.add': () => openForm(EMPTY_DOMAIN_DRAFT),
						'domain.edit': ({ inputs }) => {
							const record = view?.records.find((entry) => entry.id === inputs.id);
							if (record) openForm(draftOfRecord(record));
						},
						'domain.type': ({ value }) => {
							const type = DNS_RECORD_TYPES.find((entry) => entry === value);
							if (type) edit({ type });
						},
						'domain.name': ({ value }) => { if (typeof value === 'string') edit({ name: value }); },
						'domain.value': ({ value }) => { if (typeof value === 'string') edit({ value }); },
						'domain.ttl': ({ value }) => { if (typeof value === 'string') edit({ ttl: value }); },
						'domain.save': save,
						'domain.cancel': () => setDraft(null),
						'domain.delete-ask': ({ inputs }) => { if (typeof inputs.id === 'string') setConfirmingId(inputs.id); },
						'domain.delete-cancel': () => setConfirmingId(null),
						'domain.delete': ({ inputs }) => { if (typeof inputs.id === 'string') return remove(inputs.id); }
					}}>
						<WebpageBlocksRenderer blocks={blocks} componentsByRef={{}} chrome={chrome} interactive={!editing} bare />
					</TransientBlockHost>
				)}
			</SettingsDocumentHost>
		</Box>
	);
}
