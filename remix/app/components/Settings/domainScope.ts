import { DNS_RECORD_TYPES, normalizeRecordName, type DnsRecord, type DnsRecordType, type DomainsView } from '~/api/utils/domains/dnsRecords';

// Pure display state for Settings → Account → Your domain. The block document
// binds to these fields; nothing here writes or reads storage.

export type DomainDraft = { id: string | null; type: DnsRecordType; name: string; value: string; ttl: string };
export const EMPTY_DOMAIN_DRAFT: DomainDraft = { id: null, type: 'A', name: '', value: '', ttl: '' };
export const draftOfRecord = (record: DnsRecord): DomainDraft =>
	({ id: record.id, type: record.type, name: record.name, value: record.value, ttl: record.ttl === 1 ? '' : String(record.ttl) });

const VALUE_HELP: Record<DnsRecordType, { placeholder: string; hint: string }> = {
	A: { placeholder: '203.0.113.10', hint: 'The IPv4 address of your server.' },
	AAAA: { placeholder: '2001:db8::10', hint: 'The IPv6 address of your server.' },
	CNAME: { placeholder: 'my-app.example.com', hint: 'The host name your hosting service gave you.' },
	TXT: { placeholder: 'verification=abc123', hint: 'Any text. Services use it to check that the name is yours.' },
	MX: { placeholder: '10 mail.example.com', hint: 'Priority, then the mail server.' },
	SRV: { placeholder: '10 5 25565 play.example.com', hint: 'Priority, weight, port, then the host. Name it after the service, like _game._udp.' },
	CAA: { placeholder: '0 issue "letsencrypt.org"', hint: 'Flags, tag, then who may issue certificates.' }
};

/** Accepts only a complete view; anything else is a cache miss or an invalid server reply. */
export const parseDomainsView = (value: unknown): DomainsView | null => {
	const view = value as Partial<DomainsView> | null;
	if (!view || typeof view !== 'object' || typeof view.available !== 'boolean' || !Array.isArray(view.records)) return null;
	if (view.domain !== null && typeof view.domain !== 'string') return null;
	if (view.allowance !== null && typeof view.allowance !== 'number') return null;
	const records = view.records.filter((record) => !!record && [record.id, record.type, record.name, record.host, record.value].every((part) => typeof part === 'string'));
	return { domain: view.domain, available: view.available, allowance: view.allowance, records };
};

const ttlLabel = (ttl: number) =>
	ttl === 1 ? '' : ttl % 3600 === 0 ? `Cached for ${ttl / 3600} h` : ttl % 60 === 0 ? `Cached for ${ttl / 60} min` : `Cached for ${ttl} s`;

export const domainScope = (input: {
	view: DomainsView | null;
	draft: DomainDraft | null;
	draftError: string;
	busy: boolean;
	loading: boolean;
	error: string | null;
	confirmingId: string | null;
}) => {
	const { view, draft } = input;
	const domain = view?.domain ?? '';
	const count = view?.records.length ?? 0;
	const allowance = view ? view.allowance : 0;
	const included = allowance !== 0;
	const full = allowance !== null && count >= allowance;
	const usable = !!view && view.available && !!domain;
	const editing = draft !== null && draft.id !== null;
	const name = draft ? normalizeRecordName(draft.name, domain) : '';
	const notice = !view ? ''
		: !view.domain ? 'Your username has characters that a web address cannot use, so it has no domain.'
		: !included ? (count ? 'Your plan no longer includes a domain. These records keep working. You can delete them, but not add or change them.' : 'Your plan does not include this domain. Compare the plans to see which ones do.')
		: !view.available ? 'Domains are not set up on this Thingtime server yet.'
		: full ? 'You have used every record in your plan. Delete one to add another.'
		: '';
	return {
		busy: input.busy || input.loading,
		saving: input.busy,
		coldLoading: input.loading && !view,
		error: input.error,
		domain,
		hasDomain: !!domain,
		notice,
		usage: !usable || !included ? '' : allowance === null ? `${count} ${count === 1 ? 'record' : 'records'}` : `${count} of ${allowance} records used`,
		empty: usable && included && count === 0 && !draft,
		canAdd: usable && included && !full && !draft,
		formOpen: usable && included && draft !== null,
		formTitle: editing ? 'Edit record' : 'Add a record',
		saveLabel: editing ? 'Save record' : 'Add record',
		type: draft?.type ?? 'A',
		name: draft?.name ?? '',
		value: draft?.value ?? '',
		ttl: draft?.ttl ?? '',
		address: name === null ? 'Use letters, numbers and hyphens, with dots between parts.' : name ? `${name}.${domain}` : domain,
		valuePlaceholder: VALUE_HELP[draft?.type ?? 'A'].placeholder,
		valueHint: VALUE_HELP[draft?.type ?? 'A'].hint,
		draftError: input.draftError,
		hasRows: count > 0,
		rows: (view?.records ?? []).map((record) => ({
			id: record.id,
			type: record.type,
			host: record.host,
			value: record.value,
			ttl: ttlLabel(record.ttl),
			confirming: input.confirmingId === record.id,
			idle: input.confirmingId !== record.id,
			editable: usable && included
		}))
	};
};

