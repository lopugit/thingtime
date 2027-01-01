import { randomUUID } from 'node:crypto';

import { COLLECTION_SCHEMA_VERSIONS } from '~/schemas/registry';
import { USER_DOMAIN } from '~/utils/thingtimeHosts';
import { toBin } from '../auth/binary';
import { readServerCredential } from '../ciControl/credentialVault';
import { getHomeThingsCollection } from '../mongodb/collections';
import { getSubscription } from '../subscriptions/subscriptions';
import { optionalTierQuota } from '../subscriptions/tierCatalog';
import { domainLabelForUsername, parseDnsRecord, publicDnsRecord, type DnsRecord, type DnsRecordInput, type DomainsView } from './dnsRecords';

// A person's own domain, `<username>.u.thingtime.com`, and every name below it.
//
// The DNS provider holds the records; there is no second copy to drift from it.
// Thingtime stores one protected `user-domain` Thing per account, written with
// its first record. It keeps the name with that account for good: through a
// username change, and after another account takes the old username.
//
// The provider credential can edit all of thingtime.com, so a request never
// supplies a host. `parseDnsRecord` builds each name inside the owner's domain,
// and `ownedRecord` reads a record back before it is changed or deleted.

export const USER_DOMAIN_THINGTIME = 'user-domain';
/** Admin → Platform credentials. Value: {"apiToken":"…","zoneId":"…"}. */
export const DNS_CREDENTIAL_PLATFORM = 'Cloudflare DNS';

const CLOUDFLARE_API = 'https://api.cloudflare.com/client/v4';
const PAGE_SIZE = 500;
const ID = /^[0-9a-f]{32}$/;

type Fail = { ok: false; status: number; error: string };
type Result = Fail | ({ ok: true } & DomainsView);
const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const UNAVAILABLE = 'Domains are not set up on this Thingtime server yet.';

export type DomainOwner = { id: string; username: string };
type Provider = { apiToken: string; zoneId: string };

const readProvider = async (): Promise<Provider | null> => {
	const raw = await readServerCredential(DNS_CREDENTIAL_PLATFORM);
	if (raw === null) return null;
	let value: any;
	try {
		value = JSON.parse(raw);
	} catch {
		value = null;
	}
	// A broken entry is an operator's mistake; the message must not repeat it.
	if (typeof value?.apiToken !== 'string' || !value.apiToken || !ID.test(value?.zoneId)) throw new Error('The Cloudflare DNS credential is not valid.');
	return { apiToken: value.apiToken, zoneId: value.zoneId };
};

export const domainDependencies = {
	things: getHomeThingsCollection,
	provider: readProvider,
	allowance: async (ownerId: string) => {
		const subscription = await getSubscription('user', ownerId);
		return optionalTierQuota(subscription.tier, subscription.effective, 'dnsRecords');
	},
	fetch: (url: string, init: RequestInit) => fetch(url, init),
	now: () => new Date()
};
type Dependencies = typeof domainDependencies;

const callProvider = async (deps: Dependencies, provider: Provider, path: string, init: { method?: string; body?: unknown } = {}): Promise<Fail | { ok: true; body: any }> => {
	let response: Response;
	let body: any;
	try {
		response = await deps.fetch(`${CLOUDFLARE_API}/zones/${provider.zoneId}/dns_records${path}`, {
			method: init.method ?? 'GET',
			redirect: 'error',
			signal: AbortSignal.timeout(15_000),
			headers: { Authorization: `Bearer ${provider.apiToken}`, 'Content-Type': 'application/json' },
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) })
		});
		body = await response.json();
	} catch {
		return fail(502, 'The DNS provider did not answer. Reload to see whether the change was saved.');
	}
	if (response.ok && body?.success === true) return { ok: true, body };
	if (response.status === 404) return fail(404, 'Record not found');
	// 400 is about the record itself, so its reason helps the owner. Any other
	// refusal is about our credential or limits and stays in the log.
	const reason = body?.errors?.[0];
	if (response.status === 400 && typeof reason?.message === 'string') return fail(400, `The DNS provider refused this record: ${reason.message}`);
	console.error('[domains] DNS provider refused a request', response.status, reason?.code);
	return response.status === 429 ? fail(503, 'The DNS provider is busy. Try again in five minutes.') : fail(502, 'The DNS provider could not do this. Try again later.');
};

const listRecords = async (deps: Dependencies, provider: Provider, domain: string): Promise<Fail | { ok: true; records: DnsRecord[] }> => {
	const records: DnsRecord[] = [];
	for (let page = 1; ; page += 1) {
		const query = new URLSearchParams({ 'name.endswith': domain, per_page: String(PAGE_SIZE), page: String(page) });
		const result = await callProvider(deps, provider, `?${query}`);
		if (result.ok === false) return result;
		const rows: unknown[] = Array.isArray(result.body.result) ? result.body.result : [];
		// The suffix filter also matches `other-<domain>`; publicDnsRecord does not.
		records.push(...rows.map((row) => publicDnsRecord(row, domain)).filter((record): record is DnsRecord => record !== null));
		if (rows.length < PAGE_SIZE) break;
	}
	return { ok: true, records: records.sort((a, b) => a.name.localeCompare(b.name) || a.type.localeCompare(b.type) || a.value.localeCompare(b.value)) };
};

const labelKey = (label: string) => toBin(`userDomain:${label}`);
const ownerKey = (ownerId: string) => toBin(`userDomainOwner:${ownerId}`);
const claimOf = async (deps: Dependencies, uniqueKey: ReturnType<typeof toBin>): Promise<any> =>
	(await deps.things()).findOne({ thingtime: USER_DOMAIN_THINGTIME, uniqueKeys: uniqueKey } as any);

/** The account's label: the one it already holds, or the free one its username gives. */
const findLabel = async (owner: DomainOwner, deps: Dependencies): Promise<Fail | { ok: true; label: string | null; claimed: boolean }> => {
	const held = await claimOf(deps, ownerKey(owner.id));
	if (held) return { ok: true, label: String(held.crystal.label), claimed: true };
	const label = domainLabelForUsername(owner.username);
	if (label && (await claimOf(deps, labelKey(label)))) return fail(409, `${label}.${USER_DOMAIN} already belongs to another account.`);
	return { ok: true, label, claimed: false };
};

const claimLabel = async (owner: DomainOwner, label: string, deps: Dependencies): Promise<Fail | null> => {
	const now = deps.now();
	try {
		await (await deps.things()).insertOne({
			shareId: randomUUID(),
			schemaVersion: COLLECTION_SCHEMA_VERSIONS.things,
			thingtime: [USER_DOMAIN_THINGTIME],
			crystal: { label },
			extended: null,
			ownerId: owner.id,
			acl: ['tt:user'],
			targetId: null,
			tags: [],
			uniqueKeys: [labelKey(label), ownerKey(owner.id)],
			storageClass: 'control',
			createdAt: now,
			updatedAt: now
		} as any);
	} catch (error: any) {
		if (error?.code !== 11000) throw error;
		// Two first records at once: fine when this account won the name.
		if ((await claimOf(deps, ownerKey(owner.id)))?.crystal?.label !== label) return fail(409, `${label}.${USER_DOMAIN} already belongs to another account.`);
	}
	return null;
};

type Context = { provider: Provider | null; allowance: number | null; label: string | null; claimed: boolean; domain: string | null };
const contextFor = async (owner: DomainOwner, deps: Dependencies): Promise<Fail | ({ ok: true } & Context)> => {
	const [provider, allowance, found] = await Promise.all([deps.provider(), deps.allowance(owner.id), findLabel(owner, deps)]);
	if (found.ok === false) return found;
	return { ok: true, provider, allowance, label: found.label, claimed: found.claimed, domain: found.label && `${found.label}.${USER_DOMAIN}` };
};

const viewOf = async (context: Context, deps: Dependencies): Promise<Result> => {
	const { provider, domain, allowance } = context;
	const view = { domain, available: provider !== null, allowance };
	if (!provider || !domain || !context.claimed) return { ok: true, ...view, records: [] };
	const listed = await listRecords(deps, provider, domain);
	return listed.ok === false ? listed : { ok: true, ...view, records: listed.records };
};

export const readDomain = async (owner: DomainOwner, deps: Dependencies = domainDependencies): Promise<Result> => {
	const context = await contextFor(owner, deps);
	return context.ok === false ? context : viewOf(context, deps);
};

const ownedRecord = async (deps: Dependencies, provider: Provider, domain: string, id: unknown): Promise<Fail | { ok: true; id: string }> => {
	if (typeof id !== 'string' || !ID.test(id)) return fail(400, 'id is required');
	const found = await callProvider(deps, provider, `/${id}`);
	if (found.ok === false) return found;
	return publicDnsRecord(found.body.result, domain) ? { ok: true, id } : fail(404, 'Record not found');
};

/** Add a record, or replace the one with this id. */
export const saveDnsRecord = async (owner: DomainOwner, input: DnsRecordInput & { id?: unknown }, deps: Dependencies = domainDependencies): Promise<Result> => {
	const context = await contextFor(owner, deps);
	if (context.ok === false) return context;
	const { provider, allowance, label, domain } = context;
	if (!label || !domain) return fail(400, 'Your username has characters that a web address cannot use.');
	if (allowance === 0) return fail(403, 'Your plan does not include a domain.');
	if (!provider) return fail(503, UNAVAILABLE);
	const parsed = parseDnsRecord(input, domain);
	if (parsed.ok === false) return fail(400, parsed.error);

	let path = '';
	if (input.id !== undefined) {
		const owned = await ownedRecord(deps, provider, domain, input.id);
		if (owned.ok === false) return owned;
		path = `/${owned.id}`;
	} else {
		// shortcut: two adds at the same moment can pass this count together; lock the claim row if the allowance becomes billable per record.
		const listed = context.claimed ? await listRecords(deps, provider, domain) : { ok: true as const, records: [] };
		if (listed.ok === false) return listed;
		if (allowance !== null && listed.records.length >= allowance) return fail(403, `Your plan includes ${allowance} DNS ${allowance === 1 ? 'record' : 'records'}. Delete one to add another.`);
		const refused = context.claimed ? null : await claimLabel(owner, label, deps);
		if (refused) return refused;
	}
	// DNS only: the owner's server answers directly and holds its own certificate.
	const saved = await callProvider(deps, provider, path, { method: path ? 'PUT' : 'POST', body: { ...parsed.payload, proxied: false, comment: `Thingtime user ${owner.id}` } });
	return saved.ok === false ? saved : viewOf({ ...context, claimed: true }, deps);
};

/** Works on every plan, so an account that loses its domain can still take records down. */
export const deleteDnsRecord = async (owner: DomainOwner, id: unknown, deps: Dependencies = domainDependencies): Promise<Result> => {
	const context = await contextFor(owner, deps);
	if (context.ok === false) return context;
	if (!context.provider) return fail(503, UNAVAILABLE);
	if (!context.domain || !context.claimed) return fail(404, 'Record not found');
	const owned = await ownedRecord(deps, context.provider, context.domain, id);
	if (owned.ok === false) return owned;
	const deleted = await callProvider(deps, context.provider, `/${owned.id}`, { method: 'DELETE' });
	return deleted.ok === false ? deleted : viewOf(context, deps);
};
