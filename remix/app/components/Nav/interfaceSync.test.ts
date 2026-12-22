import assert from 'node:assert/strict';
import test from 'node:test';

import {
	InterfaceConfigConflict,
	createInterfaceTransport,
	interfaceLoadStep,
	newerChoice,
	normalizeInterfaceStyle,
	pickInterfaceConfig,
	projectInterfaceConfig,
	readChosenAt,
	type InterfaceChoice
} from './interfaceSync';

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
	assert.deepEqual(projectInterfaceConfig(config('a', '2026-12-01'), owner), { id: 'a', revision: '2026-12-01-u', createdAt: '2026-12-01', mode: 'builder', builderVariant: 'orbit', chosenAt: null });
	assert.equal(projectInterfaceConfig(config('a', '1', { mode: 'builder', builderVariant: 'halo', chosenAt: '2026-12-18T10:00:00Z' }), owner)?.chosenAt, '2026-12-18T10:00:00.000Z');
	assert.equal(projectInterfaceConfig(config('a', '1', { mode: 'builder', builderVariant: 'halo', chosenAt: 'yesterday' }), owner)?.chosenAt, null);
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), author: { id: 'someone' } }, owner), null);
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), crystal: { surface: 'drawer', settings: {} } }, owner), null);
	assert.equal(projectInterfaceConfig({ ...config('a', '1'), thingtime: ['data'] }, owner), null);
	assert.deepEqual(normalizeInterfaceStyle({ mode: 'other', builderVariant: 'classic' }), { mode: 'builder', builderVariant: 'halo' });
	assert.deepEqual(normalizeInterfaceStyle(null), { mode: 'builder', builderVariant: 'halo' });
});

test('a config saved in native mode reads as Builder Thingtime with Halo', () => {
	assert.deepEqual(normalizeInterfaceStyle({ mode: 'native', builderVariant: 'orbit' }), { mode: 'builder', builderVariant: 'halo' });
	// The old default (native, Command), saved for every account once sync was on by default.
	const saved = projectInterfaceConfig(config('a', '2026-12-01', { mode: 'native', builderVariant: 'command' }), owner);
	assert.deepEqual([saved?.mode, saved?.builderVariant], ['builder', 'halo']);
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

	const updated = await transport.update(found!, { mode: 'builder', builderVariant: 'halo', chosenAt: '2026-12-18T10:00:00.000Z' });
	assert.deepEqual([updated.mode, updated.builderVariant], ['builder', 'halo']);
	assert.deepEqual(JSON.parse(String(calls[2].init.body)), { id: 'a', crystal: { settings: { mode: 'builder', builderVariant: 'halo', chosenAt: '2026-12-18T10:00:00.000Z' } }, expectedUpdatedAt: '2026-12-01-u' });

	await assert.rejects(transport.update(updated, { mode: 'builder', builderVariant: 'orbit', chosenAt: null }), InterfaceConfigConflict);
});

const choice = (mode: 'builder', builderVariant: 'command' | 'halo' | 'orbit', chosenAt: string | null = null): InterfaceChoice => ({ mode, builderVariant, chosenAt });
const saved = (value: InterfaceChoice) => ({ ...value, id: 'a', revision: 'r', createdAt: '2026-12-01' });

test('the newest choice wins: a stamped choice, then any picked style, then the built-in default', () => {
	assert.equal(readChosenAt('2026-12-18T10:00:00+10:00'), '2026-12-18T00:00:00.000Z');
	assert.equal(readChosenAt(1734480000000), null);
	const defaultStyle = choice('builder', 'halo');
	const picked = choice('builder', 'orbit');
	const stampedEarly = choice('builder', 'halo', '2026-12-18T09:00:00.000Z');
	const stampedLate = choice('builder', 'halo', '2026-12-18T11:00:00.000Z');
	assert.equal(newerChoice(picked, defaultStyle), true);
	assert.equal(newerChoice(stampedEarly, picked), true);
	assert.equal(newerChoice(stampedLate, stampedEarly), true);
	assert.equal(newerChoice(defaultStyle, picked), false);
	// A tie keeps the saved one, so the first device to load wins between unstamped picks.
	assert.equal(newerChoice(choice('builder', 'command'), picked), false);
});

test('on load a following device saves its choice when none is saved or its own is newer, else takes the account\'s', () => {
	// An account from before sync was on by default: this device seeds it.
	assert.equal(interfaceLoadStep(null, choice('builder', 'halo')), 'save');
	// A device that never picked a style never overwrites one that was picked.
	assert.equal(interfaceLoadStep(saved(choice('builder', 'orbit')), choice('builder', 'halo')), 'take');
	assert.equal(interfaceLoadStep(saved(choice('builder', 'halo')), choice('builder', 'orbit')), 'save');
	assert.equal(interfaceLoadStep(saved(choice('builder', 'orbit', '2026-12-18T09:00:00.000Z')), choice('builder', 'halo', '2026-12-18T11:00:00.000Z')), 'save');
	assert.equal(interfaceLoadStep(saved(choice('builder', 'orbit', '2026-12-18T11:00:00.000Z')), choice('builder', 'halo', '2026-12-18T09:00:00.000Z')), 'take');
	assert.equal(interfaceLoadStep(saved(choice('builder', 'orbit', '2026-12-18T11:00:00.000Z')), choice('builder', 'orbit', '2026-12-18T11:00:00.000Z')), 'keep');
	// The same style with an older stamp still takes the account's stamp, so it is not newer later.
	assert.equal(interfaceLoadStep(saved(choice('builder', 'orbit', '2026-12-18T11:00:00.000Z')), choice('builder', 'orbit')), 'take');
});
