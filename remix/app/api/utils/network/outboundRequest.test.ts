import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, test } from 'node:test';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { createWorkGuard, WorkGuardError } from '../../../utils/workGuard';
import { outboundRequest, OutboundRequestError, type OutboundDeps, type OutboundOptions } from './outboundRequest';

// Real sockets against a server on 127.0.0.1. The injected request records what
// the transport's own lookup hands to the socket, then dials the local server
// instead, so no test reaches an outside host.
const PUBLIC = '93.184.216.34';
let handler: (request: IncomingMessage, response: ServerResponse) => void;
let sent: Array<{ url: string; headers: IncomingMessage['headers'] }> = [];
let connected: Array<{ host: string; address: string }> = [];
let lookups: string[] = [];
const server = createServer((request, response) => {
	sent.push({ url: request.url ?? '', headers: request.headers });
	handler(request, response);
});
before(() => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)));
after(() => {
	server.closeAllConnections();
	server.close();
});
beforeEach(() => {
	sent = [];
	connected = [];
	lookups = [];
	handler = (_request, response) => response.end('ok');
});

/** Each name's answers, in turn; the last one repeats. */
const depsFor = (names: Record<string, string[][]>): OutboundDeps =>
	({
		lookup: async (host: string) => {
			lookups.push(host);
			const answers = names[host];
			if (!answers) throw Object.assign(new Error(`getaddrinfo ENOTFOUND ${host}`), { code: 'ENOTFOUND' });
			return (answers.length > 1 ? answers.shift()! : answers[0]).map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
		},
		request: (url: URL, options: any, receive: any) =>
			httpRequest(
				{
					...options,
					host: url.hostname,
					port: (server.address() as AddressInfo).port,
					path: url.pathname + url.search,
					lookup: (host: string, lookupOptions: any, done: any) =>
						options.lookup(host, lookupOptions, (_error: unknown, found: any, family: number) => {
							const rows = lookupOptions.all ? found : [{ address: found, family }];
							for (const row of rows) connected.push({ host, address: row.address });
							if (lookupOptions.all) done(null, [{ address: '127.0.0.1', family: 4 }]);
							else done(null, '127.0.0.1', 4);
						})
				},
				receive
			)
	} as unknown as OutboundDeps);
const limits: OutboundOptions = { timeoutMs: 5_000, maxBytes: 1024 };
const withCode = (code: OutboundRequestError['code']) => (error: unknown) => error instanceof OutboundRequestError && error.code === code;

test('an answer that is not a public unicast address is refused before a socket opens', async () => {
	for (const address of [
		'10.0.0.1',
		'172.16.0.1',
		'192.168.0.1',
		'100.64.0.1',
		'0.0.0.0',
		'127.0.0.1',
		'169.254.169.254',
		'224.0.0.1',
		'240.0.0.1',
		'::1',
		'::',
		'fe80::1',
		'fd00::1',
		'ff02::1',
		'::ffff:127.0.0.1',
		'::ffff:7f00:1'
	]) {
		await assert.rejects(outboundRequest('https://name.example/', limits, depsFor({ 'name.example': [[address]] })), withCode('address'), address);
		await assert.rejects(
			outboundRequest('https://name.example/', limits, depsFor({ 'name.example': [[PUBLIC, address]] })),
			withCode('address'),
			`public and ${address}`
		);
	}
	for (const url of ['https://127.0.0.1/', 'https://[::1]/', 'https://[::ffff:10.0.0.1]/'])
		await assert.rejects(outboundRequest(url, limits, depsFor({})), withCode('address'), url);
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor({ 'name.example': [[]] })), withCode('address'));
	assert.deepEqual(sent, []);
});

test('only HTTPS addresses without credentials are sent', async () => {
	for (const url of ['http://name.example/', 'https://user:pass@name.example/', 'ftp://name.example/'])
		await assert.rejects(outboundRequest(url, limits, depsFor({ 'name.example': [[PUBLIC]] })), withCode('address'), url);
	assert.deepEqual(lookups, []);
});

test('connects to the address it checked when a later lookup answers differently', async () => {
	const answer = await outboundRequest('https://name.example/a?b=1', limits, depsFor({ 'name.example': [[PUBLIC], ['127.0.0.1']] }));
	assert.equal(answer.body.toString(), 'ok');
	assert.deepEqual([answer.url, answer.status], ['https://name.example/a?b=1', 200]);
	assert.deepEqual(connected, [{ host: 'name.example', address: PUBLIC }]);
	assert.deepEqual(lookups, ['name.example']);
	assert.equal(sent[0].url, '/a?b=1');
});

test('the socket lookup gives the checked address in both forms Node asks for', async () => {
	const seen: unknown[] = [];
	const deps = depsFor({ 'name.example': [[PUBLIC]] });
	const request = ((url: URL, options: any, receive: any) => {
		assert.equal(options.agent, false);
		options.lookup('name.example', { all: true }, (_error: unknown, rows: unknown) => seen.push(rows));
		options.lookup('name.example', {}, (_error: unknown, address: unknown, family: unknown) => seen.push([address, family]));
		return (deps.request as any)(url, options, receive);
	}) as unknown as OutboundDeps['request'];
	await outboundRequest('https://name.example/', limits, { ...deps, request });
	assert.deepEqual(seen, [[{ address: PUBLIC, family: 4 }], [PUBLIC, 4]]);
});

test('sends the headers and body of the caller and adds no cookie or Thingtime header', async () => {
	let received = '';
	handler = (request, response) => {
		request.on('data', (chunk) => (received += chunk));
		request.on('end', () => response.end('ok'));
	};
	const deps = depsFor({ 'name.example': [[PUBLIC]] });
	await outboundRequest('https://name.example/', { ...limits, method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hello' }, deps);
	assert.equal(received, 'hello');
	assert.deepEqual(Object.keys(sent[0].headers).sort(), ['connection', 'content-length', 'content-type', 'host']);
	await outboundRequest('https://name.example/', { ...limits, headers: { cookie: 'chosen=by-caller' } }, deps);
	assert.equal(sent[1].headers.cookie, 'chosen=by-caller');
});

test('a redirect is refused by default', async () => {
	handler = (_request, response) => response.writeHead(302, { location: 'https://other.example/' }).end();
	const names = { 'name.example': [[PUBLIC]], 'other.example': [[PUBLIC]] };
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor(names)), withCode('redirect'));
	assert.equal(sent.length, 1);
});

test('an allowed hop is checked again and connects to its own checked address', async () => {
	handler = (request, response) =>
		request.url === '/' ? response.writeHead(302, { location: 'https://other.example/next' }).end() : response.end('moved');
	const answer = await outboundRequest(
		'https://name.example/',
		{ ...limits, redirects: 1, headers: { accept: 'text/html', authorization: 'Bearer a', 'x-api-key': 'b' } },
		depsFor({ 'name.example': [[PUBLIC]], 'other.example': [['1.1.1.1'], ['10.0.0.1']] })
	);
	assert.deepEqual([answer.url, answer.body.toString()], ['https://other.example/next', 'moved']);
	assert.deepEqual(connected, [
		{ host: 'name.example', address: PUBLIC },
		{ host: 'other.example', address: '1.1.1.1' }
	]);
	assert.equal(sent[0].headers.authorization, 'Bearer a');
	assert.deepEqual([sent[1].headers.accept, sent[1].headers.authorization, sent[1].headers['x-api-key']], ['text/html', undefined, undefined]);
});

test('a hop inside one origin keeps the headers of the caller', async () => {
	handler = (request, response) => (request.url === '/' ? response.writeHead(307, { location: '/next' }).end() : response.end('ok'));
	await outboundRequest(
		'https://name.example/',
		{ ...limits, redirects: 1, headers: { authorization: 'Bearer a' } },
		depsFor({ 'name.example': [[PUBLIC]] })
	);
	assert.equal(sent[1].headers.authorization, 'Bearer a');
});

test('a hop to an address that is not public, or not HTTPS, is refused', async () => {
	for (const location of ['https://inside.example/', 'https://127.0.0.1/', 'https://[::1]/', 'http://name.example/']) {
		sent = [];
		handler = (_request, response) => response.writeHead(302, { location }).end();
		await assert.rejects(
			outboundRequest(
				'https://name.example/',
				{ ...limits, redirects: 5 },
				depsFor({ 'name.example': [[PUBLIC]], 'inside.example': [['10.0.0.1']] })
			),
			withCode('address'),
			location
		);
		assert.equal(sent.length, 1);
	}
	// The same name may answer differently on the second hop.
	handler = (_request, response) => response.writeHead(302, { location: '/again' }).end();
	await assert.rejects(
		outboundRequest('https://name.example/', { ...limits, redirects: 5 }, depsFor({ 'name.example': [[PUBLIC], ['127.0.0.1']] })),
		withCode('address')
	);
});

test('the number of hops is the one the caller allowed, and a request with a body never follows', async () => {
	handler = (_request, response) => response.writeHead(302, { location: '/again' }).end();
	const names = { 'name.example': [[PUBLIC]] };
	await assert.rejects(outboundRequest('https://name.example/', { ...limits, redirects: 2 }, depsFor(names)), withCode('redirect'));
	assert.equal(sent.length, 3);
	sent = [];
	await assert.rejects(
		outboundRequest('https://name.example/', { ...limits, method: 'POST', redirects: 2, body: 'x' }, depsFor(names)),
		withCode('redirect')
	);
	assert.equal(sent.length, 1);
});

test('the size limit stops a long answer while it arrives', async () => {
	let closed: Promise<void> | undefined;
	handler = (_request, response) => {
		closed = new Promise((resolve) => response.on('close', resolve));
		const more = () => {
			while (!response.destroyed && response.write('x'.repeat(4096)));
			response.once('drain', more);
		};
		more();
	};
	const names = { 'name.example': [[PUBLIC]] };
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor(names)), /Response exceeds 1 KiB\./);
	await closed;
	handler = (_request, response) => response.end('x'.repeat(1024));
	assert.equal((await outboundRequest('https://name.example/', limits, depsFor(names))).body.length, 1024);
});

test('a compressed answer is unpacked and the limit counts the unpacked size', async () => {
	const names = { 'name.example': [[PUBLIC]] };
	for (const [encoding, pack] of [
		['gzip', gzipSync],
		['deflate', deflateSync],
		['br', brotliCompressSync]
	] as const) {
		handler = (_request, response) => response.writeHead(200, { 'content-encoding': encoding }).end(pack(Buffer.from('small')));
		assert.equal((await outboundRequest('https://name.example/', limits, depsFor(names))).body.toString(), 'small', encoding);
		const packed = pack(Buffer.alloc(200_000, 'x'));
		assert.ok(packed.length < limits.maxBytes);
		handler = (_request, response) => response.writeHead(200, { 'content-encoding': encoding }).end(packed);
		await assert.rejects(outboundRequest('https://name.example/', limits, depsFor(names)), withCode('size'), encoding);
	}
	handler = (_request, response) => response.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('whole').subarray(0, 12));
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor(names)));
	handler = (_request, response) => response.writeHead(200, { 'content-encoding': 'zstd' }).end('?');
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor(names)), withCode('encoding'));
	handler = (_request, response) => response.writeHead(200, { 'content-encoding': 'gzip' }).end();
	assert.equal((await outboundRequest('https://name.example/', { ...limits, method: 'HEAD' }, depsFor(names))).body.length, 0);
});

test('a guard counts the unpacked answer while it arrives and can stop it', async () => {
	const names = { 'name.example': [[PUBLIC]] };
	const packed = gzipSync(Buffer.alloc(40 * 1024 * 1024));
	handler = (_request, response) => response.writeHead(200, { 'content-encoding': 'gzip' }).end(packed);
	const guard = createWorkGuard({ holdMs: 60_000, freeBytes: () => 40 * 1024 * 1024 });
	const asked: number[] = [];
	const counting = {
		allocate: (bytes: number) => {
			asked.push(bytes);
			guard.allocate(bytes);
		}
	};
	const options = { timeoutMs: 20_000, maxBytes: Number.POSITIVE_INFINITY };
	await assert.rejects(
		outboundRequest('https://name.example/', { ...options, guard: counting }, depsFor(names)),
		(error: unknown) => error instanceof WorkGuardError && error.reason === 'memory'
	);
	assert.ok(asked.length > 1 && asked[asked.length - 1] < 21 * 1024 * 1024, 'stopped on the way, not at the end');
	assert.equal((await outboundRequest('https://name.example/', options, depsFor(names))).body.length, 40 * 1024 * 1024);
});

test('the time limit covers the lookup, the wait for an answer and its body', async () => {
	const names = { 'name.example': [[PUBLIC]] };
	const short = { ...limits, timeoutMs: 60 };
	const keepAlive = setInterval(() => {}, 1_000);
	try {
		const silent = { ...depsFor(names), lookup: (() => new Promise(() => {})) as unknown as OutboundDeps['lookup'] };
		await assert.rejects(outboundRequest('https://name.example/', short, silent), withCode('lookup-timeout'));
		handler = () => {};
		await assert.rejects(outboundRequest('https://name.example/', short, depsFor(names)), { name: 'AbortError' });
		handler = (_request, response) => void response.write('part');
		await assert.rejects(outboundRequest('https://name.example/', short, depsFor(names)), { name: 'AbortError' });
		const caller = new AbortController();
		handler = () => caller.abort();
		await assert.rejects(outboundRequest('https://name.example/', { ...limits, signal: caller.signal }, depsFor(names)), { name: 'AbortError' });
	} finally {
		clearInterval(keepAlive);
	}
});

test('a caller can refuse an answer from its status and headers before the body is read', async () => {
	handler = (_request, response) => response.writeHead(200, { 'content-type': 'image/png' }).end('bytes');
	await assert.rejects(
		outboundRequest(
			'https://name.example/',
			{
				...limits,
				accept: ({ status, headers }) => {
					throw new Error(`${status} ${headers['content-type']}`);
				}
			},
			depsFor({ 'name.example': [[PUBLIC]] })
		),
		/^Error: 200 image\/png$/
	);
});

test('a name that does not resolve and an answer that breaks off are failures', async () => {
	await assert.rejects(outboundRequest('https://missing.example/', limits, depsFor({})), /ENOTFOUND/);
	handler = (_request, response) => {
		response.writeHead(200, { 'content-length': '100' });
		response.write('part');
		setTimeout(() => response.destroy(), 10);
	};
	await assert.rejects(outboundRequest('https://name.example/', limits, depsFor({ 'name.example': [[PUBLIC]] })));
});
