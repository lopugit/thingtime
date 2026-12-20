import assert from 'node:assert/strict';
import test from 'node:test';
import { createDeviceThingsService, parseSaveDeviceThings, type DeviceThingRecord } from './deviceThings';
import { isDeviceThingShareId, isFail, sanitizeShareId } from '../things/things';
import type { TimelineEvent } from '../../../timeline/contract';

const OWNER = 'owner-1';
const STORE = 'device:5b2175ac1ae1c8b644f0556a';
const FOLDER = `${STORE}:${'a'.repeat(32)}`;
const FILE = `${STORE}:${'b'.repeat(32)}`;
const actor = { userId: OWNER, deviceId: 'mac-1', sessionId: 's1', capabilities: [] };

const folder: DeviceThingRecord = { id: FOLDER, type: 'folder', parentId: null, name: 'me', path: '/Users/me', size: null, modifiedAt: null, indexedAt: '2026-12-20T10:00:00.000Z' };
const file: DeviceThingRecord = { id: FILE, type: 'file', parentId: FOLDER, name: 'a.txt', path: '/Users/me/a.txt', size: 4, modifiedAt: '2026-12-20T10:00:00.000Z', indexedAt: '2026-12-20T10:00:01.000Z' };
const snapshot = (size: number) => ({ adapter: 'device-file', version: 1, value: { path: '/Users/me/a.txt', kind: 'file', size, modifiedAt: null, indexedAt: '2026-12-20T10:00:01.000Z' } });
const event = (n: number, parent: number | null): TimelineEvent => ({
	formatVersion: 1,
	id: `${STORE}:history:${n}`,
	ownerId: OWNER,
	thingId: FILE,
	branchId: 'main',
	parentIds: parent === null ? [] : [`${STORE}:history:${parent}`],
	operationId: `${STORE}:history:${n}`,
	actorId: OWNER,
	source: 'client',
	clientId: null,
	occurredAt: '2026-12-20T10:00:01.000Z',
	mode: 'revision',
	operation: parent === null ? 'create' : 'update',
	label: 'Added on this Mac',
	before: parent === null ? null : snapshot(4),
	after: snapshot(parent === null ? 4 : 8),
	dependencies: []
});
const NOTE = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const request = (extra: object = {}) => ({ version: 1, store: STORE, things: [folder, file], events: [event(1, null), event(2, 1)], notes: { [`${STORE}:history:2`]: [{ id: NOTE, text: 'checked' }] }, names: { [`${STORE}:history:2`]: 'Second' }, ...extra });

/** An in-memory account: enough of the Things collection for this service. */
function account(seed: any[] = [], options: { paused?: string[]; live?: string[] } = {}) {
	const docs = [...seed];
	const calls = { create: 0, update: 0, append: [] as string[], notes: [] as string[], names: [] as string[] };
	const match = (doc: any, filter: any) =>
		Object.entries(filter).every(([key, value]: [string, any]) =>
			value && typeof value === 'object' && '$regex' in value ? new RegExp(value.$regex).test(doc[key]) : key === 'thingtime' ? doc.thingtime?.includes(value) : doc[key] === value
		);
	const things = {
		findOne: async (filter: any) => docs.find((doc) => match(doc, filter)) ?? null,
		distinct: async (field: string, filter: any) => [...new Set(docs.filter((doc) => match(doc, filter)).map((doc) => doc[field]))]
	};
	const service = createDeviceThingsService({
		things: async () => things as any,
		homeThings: async () => ({}) as any,
		transaction: (async (work: any) => work({})) as any,
		create: (async (ownerId: string, input: any, _viewer: any, _app: any, hooks: any) => {
			calls.create += 1;
			assert.equal(hooks.recordsOwnHistory, true, 'a device save adds no automatic revision');
			docs.push({ shareId: input.shareId, ownerId, thingtime: input.thingtime, crystal: input.crystal, folderId: input.folderId, sourceDeviceId: hooks.sourceDeviceId });
			return { ok: true };
		}) as any,
		update: (async (ownerId: string, id: string, input: any, options: any) => {
			calls.update += 1;
			assert.equal(options?.recordsOwnHistory, true, 'a device save adds no automatic revision');
			assert.deepEqual(Object.keys(input.crystal), ['metadata'], 'only the details change; names set in the account stay');
			const doc = docs.find((found) => found.shareId === id)!;
			doc.crystal = { ...doc.crystal, ...input.crystal };
			return { ok: true };
		}) as any,
		append: (async (_things: any, input: TimelineEvent) => {
			calls.append.push(input.id);
			return {} as any;
		}) as any,
		note: (async (_owner: string, command: any) => {
			calls.notes.push(command.operationId);
			return { ok: true };
		}) as any,
		name: (async (_owner: string, command: any) => {
			calls.names.push(command.name);
			return { ok: true };
		}) as any,
		cloudSyncAllowed: async (_home: any, _owner: string, id: string) => !(options.paused ?? []).includes(id),
		deviceLive: async (_owner: string, deviceId: string) => (options.live ?? []).includes(deviceId)
	});
	return { docs, calls, service };
}

test('saves folders and files with the same ids, then their history, notes and names', async () => {
	const { docs, calls, service } = account();
	const result = await service(actor, request());
	assert.deepEqual(result, { ok: true, saved: [FOLDER, FILE], paused: [], events: 2 });
	assert.deepEqual(docs.find((doc) => doc.shareId === FOLDER).thingtime, ['folder']);
	const saved = docs.find((doc) => doc.shareId === FILE);
	assert.deepEqual(saved.thingtime, ['data']);
	assert.equal(saved.crystal.type, 'file');
	assert.equal(saved.crystal.metadata.contents, 'on-device');
	assert.equal(saved.folderId, FOLDER);
	assert.equal(saved.sourceDeviceId, 'mac-1');
	assert.deepEqual(calls.append, [`${STORE}:history:1`, `${STORE}:history:2`]);
	assert.equal(calls.notes.length, 1);
	assert.deepEqual(calls.names, ['Second']);
});

test('a retry changes nothing that is already saved', async () => {
	const { calls, service } = account();
	await service(actor, request());
	const notesBefore = [...calls.notes];
	const again = await service(actor, request());
	assert.equal(again.ok, true);
	assert.equal(calls.create, 2);
	assert.equal(calls.update, 0);
	// Events, notes and names replay with the same ids; their services return the stored records.
	assert.deepEqual(calls.notes, [...notesBefore, ...notesBefore]);
});

test('a file saved without its folder sits at the root until the folder is saved', async () => {
	const { docs, service } = account();
	await service(actor, request({ things: [file], events: [], notes: {}, names: {} }));
	assert.equal(docs.find((doc) => doc.shareId === FILE).folderId, null);
});

test('a placeholder folder never replaces the details already saved', async () => {
	const { docs, calls, service } = account();
	await service(actor, request({ events: [], notes: {}, names: {} }));
	await service(actor, request({ things: [{ ...folder, modifiedAt: null, indexedAt: null }], events: [], notes: {}, names: {} }));
	assert.equal(calls.update, 0);
	assert.equal(docs.find((doc) => doc.shareId === FOLDER).crystal.metadata.indexedAt, folder.indexedAt);
});

test('Keep on this device stops uploads for that Thing and everything under a paused folder', async () => {
	const { calls, service } = account([], { paused: [FOLDER] });
	await service(actor, request({ events: [], notes: {}, names: {} }));
	const before = calls.create;
	const result = await service(actor, request());
	assert.equal(result.ok, true);
	assert.equal(calls.create, before);
	assert.deepEqual(calls.append, []);
	assert.deepEqual((result as any).paused.sort(), [FILE, FOLDER].sort());
});

test('a new Thing inside a paused folder is not created', async () => {
	const { docs, calls, service } = account([{ shareId: FOLDER, ownerId: OWNER, thingtime: ['folder'], crystal: { name: 'me', metadata: {} }, sourceDeviceId: 'mac-1' }], { paused: [FOLDER] });
	const result = await service(actor, request({ things: [file], events: [], notes: {}, names: {} }));
	assert.deepEqual((result as any).paused, [FILE]);
	assert.equal(calls.create, 0);
	assert.equal(docs.length, 1);
});

test('another live paired device keeps the store; a disconnected one hands it over', async () => {
	const seed = [{ shareId: FOLDER, ownerId: OWNER, thingtime: ['folder'], crystal: {}, sourceDeviceId: 'mac-2' }];
	const live = account(seed, { live: ['mac-2'] });
	const refused = await live.service(actor, request());
	assert.equal(refused.ok, false);
	assert.equal((refused as any).status, 403);
	assert.equal(live.calls.create, 0);
	const handedOver = await account(seed, { live: [] }).service(actor, request());
	assert.equal(handedOver.ok, true);
});

test("another owner's Thing is not found, and errors never carry a path", async () => {
	const { calls, service } = account([{ shareId: FOLDER, ownerId: 'owner-2', thingtime: ['folder'], crystal: {} }]);
	const result = await service(actor, request());
	assert.deepEqual(result, { ok: false, status: 404, error: 'Thing not found' });
	assert.equal(calls.append.length, 0);
	const bad = parseSaveDeviceThings(request({ things: [{ ...file, path: 'relative/secret.txt' }] }), OWNER);
	assert.ok(isFail(bad));
	assert.doesNotMatch(JSON.stringify(bad), /secret/);
});

test('only this owner, this store and device-file revisions are accepted', () => {
	assert.ok(isFail(parseSaveDeviceThings(request({ store: 'device:nothex' }), OWNER)));
	assert.ok(isFail(parseSaveDeviceThings(request({ things: [{ ...file, id: `device:${'c'.repeat(24)}:${'b'.repeat(32)}` }] }), OWNER)));
	assert.ok(isFail(parseSaveDeviceThings(request({ events: [{ ...event(1, null), ownerId: 'owner-2', actorId: 'owner-2' }] }), OWNER)));
	assert.ok(isFail(parseSaveDeviceThings(request({ events: [{ ...event(1, null), mode: 'draft' }] }), OWNER)));
	assert.ok(isFail(parseSaveDeviceThings(request({ events: [{ ...event(1, null), store: STORE }] }), OWNER)));
	assert.ok(isFail(parseSaveDeviceThings(request({ notes: { other: [] } }), OWNER)));
	assert.ok(!isFail(parseSaveDeviceThings(request(), OWNER)));
});

test('the generic Things API refuses device ids; only the device route may use them', () => {
	assert.equal((sanitizeShareId(FILE) as any).ok, false);
	assert.ok(isDeviceThingShareId(FILE, STORE));
	assert.ok(!isDeviceThingShareId(FILE, `device:${'c'.repeat(24)}`));
	assert.ok(!isDeviceThingShareId(`${STORE}:short`, STORE));
});
