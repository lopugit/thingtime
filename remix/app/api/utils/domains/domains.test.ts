import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import { deleteDnsRecord, domainDependencies, readDomain, readProvider, saveDnsRecord } from './domains';

const ada = { id: 'owner-ada', username: 'Ada' };
const bob = { id: 'owner-bob', username: 'bob' };
const idOf = (seed: string) => createHash('md5').update(seed).digest('hex');
const APEX = idOf('apex');

/** One account's Thingtime over a fake zone that also holds thingtime.com's own record. */
const world = () => {
	const claims: any[] = [];
	const zone = new Map<string, any>([[APEX, { id: APEX, type: 'A', name: 'thingtime.com', content: '203.0.113.1', ttl: 1 }]]);
	const calls: { method: string; url: URL; body: any; auth: string | null }[] = [];
	const key = (value: any) => Buffer.from(value.buffer ?? value).toString('utf8');
	const state = {
		claims, zone, calls,
		allowance: 10 as number | null,
		provider: { apiToken: 'test-token', zoneId: 'f'.repeat(32) } as any,
		answer: null as null | (() => Response | Promise<Response>)
	};
	const deps = {
		...domainDependencies,
		things: async () => ({
			findOne: async (query: any) => claims.find((claim) => claim.uniqueKeys.some((unique: any) => key(unique) === key(query.uniqueKeys))) ?? null,
			insertOne: async (doc: any) => {
				if (claims.some((claim) => claim.uniqueKeys.some((a: any) => doc.uniqueKeys.some((b: any) => key(a) === key(b))))) throw Object.assign(new Error('duplicate'), { code: 11000 });
				claims.push(doc);
			}
		}) as any,
		provider: async () => state.provider,
		allowance: async () => state.allowance as any,
		fetch: async (raw: string, init: RequestInit) => {
			const url = new URL(raw);
			const method = init.method!;
			const body = init.body ? JSON.parse(String(init.body)) : undefined;
			calls.push({ method, url, body, auth: new Headers(init.headers).get('Authorization') });
			if (state.answer) return state.answer();
			const id = url.pathname.split('/dns_records/')[1];
			const reply = (result: unknown) => Response.json({ success: true, result });
			if (!id && method === 'POST') { const made = { id: idOf(JSON.stringify(body)), ...body }; zone.set(made.id, made); return reply(made); }
			if (!id) {
				const rows = [...zone.values()].filter((row) => row.name.endsWith(url.searchParams.get('name.endswith')!));
				const size = Number(url.searchParams.get('per_page'));
				const from = (Number(url.searchParams.get('page')) - 1) * size;
				return reply(rows.slice(from, from + size));
			}
			if (!zone.has(id)) return Response.json({ success: false, errors: [{ code: 81044, message: 'not found' }] }, { status: 404 });
			if (method === 'PUT') zone.set(id, { id, ...body });
			if (method === 'DELETE') zone.delete(id);
			return reply(zone.get(id));
		}
	};
	return { state, deps };
};
const api = { type: 'A', name: 'api', value: '203.0.113.10' };
const saved = async (result: ReturnType<typeof saveDnsRecord>) => { const value = await result; assert.ok(value.ok, JSON.stringify(value)); return value; };
const refused = async (result: Promise<any>, status: number, pattern: RegExp) => { const value = await result; assert.equal(value.ok, false); assert.equal(value.status, status); assert.match(value.error, pattern); };

test('the first record claims the domain and goes to the provider as DNS only', async () => {
	const { state, deps } = world();
	assert.deepEqual(await readDomain(ada, deps), { ok: true, domain: 'ada.u.thingtime.com', available: true, allowance: 10, records: [] });
	assert.equal(state.claims.length, 0, 'looking does not claim a name');
	const view = await saved(saveDnsRecord(ada, api, deps));
	assert.deepEqual(view.records.map(({ host, value }) => [host, value]), [['api.ada.u.thingtime.com', '203.0.113.10']]);
	assert.equal(state.claims.length, 1);
	const created = state.calls.find((call) => call.method === 'POST')!;
	assert.equal(created.auth, 'Bearer test-token');
	assert.deepEqual(created.body, { type: 'A', name: 'api.ada.u.thingtime.com', ttl: 1, content: '203.0.113.10', proxied: false, comment: 'Thingtime user owner-ada' });
});

test('the name stays with the account that claimed it', async () => {
	const { deps } = world();
	await saved(saveDnsRecord(ada, api, deps));
	const renamed = await readDomain({ id: ada.id, username: 'countess' }, deps);
	assert.equal(renamed.ok && renamed.domain, 'ada.u.thingtime.com');
	await refused(readDomain({ id: 'someone-else', username: 'ada' }, deps), 409, /another account/);
	await refused(saveDnsRecord({ id: 'someone-else', username: 'ADA' }, api, deps), 409, /another account/);
});

test('an account cannot change or delete a record outside its domain', async () => {
	const { state, deps } = world();
	const mine = (await saved(saveDnsRecord(ada, api, deps))).records[0].id;
	await saved(saveDnsRecord(bob, { ...api, name: '' }, deps));
	for (const id of [APEX, mine]) {
		await refused(saveDnsRecord(bob, { ...api, id }, deps), 404, /not found/);
		await refused(deleteDnsRecord(bob, id, deps), 404, /not found/);
	}
	for (const id of ['', '../../zones', `${mine}/x`, 7]) await refused(deleteDnsRecord(bob, id, deps), 400, /id/);
	assert.equal(state.zone.size, 3);
	assert.equal(state.calls.some((call) => call.method === 'PUT' || call.method === 'DELETE'), false);
});

test('a name that only ends the same way is not listed', async () => {
	const { state, deps } = world();
	await saved(saveDnsRecord(ada, api, deps));
	state.zone.set(idOf('other'), { id: idOf('other'), type: 'A', name: 'not-ada.u.thingtime.com', content: '203.0.113.9', ttl: 1 });
	const view = await readDomain(ada, deps);
	assert.equal(view.ok && view.records.length, 1);
});

test('the plan limits new records, and edits stay possible at the limit', async () => {
	const { state, deps } = world();
	state.allowance = 1;
	const { records } = await saved(saveDnsRecord(ada, api, deps));
	await refused(saveDnsRecord(ada, { ...api, name: 'two' }, deps), 403, /includes 1 DNS record\./);
	const edited = await saved(saveDnsRecord(ada, { ...api, id: records[0].id, value: '203.0.113.20' }, deps));
	assert.deepEqual(edited.records.map((record) => record.value), ['203.0.113.20']);
	state.allowance = null;
	await saved(saveDnsRecord(ada, { ...api, name: 'two' }, deps));
});

test('an account that loses its plan can delete but not add or edit', async () => {
	const { state, deps } = world();
	const { records } = await saved(saveDnsRecord(ada, api, deps));
	state.allowance = 0;
	await refused(saveDnsRecord(ada, { ...api, id: records[0].id }, deps), 403, /plan/);
	await refused(saveDnsRecord(ada, api, deps), 403, /plan/);
	const view = await deleteDnsRecord(ada, records[0].id, deps);
	assert.deepEqual(view.ok && view.records, []);
});

test('a long list is read to its end', async () => {
	const { state, deps } = world();
	state.allowance = null;
	await saved(saveDnsRecord(ada, api, deps));
	for (let index = 0; index < 1100; index += 1) state.zone.set(idOf(`n${index}`), { id: idOf(`n${index}`), type: 'A', name: `n${index}.ada.u.thingtime.com`, content: '203.0.113.9', ttl: 1 });
	const view = await readDomain(ada, deps);
	assert.equal(view.ok && view.records.length, 1101);
});

test('provider faults are reported without the credential, and no provider means not set up', async () => {
	const { state, deps } = world();
	await saved(saveDnsRecord(ada, api, deps));
	const original = console.error;
	console.error = () => {};
	try {
		const fails = (status: number, message = 'token test-token is bad') => () => Response.json({ success: false, errors: [{ code: 1, message }] }, { status });
		state.answer = fails(403);
		await refused(readDomain(ada, deps), 502, /^The DNS provider could not do this\. Try again later\.$/);
		state.answer = fails(429);
		await refused(readDomain(ada, deps), 503, /busy/);
		state.answer = () => { throw new Error('offline'); };
		await refused(readDomain(ada, deps), 502, /did not answer/);
		state.answer = null;
		state.provider = null;
		const view = await readDomain(ada, deps);
		assert.equal(view.ok && view.available, false);
		await refused(saveDnsRecord(ada, api, deps), 503, /not set up/);
	} finally {
		console.error = original;
	}
});

test('a username that cannot be a web address has no domain', async () => {
	const { deps } = world();
	const view = await readDomain({ id: 'x', username: '-x-' }, deps);
	assert.equal(view.ok && view.domain, null);
	await refused(saveDnsRecord({ id: 'x', username: '-x-' }, api, deps), 400, /username/);
});

test('the token comes from the platform vault, and a missing or blank one means not set up', async () => {
	const labels: string[] = [];
	const provider = await readProvider(async (label) => { labels.push(label); return ' test-token\n'; });
	assert.deepEqual(labels, ['domains-cloudflare-dns']);
	assert.equal(provider?.apiToken, 'test-token');
	assert.match(provider!.zoneId, /^[0-9a-f]{32}$/);
	assert.equal(await readProvider(async () => null), null);
	assert.equal(await readProvider(async () => ' '), null);
});
