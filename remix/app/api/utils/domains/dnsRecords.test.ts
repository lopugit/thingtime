import assert from 'node:assert/strict';
import test from 'node:test';

import { DNS_RECORD_TYPES, domainLabelForUsername, normalizeRecordName, parseDnsRecord, publicDnsRecord } from './dnsRecords';

const DOMAIN = 'ada.u.thingtime.com';
const parse = (type: string, value: string, name = 'api', ttl?: unknown) => parseDnsRecord({ type, name, value, ttl }, DOMAIN);
const error = (...args: Parameters<typeof parse>) => {
	const result = parse(...args);
	return result.ok === false ? result.error : null;
};

test('a username gives one label, so no account sits inside another’s domain', () => {
	assert.equal(domainLabelForUsername('Ada'), 'ada');
	assert.equal(domainLabelForUsername('api.ada'), 'api-ada');
	assert.equal(domainLabelForUsername('a_.b'), 'a-b');
	for (const name of ['', '-ada', 'ada-', 'ada.', 'åda', 'a b', 'a'.repeat(64)]) assert.equal(domainLabelForUsername(name), null, name);
});

test('every accepted name stays inside the owner’s domain', () => {
	for (const [raw, name] of [['', ''], ['@', ''], [DOMAIN, ''], ['API', 'api'], ['a.b.c', 'a.b.c'], ['*', '*'], ['*.game', '*.game'], [`api.${DOMAIN}.`, 'api'], ['_game._udp', '_game._udp']]) {
		assert.equal(normalizeRecordName(raw, DOMAIN), name, raw);
	}
	for (const raw of ['a b', 'a..b', '.a', 'a.*', '-a', 'a-', 'a/b', 'a'.repeat(64), `${'a.'.repeat(130)}a`, null, 1]) assert.equal(normalizeRecordName(raw, DOMAIN), null, String(raw));
	// Another host is a name below the owner's domain, never the host itself.
	const parsed = parse('A', '203.0.113.10', 'bob.u.thingtime.com');
	assert.equal(parsed.ok && parsed.payload.name, `bob.u.thingtime.com.${DOMAIN}`);
});

test('each type checks its value and becomes the provider’s fields', () => {
	const payload = (type: string, value: string, name?: string) => {
		const parsed = parse(type, value, name);
		assert.ok(parsed.ok, `${type} ${value}`);
		const { type: _type, name: _name, ttl: _ttl, ...fields } = parsed.payload;
		return fields;
	};
	assert.deepEqual(payload('A', ' 203.0.113.10 '), { content: '203.0.113.10' });
	assert.deepEqual(payload('AAAA', '2001:DB8::10'), { content: '2001:db8::10' });
	assert.deepEqual(payload('CNAME', 'App.Example.com.'), { content: 'app.example.com' });
	assert.deepEqual(payload('MX', '10 mail.example.com'), { priority: 10, content: 'mail.example.com' });
	assert.deepEqual(payload('SRV', '10 5 25565 play.example.com', '_game._udp'), { data: { priority: 10, weight: 5, port: 25565, target: 'play.example.com' } });
	assert.deepEqual(payload('CAA', '0 issue "letsencrypt.org"'), { data: { flags: 0, tag: 'issue', value: 'letsencrypt.org' } });

	for (const value of ['256.1.1.1', '1.2.3', '01.2.3.4', 'example.com']) assert.match(error('A', value)!, /IPv4/, value);
	for (const value of ['203.0.113.10', ':::', 'fe80::1%en0', '2001:db8::10]/x']) assert.match(error('AAAA', value)!, /IPv6/, value);
	for (const value of ['localhost', 'https://example.com', 'a b.com']) assert.match(error('CNAME', value)!, /host name/, value);
	assert.match(error('CNAME', `api.${DOMAIN}`)!, /itself/);
	for (const value of ['mail.example.com', '70000 mail.example.com', '1 2 mail.example.com']) assert.match(error('MX', value)!, /priority/, value);
	assert.match(error('SRV', '10 5 25565 play.example.com', 'game')!, /_game\._udp/);
	assert.match(error('SRV', '10 5 play.example.com', '_game._udp')!, /weight/);
	assert.match(error('CAA', '300 issue x.test')!, /flags/);
	assert.match(error('NS', 'ns1.example.com')!, /record type/);
	assert.match(error('TXT', 'two\nlines')!, /one line/);
	assert.match(error('A', '')!, /value/);
});

test('TTL is automatic or 60 to 86400 seconds', () => {
	for (const ttl of [undefined, null, '', 1, '1']) { const parsed = parse('A', '203.0.113.10', 'api', ttl); assert.equal(parsed.ok && parsed.payload.ttl, 1); }
	const hour = parse('A', '203.0.113.10', 'api', '3600');
	assert.equal(hour.ok && hour.payload.ttl, 3600);
	for (const ttl of [59, 86_401, 90.5, 'soon', -1]) assert.match(error('A', '203.0.113.10', 'api', ttl)!, /TTL/);
});

test('a saved record reads back as the text that was typed', () => {
	const typed: Record<string, [string, string]> = {
		A: ['203.0.113.10', 'api'], AAAA: ['2001:db8::10', 'api'], CNAME: ['app.example.com', 'www'], TXT: [`say "hi" \\ ${'é'.repeat(300)}`, ''],
		MX: ['10 mail.example.com', ''], SRV: ['10 5 25565 play.example.com', '_game._udp'], CAA: ['0 issue "letsencrypt.org"', '']
	};
	for (const type of DNS_RECORD_TYPES) {
		const [value, name] = typed[type];
		const parsed = parse(type, value, name);
		assert.ok(parsed.ok, type);
		assert.deepEqual(publicDnsRecord({ id: 'r', ...parsed.payload }, DOMAIN), { id: 'r', type, name, host: name ? `${name}.${DOMAIN}` : DOMAIN, value, ttl: 1 });
	}
	const long = parse('TXT', 'é'.repeat(300));
	for (const part of (long.ok && long.payload.content!.match(/"[^"]*"/g)) || []) assert.ok(Buffer.byteLength(part) <= 257);
});

test('a record outside the domain is not the owner’s', () => {
	for (const name of ['thingtime.com', 'u.thingtime.com', `not-${DOMAIN}`, `x${DOMAIN}`, 'bob.u.thingtime.com']) {
		assert.equal(publicDnsRecord({ id: 'r', type: 'A', name, content: '203.0.113.10', ttl: 1 }, DOMAIN), null, name);
	}
	assert.equal(publicDnsRecord({ id: 'r', type: 'NS', name: DOMAIN, content: 'x' }, DOMAIN), null);
});
