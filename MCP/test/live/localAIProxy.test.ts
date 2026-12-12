import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { LocalAIProxy } from '../../src/live/localAIProxy/service.js';

const origin = 'https://thingtime.com';
const account = { origin, ownerId: 'fixture-owner' };
const fixtureModel = {
	id: 'codex-fixture', displayName: 'Fixture', reasoningEfforts: ['high'], speedModes: ['normal', 'fast'], hidden: false
};

test('scopes profiles and keys by account and origin and serves both real HTTP routes', async () => {
	const root = await mkdtemp(join(tmpdir(), 'thingtime-proxy-test-'));
	const routed: { modelWaterfall: string[] }[] = [];
	const service = new LocalAIProxy({
		root, port: 0,
		loadCatalog: async () => ({ models: [fixtureModel] }),
		completeCodex: async (request: { modelWaterfall: string[] }) => {
			routed.push(request);
			return { model: request.modelWaterfall[0], content: 'fixture reply', usage: { total_tokens: 3 } };
		}
	});
	const request = (operation: string, input: Record<string, unknown> = {}, scope = account) =>
		service.manage({ operation, input, ...scope });
	try {
		const reset = await request('status');
		assert.equal(reset.enabled, false);
		const enabled = await request('enable', { revision: null });
		const key = (await request('key')).key;
		const { base, revision, defaultProfile } = enabled;
		const endpoints = { id: 'research', name: 'Research', target: 'codex',
			modelWaterfall: ['codex-fixture', 'codex-fixture'],
			modelWaterfallSettings: [{ reasoningEffort: 'high', speedMode: 'fast' }, { speedMode: 'normal' }] };
		const changed = await request('save', { revision, defaultProfile, profiles: [endpoints], retentionDays: 2 });
		assert.equal(changed.profiles[0].modelWaterfallSettings[0].speedMode, 'fast');
		assert.equal('key' in changed, false);
		await assert.rejects(request('save', { revision, defaultProfile, profiles: [], retentionDays: 2 }), /changed/);
		assert.equal((await request('status', {}, { ...account, ownerId: 'other' })).profiles.length, 0);
		assert.equal((await request('status', {}, { ...account, origin: 'https://another.example' })).profiles.length, 0);
		const manifest = await (await fetch(new URL('/.well-known/thingtime-capabilities.json', base))).json();
		assert.equal(manifest.origin, new URL(base).origin);
		assert.equal(manifest.routes.length, 6);
		assert.equal(manifest.features['api.local-ai-proxy-chat-completions'].version, '1.0.1');
		assert.deepEqual(await (await fetch(new URL('/api/health', base))).json(), { ok: true });
		assert.equal((await fetch(base + '/v1/models')).status, 401);
		const headers = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' };
		assert.equal((await fetch(base + '/v1/models', { headers: { ...headers, Origin: 'https://another.example' } })).status, 403);
		assert.equal((await fetch(base + '/profiles/deleted/v1/models', { headers })).status, 404);
		assert.equal((await (await fetch(base + '/profiles/research/v1/models', { headers })).json())
			.data.find((model: { id: string }) => model.id === 'codex-fixture').primary, true);
		const reply = await fetch(base + '/profiles/research/v1/chat/completions', { method: 'POST', headers,
			body: JSON.stringify({ model: 'ignored', messages: [{ role: 'user', content: 'private fixture message' }] }) });
		assert.equal(reply.status, 200);
		assert.equal((await reply.json()).choices[0].message.content, 'fixture reply');
		assert.deepEqual(routed[0].modelWaterfall, ['codex-fixture', 'codex-fixture']);
		const activity = await request('activity', { filter: 'completions' });
		assert.equal(activity.entries[0].usage.total_tokens, 3);
		assert.doesNotMatch(JSON.stringify(activity), /private fixture message|fixture reply/);
		const disabled = await request('disable', { revision: changed.revision });
		assert.equal((await fetch(base + '/v1/models', { headers })).status, 401);
		assert.equal(disabled.profiles[0].id, 'research');
	} finally {
		await service.close();
		await rm(root, { force: true, recursive: true });
	}
});

test('routes each compatible profile to its own server, falls back only on explicit unknown-model errors, and imports legacy settings', async () => {
	const root = await mkdtemp(join(tmpdir(), 'thingtime-proxy-test-'));
	const legacyConfig = join(root, 'legacy.json');
	await writeFile(legacyConfig, JSON.stringify({ modelWaterfall: ['codex-default'], profiles: [
		{ id: 'original', name: 'Original', modelWaterfall: ['custom-model', 'codex-default'], reasoningEffort: 'high' }
	] }), { mode: 0o600 });
	const observed: { model: string; reasoning_effort?: string }[] = [];
	const upstream = createServer(async (incoming, response) => {
		response.setHeader('Content-Type', 'application/json');
		assert.equal(incoming.headers.authorization, undefined);
		if (incoming.url === '/redirect/v1/models') {
			response.writeHead(302, { Location: '/other/v1/models' });
			return response.end();
		}
		if (incoming.url === '/other/v1/models') return response.end(JSON.stringify({ data: [{ id: 'local-model' }] }));
		assert.equal(incoming.url, '/other/v1/chat/completions');
		const chunks: Buffer[] = [];
		for await (const chunk of incoming) chunks.push(chunk);
		const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		observed.push(body);
		if (body.model === 'missing-model') {
			response.statusCode = 404;
			return response.end(JSON.stringify({ error: { code: 'model_not_found' } }));
		}
		response.end(JSON.stringify({ model: body.model, choices: [{ message: { content: 'local reply' } }] }));
	});
	await new Promise<void>(resolve => upstream.listen(0, '127.0.0.1', resolve));
	const service = new LocalAIProxy({ root: join(root, 'proxy'), legacyConfig, port: 0 });
	const request = (operation: string, input: Record<string, unknown> = {}) => service.manage({ ...account, operation, input });
	try {
		const imported = await request('legacy', { revision: null });
		assert.equal(imported.profiles[0].id, 'original');
		assert.equal(imported.profiles[0].modelWaterfallSettings[1].reasoningEffort, 'high');
		assert.ok(await readFile(legacyConfig));
		const enabled = await request('enable', { revision: imported.revision });
		const address = upstream.address();
		assert.ok(address && typeof address === 'object');
		const endpoint = `http://127.0.0.1:${address.port}/other/v1`;
		const upstreamProfile = { id: 'other', name: 'Other app', target: 'compatible', endpoint,
			modelWaterfall: ['missing-model', 'local-model'],
			modelWaterfallSettings: [{ reasoningEffort: 'high' }, { reasoningEffort: 'low' }] };
		await assert.rejects(request('discover', { endpoint: 'https://remote.example:5001/v1' }), /loopback/);
		assert.deepEqual(await request('discover', { endpoint }), [{ id: 'local-model' }]);
		await assert.rejects(request('discover', { endpoint: endpoint.replace('/other/', '/redirect/') }), /returned a redirect/);
		await assert.rejects(request('discover', { endpoint: endpoint.replace('127.0.0.1', 'localhost') }), /loopback/);
		await assert.rejects(request('discover', { endpoint: enabled.base + '/v1' }), /different port/);
		await request('save', { revision: enabled.revision, profiles: [upstreamProfile], defaultProfile: enabled.defaultProfile, retentionDays: 7 });
		const { key } = await request('key');
		const url = enabled.base + '/profiles/other/v1/chat/completions';
		const result = await fetch(url, { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
			body: JSON.stringify({ model: 'ignored', reasoning_effort: 'ignored', messages: [{ role: 'user', content: 'fixture' }] }) });
		assert.equal(result.status, 200);
		assert.equal((await result.json()).model, 'local-model');
		assert.deepEqual(observed.map(row => [row.model, row.reasoning_effort]), [['missing-model', 'high'], ['local-model', 'low']]);
	} finally {
		upstream.closeAllConnections();
		await new Promise<void>(resolve => upstream.close(() => resolve()));
		await service.close();
		await rm(root, { force: true, recursive: true });
	}
});
