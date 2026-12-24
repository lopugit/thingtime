// The built server (`node .output/server/index.mjs`) is Nitro's node-server
// entry: it calls `serve` from Nitro's own srvx, and srvx owns SIGTERM and
// SIGINT. This starts that same `serve` without a build. A TCP connection that
// stays open stands in for the MongoDB pool, which kept stopped servers alive.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { request } from 'node:http';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { pathToFileURL } from 'node:url';

const nitro = createRequire(realpathSync(join(import.meta.dirname, '../node_modules/nitro/package.json')));
const SERVER = `
	import { connect } from 'node:net';
	import { once } from 'node:events';
	import { serve } from ${JSON.stringify(pathToFileURL(nitro.resolve('srvx/node')).href)};
	await once(connect(Number(process.env.DATABASE_PORT), '127.0.0.1'), 'connect');
	const server = serve({ port: 0, hostname: '127.0.0.1', silent: false, fetch: async (request) => {
		console.log('request open');
		return new Response('done:' + await request.text());
	} });
	await server.ready();
	console.log('url=' + server.url);
`;
// Only a server that never exits reaches this; a slow machine does not.
const LIMIT = { timeout: 60_000 };

const connections = new Set();
const database = createServer((socket) => connections.add(socket.on('error', () => {})));
before(async () => {
	await once(database.listen(0, '127.0.0.1'), 'listening');
});
after(() => {
	for (const socket of connections) socket.destroy();
	database.close();
});

const start = async (t, graceSeconds) => {
	// srvx leaves the signals alone when CI or TEST is set, so pass neither.
	const child = spawn(process.execPath, ['--input-type=module', '--eval', SERVER], {
		env: { PATH: process.env.PATH, DATABASE_PORT: String(database.address().port), SERVER_SHUTDOWN_TIMEOUT: String(graceSeconds) },
		stdio: ['ignore', 'pipe', 'pipe']
	});
	t.after(() => child.kill('SIGKILL'));
	let output = '';
	const collect = (chunk) => (output += chunk);
	child.stdout.on('data', collect);
	child.stderr.on('data', collect);
	const exited = once(child, 'exit');
	const printed = (pattern) =>
		new Promise((resolve, reject) => {
			const check = () => {
				const match = output.match(pattern);
				if (match) resolve(match);
			};
			child.stdout.on('data', check);
			child.stderr.on('data', check);
			child.once('exit', () => reject(new Error(`The server ended before it printed ${pattern}: ${output}`)));
			check();
		});
	const [, url] = await printed(/url=(\S+)/);
	return { child, exited, printed, url };
};

const openRequest = async (server) => {
	const sent = request(server.url, { method: 'POST', agent: false });
	const answer = once(sent, 'response').then(async ([response]) => (await response.toArray()).join(''));
	answer.catch(() => {});
	sent.write('first ');
	await server.printed(/request open/);
	return { sent, answer };
};

for (const signal of ['SIGTERM', 'SIGINT']) {
	test(`${signal} ends the server with an open database connection`, LIMIT, async (t) => {
		const server = await start(t, 50);
		server.child.kill(signal);
		assert.deepEqual(await server.exited, [0, null]);
	});

	test(`${signal} lets an open request finish, then ends the server`, LIMIT, async (t) => {
		const server = await start(t, 50);
		const { sent, answer } = await openRequest(server);
		server.child.kill(signal);
		await server.printed(/Stopping server gracefully/);
		sent.end('second');
		assert.equal(await answer, 'done:first second');
		assert.deepEqual(await server.exited, [0, null]);
	});
}

test('a request that never finishes cannot hold the server past the time limit', LIMIT, async (t) => {
	const server = await start(t, 1);
	const { answer } = await openRequest(server);
	server.child.kill('SIGTERM');
	assert.deepEqual(await server.exited, [0, null]);
	await assert.rejects(answer);
});
