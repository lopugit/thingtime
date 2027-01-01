// DNS record rules shared by the server (domains.ts) and Settings → Account →
// Your domain. Values use zone-file notation, so every type has one text field:
//   MX  `10 mail.example.com`        SRV `10 5 25565 play.example.com`
//   CAA `0 issue "letsencrypt.org"`
// Pure and dependency-free.

export const DOMAINS_PATH = '/api/v1/domains';
export const DOMAINS_FEATURE = 'api.domains';
export const DOMAINS_VERSION = '1.0.0';

// NS is left out: it would hand part of the domain to another DNS server,
// where neither the plan nor a takedown could reach it.
export const DNS_RECORD_TYPES = ['A', 'AAAA', 'CNAME', 'TXT', 'MX', 'SRV', 'CAA'] as const;
export type DnsRecordType = (typeof DNS_RECORD_TYPES)[number];

/** `ttl` 1 is automatic. `name` is relative to the owner's domain; '' is the domain itself. */
export type DnsRecord = { id: string; type: DnsRecordType; name: string; host: string; value: string; ttl: number };
export type DnsRecordInput = { type?: unknown; name?: unknown; value?: unknown; ttl?: unknown };
/** The DNS provider's request body, without the fields Thingtime always sets. */
export type DnsPayload = { type: DnsRecordType; name: string; ttl: number; content?: string; priority?: number; data?: Record<string, string | number> };
/** The body of POST /api/v1/domains. */
export type DomainChange = ({ operation: 'save'; id?: string } & DnsRecordInput) | { operation: 'delete'; id: string };
export type DomainsView = {
	/** The owner's domain, or null when their username cannot be one. */
	domain: string | null;
	/** False until an administrator has connected a DNS provider on this server. */
	available: boolean;
	/** Records the plan includes: null is unlimited, 0 is none. */
	allowance: number | null;
	records: DnsRecord[];
};

const LABEL = /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/;
const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_HOST_CHARS = 253;
const MIN_TTL = 60;
const MAX_TTL = 86_400;

/** The one DNS label a username gives. Dots and underscores become hyphens, so nobody's name can sit inside another person's domain. */
export const domainLabelForUsername = (username: string): string | null => {
	const label = username.trim().toLowerCase().replace(/[._]+/g, '-');
	return HOST_LABEL.test(label) ? label : null;
};

const hostname = (value: string): string | null => {
	const host = value.toLowerCase().replace(/\.$/, '');
	return host.length <= MAX_HOST_CHARS && host.includes('.') && host.split('.').every((label) => LABEL.test(label)) ? host : null;
};

const ipv4 = (value: string) => {
	const parts = value.split('.');
	return parts.length === 4 && parts.every((part) => /^(?:0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
};

const ipv6 = (value: string) => {
	if (!/^[0-9a-f:.]+$/i.test(value) || !value.includes(':')) return false;
	try {
		return Boolean(new URL(`http://[${value}]/`).hostname);
	} catch {
		return false;
	}
};

const uint = (value: string, max: number): number | null => (/^\d{1,5}$/.test(value) && Number(value) <= max ? Number(value) : null);

// A TXT value travels as quoted strings of at most 255 bytes each.
const quoteTxt = (value: string): string => {
	const chunks: string[] = [];
	let chunk = '';
	let bytes = 0;
	for (const char of value) {
		const size = new TextEncoder().encode(char).length;
		if (bytes + size > 255) {
			chunks.push(chunk);
			chunk = '';
			bytes = 0;
		}
		chunk += char;
		bytes += size;
	}
	return [...chunks, chunk].map((text) => `"${text.replace(/[\\"]/g, '\\$&')}"`).join(' ');
};

// Only text that is quoted from end to end is zone-file notation; quotes inside other text belong to it.
const QUOTED = /"(?:\\.|[^"\\])*"/g;
const unquoteTxt = (content: string): string =>
	/^\s*(?:"(?:\\.|[^"\\])*"\s*)+$/.test(content) ? content.match(QUOTED)!.map((text) => text.slice(1, -1).replace(/\\(.)/g, '$1')).join('') : content;

/** '' and '@' are the domain itself; a complete name inside the domain also works. Null when invalid. */
export const normalizeRecordName = (raw: unknown, domain: string): string | null => {
	if (typeof raw !== 'string') return null;
	let name = raw.trim().toLowerCase().replace(/\.$/, '');
	if (name === '@' || name === domain) name = '';
	else if (name.endsWith(`.${domain}`)) name = name.slice(0, -domain.length - 1);
	if (!name) return '';
	const labels = name.split('.');
	if (`${name}.${domain}`.length > MAX_HOST_CHARS) return null;
	return labels.every((label, index) => LABEL.test(label) || (label === '*' && index === 0)) ? name : null;
};

type Parsed = { ok: true; name: string; payload: DnsPayload } | { ok: false; error: string };
const invalid = (error: string): Parsed => ({ ok: false, error });

/** Check one record and turn it into the provider's request. Every name it returns is inside `domain`. */
export const parseDnsRecord = (input: DnsRecordInput, domain: string): Parsed => {
	const type = DNS_RECORD_TYPES.find((candidate) => candidate === input.type);
	if (!type) return invalid(`Choose a record type: ${DNS_RECORD_TYPES.join(', ')}.`);
	const name = normalizeRecordName(input.name ?? '', domain);
	if (name === null) return invalid(`Use letters, numbers, hyphens and underscores in the name, with dots between parts, like api or *.game. Leave it empty for ${domain} itself.`);
	const ttl = input.ttl === undefined || input.ttl === null || input.ttl === '' ? 1 : Number(input.ttl);
	if (ttl !== 1 && !(Number.isInteger(ttl) && ttl >= MIN_TTL && ttl <= MAX_TTL)) return invalid(`TTL is 1 for automatic, or ${MIN_TTL} to ${MAX_TTL} seconds.`);
	const value = typeof input.value === 'string' ? input.value.trim() : '';
	if (!value) return invalid('Enter a value.');
	// eslint-disable-next-line no-control-regex
	if (/[\u0000-\u001f\u007f]/.test(value)) return invalid('The value must be one line of text.');

	const host = name ? `${name}.${domain}` : domain;
	const record = (fields: Partial<DnsPayload>): Parsed => ({ ok: true, name, payload: { type, name: host, ttl, ...fields } });
	const words = value.split(/\s+/);
	switch (type) {
		case 'A':
			return ipv4(value) ? record({ content: value }) : invalid('An A record needs an IPv4 address, like 203.0.113.10.');
		case 'AAAA':
			return ipv6(value) ? record({ content: value.toLowerCase() }) : invalid('An AAAA record needs an IPv6 address, like 2001:db8::10.');
		case 'CNAME': {
			const target = hostname(value);
			if (!target) return invalid('A CNAME record needs a host name, like my-app.example.com.');
			return target === host ? invalid('A CNAME record cannot point to itself.') : record({ content: target });
		}
		case 'TXT':
			return record({ content: quoteTxt(unquoteTxt(value)) });
		case 'MX': {
			const priority = uint(words[0], 65_535);
			const target = words.length === 2 ? hostname(words[1]) : null;
			return priority === null || !target ? invalid('An MX record needs a priority and a mail server, like 10 mail.example.com.') : record({ priority, content: target });
		}
		case 'SRV': {
			const [priority, weight, port] = words.slice(0, 3).map((word) => uint(word, 65_535));
			const target = words.length === 4 ? hostname(words[3]) : null;
			if (!/^_[^.]+\._(?:tcp|udp|tls)(?:\.|$)/.test(name)) return invalid('Name an SRV record after its service and protocol, like _game._udp.');
			if (priority == null || weight == null || port == null || !target) return invalid('An SRV record needs priority, weight, port and host, like 10 5 25565 play.example.com.');
			return record({ data: { priority, weight, port, target } });
		}
		case 'CAA': {
			const match = /^(\d{1,3})\s+(issue|issuewild|iodef)\s+"?([^"\s]+)"?$/i.exec(value);
			const flags = match ? uint(match[1], 255) : null;
			if (!match || flags === null) return invalid('A CAA record needs flags, a tag and a value, like 0 issue "letsencrypt.org".');
			return record({ data: { flags, tag: match[2].toLowerCase(), value: match[3] } });
		}
	}
};

/** One provider record as the owner sees it, or null when it is not theirs or not a type they can edit. */
export const publicDnsRecord = (raw: any, domain: string): DnsRecord | null => {
	const host = typeof raw?.name === 'string' ? raw.name.toLowerCase() : '';
	const type = DNS_RECORD_TYPES.find((candidate) => candidate === raw?.type);
	if (!type || typeof raw.id !== 'string' || (host !== domain && !host.endsWith(`.${domain}`))) return null;
	const content = String(raw.content ?? '');
	const data = raw.data ?? {};
	const value =
		type === 'TXT' ? unquoteTxt(content)
		: type === 'MX' ? `${raw.priority ?? 0} ${content}`
		: type === 'SRV' ? `${data.priority} ${data.weight} ${data.port} ${data.target}`
		: type === 'CAA' ? `${data.flags} ${data.tag} "${data.value}"`
		: content;
	return { id: raw.id, type, name: host === domain ? '' : host.slice(0, -domain.length - 1), host, value, ttl: Number(raw.ttl) || 1 };
};
