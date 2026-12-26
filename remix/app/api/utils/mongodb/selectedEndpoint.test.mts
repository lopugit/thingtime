// What a request that selects its own MongoDB may and may not do to everybody else.
import assert from 'node:assert/strict';
import { createCipheriv, createHmac, randomBytes } from 'node:crypto';
import { mock, test } from 'node:test';

const source = (path: string) => new URL(path, import.meta.url).href;
const vaultKey = randomBytes(32);
process.env.THINGTIME_USER_VAULT_KEY = vaultKey.toString('base64url');

let row: any = null, subspace: any = null;
const rows = () => {
	const found: any = { sort: () => found, limit: () => found, project: () => found, toArray: async () => [{ ownerId: 'home-moderator', shareId: 'm', crystal: {} }] };
	return found;
};
const logged: any[] = [];
const logs = await import('../errors/errorLogs');
const collections = await import('./collections');
const notifications = await import('../notifications/notifications');
const rung: any[] = [];
mock.module(source('../errors/errorLogs.ts'), { namedExports: { ...logs, recordErrorLog: async (_error: unknown, about: any) => { logged.push(about); } } });
mock.module(source('./collections.ts'), { namedExports: { ...collections, getThingsCollection: async () => ({ findOne: async (filter: any) => filter.thingtime === 'subspace' ? subspace : row, find: rows, aggregate: rows, insertOne: async () => ({}), countDocuments: async () => 0 }) } });
mock.module(source('../notifications/notifications.ts'), { namedExports: { ...notifications,
	emitNotification: async (input: any) => { rung.push(input); }, emitNotificationsBulk: async (list: any[]) => { rung.push(...list); } } });

const { assertSelectedUrlOptions, probeMongoUrl, runWithMongoEndpoint, SELECTED_CLIENT_LIMITS } = await import('./endpoint');
const { executeApiRoute } = await import('../http/routeExecution');
const SELECTED = 'mongodb://db.example/mine';

const call = (loader: () => unknown, headers: Record<string, string> = {}) => executeApiRoute({
	request: new Request('https://thingtime.test/api/v1/things/feed?anon=1', { headers }), path: 'v1/things/feed', method: 'GET',
	loadModule: async () => ({ loader }), signal: new AbortController().signal
});
const shared = () => new Response('[]', { headers: { 'Cache-Control': 'public, s-maxage=60', 'Vercel-CDN-Cache-Control': 'max-age=60', 'X-Kept': 'yes' } });

test('an answer from a selected database never reaches a shared cache', async () => {
	const home = await call(shared);
	assert.equal(home.headers.get('Cache-Control'), 'public, s-maxage=60');
	for (const loader of [shared, () => { throw shared(); }]) {
		const own = await call(loader, { 'x-tt-mongo-url': SELECTED });
		assert.equal(own.headers.get('Cache-Control'), 'private, no-store');
		assert.equal(own.headers.get('Vercel-CDN-Cache-Control'), null);
		assert.equal(own.headers.get('X-Kept'), 'yes');
		assert.equal(await own.text(), '[]');
	}
	const empty = await call(() => new Response(null, { status: 304, headers: { 'Cache-Control': 'public' } }), { 'x-tt-mongo-url': SELECTED });
	assert.equal(empty.status, 304);
});

test('a selected database that fails is a refused selection, a failure at home stays a failure', async () => {
	const broken = () => { throw new TypeError("Cannot read properties of undefined (reading '0')"); };
	const answer = await call(broken, { 'x-tt-mongo-url': SELECTED });
	assert.equal(answer.status, 424);
	assert.equal(answer.headers.get('Cache-Control'), 'private, no-store');
	const body = await answer.text();
	assert.equal(JSON.parse(body).code, 'SELECTED_DATABASE_FAILED');
	assert.ok(!/undefined|db\.example/.test(body));
	assert.equal(logged.at(-1).source, 'selected-database');
	await assert.rejects(async () => call(broken), TypeError);
});

test('a selected URL sets ordinary options only, and never the size of the pool', async () => {
	for (const url of [SELECTED, `${SELECTED}?retryWrites=true&w=majority&appName=Cluster0`, 'mongodb+srv://u:p@c.example/?authSource=admin&tls=true',
		`${SELECTED}?authMechanism=SCRAM-SHA-256&replicaSet=rs0&readPreference=nearest`]) assert.doesNotThrow(() => assertSelectedUrlOptions(url));
	for (const option of ['tlsCAFile=/x', 'TLSCAFILE=/x', 'tls%43AFile=/x', 'tlsCertificateKeyFile=/x', 'tlsCRLFile=/x', 'proxyHost=a', 'authMechanism=MONGODB-OIDC',
		'authMechanism=MONGODB-X509', 'authMechanismProperties=ENVIRONMENT:gcp', 'autoEncryption=x', 'w=1&tlsCAFile=/x'])
		assert.throws(() => assertSelectedUrlOptions(`${SELECTED}?${option}`), /does not support/, option);
	const probe = await probeMongoUrl(`${SELECTED}?tlsCAFile=/x`);
	assert.deepEqual(probe, { ok: false, error: 'This MongoDB URL uses a connection option that Thingtime does not support' });
	// Refused where the client is opened: the request fails and does not run at home.
	await assert.rejects(runWithMongoEndpoint({ url: `${SELECTED}?tlsCAFile=/x`, savedId: null }, async () => collections.withMongoTransaction(async () => {})), /does not support/);
	const { MongoClient } = await import('mongodb');
	const client = new MongoClient(`${SELECTED}?maxPoolSize=100000&minPoolSize=5000&maxIdleTimeMS=86400000`, SELECTED_CLIENT_LIMITS);
	assert.equal(client.options.maxPoolSize, 5); assert.equal(client.options.minPoolSize, 0); assert.equal(client.options.maxIdleTimeMS, 0);
});

test('only a JSON request can choose or save a database', async () => {
	for (const path of ['endpoint/_endpoint.tsx', 'endpoints/_endpoints.tsx']) {
		const { action } = await import(`../../../routes/api/v1/mongodb/${path}`);
		for (const body of [JSON.stringify({ url: SELECTED }), JSON.stringify({ reset: true })]) {
			const answer: Response = await action({ request: new Request('https://thingtime.test/', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }) });
			assert.equal(answer.status, 415); assert.equal(answer.headers.get('Set-Cookie'), null);
		}
	}
	const { action } = await import('../../../routes/api/v1/mongodb/endpoint/_endpoint');
	const reset = await action({ request: new Request('https://thingtime.test/', { method: 'DELETE' }) });
	assert.equal(reset.status, 200);
});

test('a vault value opens for the owner and entry that were asked for', async () => {
	const { revealUserVaultValue } = await import('../lopu/userVault');
	const id = '3b1f7c1e-6f0a-4f6c-9b1e-2a4c5d6e7f80', other = '4b1f7c1e-6f0a-4f6c-9b1e-2a4c5d6e7f80';
	const key = createHmac('sha256', vaultKey).update('thingtime-user-vault:v1:').digest(), iv = randomBytes(12);
	const cipher = createCipheriv('aes-256-gcm', key, iv);
	cipher.setAAD(Buffer.from(`thingtime-user-vault:v1:owner:${id}`));
	const cipherText = Buffer.concat([cipher.update('synthetic', 'utf8'), cipher.final()]).toString('base64url');
	row = { shareId: id, ownerId: 'owner', crystal: { recordKind: 'secret', encryptedValue: { cipherText, iv: iv.toString('base64url'), tag: cipher.getAuthTag().toString('base64url') } } };
	assert.equal(await revealUserVaultValue('owner', id), 'synthetic');
	assert.equal(await revealUserVaultValue('somebody', id), null);
	assert.equal(await revealUserVaultValue('owner', other), null);
	row = null;
});

test('a subspace in a selected database rings nobody at home', async () => {
	const { joinSubspace } = await import('../subspaces/subspaces');
	subspace = { shareId: 'space', ownerId: 'home-moderator', thingtime: ['subspace'], crystal: { slug: 'space', access: 'private' }, createdAt: new Date(), updatedAt: new Date() };
	const join = () => joinSubspace({ id: 'reader', username: 'reader' } as any, { id: 'space' });
	assert.equal((await runWithMongoEndpoint({ url: SELECTED, savedId: null }, join) as any).pending, true);
	assert.equal(rung.length, 0);
	await join();
	assert.deepEqual(rung.map((input) => input.recipientId), ['home-moderator']);
	subspace = null;
});
