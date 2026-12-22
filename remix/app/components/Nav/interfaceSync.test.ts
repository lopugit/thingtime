import assert from 'node:assert/strict';
import test from 'node:test';

import { InterfaceConfigConflict, createInterfaceTransport, normalizeInterfaceStyle, pickInterfaceConfig, projectInterfaceConfig } from './interfaceSync';

const owner = 'owner-1';
const config = (id: string, createdAt: string, settings: unknown = { mode: 'builder', builderVariant: 'orbit' }) => ({
	id,
	author: { id: owner },
	thingtime: ['settings-config'],
	crystal: { name: 'Interface style', surface: 'interface', settings },
	createdAt,
	updatedAt: `${createdAt}-u`
});

test('only this account’s interface configs are read, with a safe style', () => {
	assert.deepEqual(projectInterfaceConfig(config('a', '2026-12-01'), owner), { id: 'a', revision: '2026-12-01-u', createdAt: '2026-12-01', mode: 'builder', builderVariant: 'orbit' });
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), author: { id: 'someone' } }, owner), null);
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), crystal: { surface: 'drawer', settings: {} } }, owner), null);
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), thingtime: ['data'] }, owner), null);
	assert.deepEqual(normalizeInterfaceStyle({ mode: 'other', builderVariant: 'classic' }), { mode: 'builder', builderVariant: 'halo' });
	assert.deepEqual(normalizeInterfaceStyle(null), { mode: 'builder', builderVariant: 'halo' });
});

test('a config saved in native mode reads as Builder Thingtime with its Builder style', () => {
	assert.deepEqual(normalizeInterfaceStyle({ mode: 'native', builderVariant: 'orbit' }), { mode: 'builder', builderVariant: 'orbit' });
	const saved = projectInterfaceConfig(config('a', '2026-12-01', { mode: 'native', builderVariant: 'orbit' }), owner);
	assert.deepEqual([saved?.mode, saved?.builderVariant], ['builder', 'orbit']);
});

test('every device picks the oldest config, so racing devices converge', () => {
	const configs = [config('b', '2026-12-02'), config('c', '2026-12-01'), config('a', '2026-12-01')].map((thing) => projectInterfaceConfig(thing, owner)!);
	assert.equal(pickInterfaceConfig(configs)?.id, 'a');
	assert.equal(pickInterfaceConfig([]), null);
});

test('the transport lists every page, fences writes and reports conflicts', async () => {
	const calls: { url: string; init: RequestInit }[] = [];
	const replies: Response[] = [
		Response.json({ ok: true, things: [config('b', '2026-12-02'), { id: 'x', author: { id: owner }, thingtime: ['settings-config'], crystal: { surface: 'drawer' }, updatedAt: '1' }], nextCursor: 'next' }),
		Response.json({ ok: true, things: [config('a', '2026-12-01')], nextCursor: null }),
		Response.json({ ok: true, thing: config('a', '2026-12-01', { mode: 'builder', builderVariant: 'halo' }) }),
		Response.json({ ok: false, error: 'stale' }, { status: 409 })
	];
	const fetcher = (async (url: string, init: RequestInit) => {
		calls.push({ url, init });
		return replies.shift()!;
	}) as typeof fetch;
	// The capability check reads the selected origin's manifest; stub it as compatible.
	const transport = createInterfaceTransport(owner, 'plane-1', fetcher, async () => undefined);

	const found = await transport.find();
	assert.equal(found?.id, 'a');
	assert.match(calls[1].url, /cursor=next/);
	assert.equal((calls[0].init.headers as Record<string, string>)['X-Thingtime-Expected-Actor'], owner);
	assert.equal((calls[0].init.headers as Record<string, string>)['X-Thingtime-Expected-Data-Plane'], 'plane-1');

	const updated = await transport.update(found!, { mode: 'builder', builderVariant: 'halo' });
	assert.deepEqual([updated.mode, updated.builderVariant], ['builder', 'halo']);
	assert.deepEqual(JSON.parse(String(calls[2].init.body)), { id: 'a', crystal: { settings: { mode: 'builder', builderVariant: 'halo' } }, expectedUpdatedAt: '2026-12-01-u' });

	await assert.rejects(transport.update(updated, { mode: 'builder', builderVariant: 'orbit' }), InterfaceConfigConflict);
});
