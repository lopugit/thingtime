import { createHash } from 'node:crypto';
import { parseTimelineEvent, type TimelineEvent } from '../../../timeline/contract';
import { isTimelineNoteText } from '../../../timeline/notes';
import { isTimelineVersionNameText } from '../../../timeline/versionNames';
import { StorageMutationError } from '../storage/storageCore';
import { createThing, updateThing, isFail, type Fail } from '../things/things';
import { automaticThingCloudSyncAllowed } from '../things/thingStoragePolicy';
import { appendTimelineEvent } from '../timeline/repository';
import { handleNoteRequest } from '../timeline/notes';
import { handleVersionNameCommand } from '../timeline/versionNames';
import { getHomeThingsCollection, getSessionsCollection, getThingsCollection, withMongoTransaction } from '../mongodb/collections';
import { deviceExistsForOwner } from './devices';
import type { DeviceActor } from './deviceAuth';

/**
 * Saves device-stored Things, such as file records Commander keeps on a Mac,
 * to the account with the same ids. Only the record moves: never file
 * contents. Files and apps become general `data` Things and folders stay
 * folders. History, notes and names go with them. A Thing whose cloud sync is
 * paused (Keep on this device) is skipped, so un-syncing stops uploads.
 * Paths are private: they are stored in the owner's private Thing and never
 * appear in errors or logs.
 */
export const DEVICE_THINGS_VERSION = 1;
const STORE = /^device:[a-f0-9]{24}$/;
const TYPES = ['file', 'folder', 'app'] as const;
const MAX_THINGS = 200;
const MAX_EVENTS = 500;
const MAX_DEPTH = 64;

export type DeviceThingRecord = {
	id: string;
	type: (typeof TYPES)[number];
	parentId: string | null;
	name: string;
	path: string;
	size: number | null;
	modifiedAt: string | null;
	indexedAt: string | null;
};
export type DeviceNoteRecord = { id: string; text: string };
export type SaveDeviceThings = {
	version: typeof DEVICE_THINGS_VERSION;
	store: `device:${string}`;
	things: DeviceThingRecord[];
	/** Oldest first, so each event's parent is already saved. */
	events: TimelineEvent[];
	notes: Record<string, DeviceNoteRecord[]>;
	names: Record<string, string>;
};
export type SaveDeviceThingsResult = { ok: true; saved: string[]; paused: string[]; events: number } | Fail;

const fail = (status: number, error: string): Fail => ({ ok: false, status, error });
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const time = (value: unknown) => value === null || (typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)));
const thingIdIn = (store: string) => new RegExp(`^${store}:[a-f0-9]{32}$`);
const eventIdIn = (store: string) => new RegExp(`^${store}:history:[0-9]{1,16}$`);
/** A stable UUID v4-shaped id for a retry-safe command, derived from what it does. */
const operationId = (...parts: string[]) => {
	const hex = createHash('sha256').update(JSON.stringify(parts)).digest('hex');
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${'89ab'[parseInt(hex[16], 16) % 4]}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
};

export function parseSaveDeviceThings(input: unknown, ownerId: string): SaveDeviceThings | Fail {
	if (!object(input) || input.version !== DEVICE_THINGS_VERSION || typeof input.store !== 'string' || !STORE.test(input.store))
		return fail(400, 'Invalid device Things request');
	const store = input.store as `device:${string}`;
	const things = Array.isArray(input.things) ? input.things : [];
	const events = Array.isArray(input.events) ? input.events : [];
	if (things.length > MAX_THINGS || events.length > MAX_EVENTS) return fail(413, `Send at most ${MAX_THINGS} Things and ${MAX_EVENTS} changes per request`);
	const ids = thingIdIn(store);
	const records: DeviceThingRecord[] = [];
	for (const thing of things) {
		if (
			!object(thing) ||
			typeof thing.id !== 'string' ||
			!ids.test(thing.id) ||
			!TYPES.includes(thing.type as any) ||
			!(thing.parentId === null || (typeof thing.parentId === 'string' && ids.test(thing.parentId))) ||
			typeof thing.name !== 'string' ||
			!thing.name.trim() ||
			thing.name.length > 1024 ||
			typeof thing.path !== 'string' ||
			!thing.path.startsWith('/') ||
			thing.path.length > 4096 ||
			!(thing.size === null || (Number.isSafeInteger(thing.size) && (thing.size as number) >= 0)) ||
			!time(thing.modifiedAt) ||
			!time(thing.indexedAt)
		)
			return fail(400, 'Invalid device Thing');
		records.push({ id: thing.id, type: thing.type as DeviceThingRecord['type'], parentId: thing.parentId as string | null, name: thing.name.trim(), path: thing.path, size: thing.size as number | null, modifiedAt: thing.modifiedAt as string | null, indexedAt: thing.indexedAt as string | null });
	}
	const parsed: TimelineEvent[] = [];
	for (const input of events) {
		let event: TimelineEvent;
		try {
			event = parseTimelineEvent(input);
		} catch {
			return fail(400, 'Invalid device change');
		}
		const snapshot = event.after ?? event.before;
		if (
			event.ownerId !== ownerId ||
			event.actorId !== ownerId ||
			event.source !== 'client' ||
			event.mode !== 'revision' ||
			event.branchId !== 'main' ||
			event.dependencies.length ||
			!['create', 'update', 'delete'].includes(event.operation) ||
			!eventIdIn(store).test(event.id) ||
			!ids.test(event.thingId) ||
			snapshot?.adapter !== 'device-file'
		)
			return fail(400, 'Invalid device change');
		parsed.push(event);
	}
	const notes: Record<string, DeviceNoteRecord[]> = {};
	const names: Record<string, string> = {};
	const eventIds = new Set(parsed.map((event) => event.id));
	for (const [eventId, list] of Object.entries(object(input.notes) ? input.notes : {})) {
		if (!eventIds.has(eventId) || !Array.isArray(list)) return fail(400, 'Notes must belong to a change in this request');
		if (!list.every((note) => object(note) && typeof note.id === 'string' && /^[0-9a-f-]{36}$/.test(note.id) && isTimelineNoteText(note.text)))
			return fail(400, 'Invalid note');
		notes[eventId] = list.map((note: any) => ({ id: note.id, text: note.text }));
	}
	for (const [eventId, name] of Object.entries(object(input.names) ? input.names : {})) {
		if (!eventIds.has(eventId) || !isTimelineVersionNameText(name)) return fail(400, 'Names must belong to a change in this request');
		names[eventId] = name;
	}
	return { version: DEVICE_THINGS_VERSION, store, things: records, events: parsed, notes, names };
}

const crystalOf = (thing: DeviceThingRecord, store: string) => {
	const metadata = { type: thing.type, path: thing.path, size: thing.size, modifiedAt: thing.modifiedAt, indexedAt: thing.indexedAt, contents: 'on-device', store };
	return thing.type === 'folder' ? { name: thing.name, metadata } : { name: thing.name, type: thing.type, metadata };
};

const dependencies = {
	things: getThingsCollection,
	homeThings: getHomeThingsCollection,
	transaction: withMongoTransaction,
	create: createThing,
	update: updateThing,
	append: appendTimelineEvent,
	note: handleNoteRequest,
	name: handleVersionNameCommand,
	cloudSyncAllowed: automaticThingCloudSyncAllowed,
	/** Another paired device that still has a live session. */
	deviceLive: async (ownerId: string, deviceId: string) => {
		if (!(await deviceExistsForOwner(ownerId, deviceId))) return false;
		const sessions = await getSessionsCollection();
		return !!(await sessions.findOne(
			{ purpose: 'device', userId: ownerId, 'meta.deviceId': deviceId, revokedAt: null, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] },
			{ projection: { _id: 1 } }
		));
	}
};

export function createDeviceThingsService(overrides: Partial<typeof dependencies> = {}) {
	const deps = { ...dependencies, ...overrides };
	/** Paused here, or under a paused folder: Keep on this device stops uploads. */
	const paused = async (home: any, things: any, ownerId: string, id: string) => {
		let current: string | null = id;
		for (let depth = 0; current && depth < MAX_DEPTH; depth += 1) {
			if (!(await deps.cloudSyncAllowed(home, ownerId, current))) return true;
			const doc: any = await things.findOne({ shareId: current, ownerId }, { projection: { folderId: 1 } });
			current = typeof doc?.folderId === 'string' && doc.folderId.startsWith('device:') ? doc.folderId : null;
		}
		return false;
	};
	return async (actor: DeviceActor, input: unknown): Promise<SaveDeviceThingsResult> => {
		const request = parseSaveDeviceThings(input, actor.userId);
		if (isFail(request)) return request;
		const things = await deps.things();
		const home = await deps.homeThings();
		// A store belongs to one paired device at a time: another live device that
		// saved into it keeps it. A disconnected one hands it to the next pairing.
		const writers: unknown[] = await things.distinct('sourceDeviceId', { ownerId: actor.userId, shareId: { $regex: `^${request.store}:` } });
		for (const writer of writers)
			if (typeof writer === 'string' && writer !== actor.deviceId && (await deps.deviceLive(actor.userId, writer)))
				return fail(403, "This Mac's records are saved by another paired device. Disconnect it first.");
		const saved: string[] = [];
		const skipped = new Set<string>();
		for (const thing of request.things) {
			const existing: any = await things.findOne({ shareId: thing.id }, { projection: { ownerId: 1, sourceDeviceId: 1, crystal: 1 } });
			if (existing && existing.ownerId !== actor.userId) return fail(404, 'Thing not found');
			// An existing Thing checks itself and its folders; a new one checks the folder it would go into.
			if (await paused(home, things, actor.userId, existing ? thing.id : thing.parentId ?? '')) {
				skipped.add(thing.id);
				continue;
			}
			// A folder the device has no record of yet only needs to exist; never replace known details with unknown ones.
			if (existing && thing.indexedAt === null) {
				saved.push(thing.id);
				continue;
			}
			const crystal = crystalOf(thing, request.store);
			// Nest under the parent folder only once that folder is in the account.
			const parent: any = thing.parentId ? saved.includes(thing.parentId) || (await things.findOne({ shareId: thing.parentId, ownerId: actor.userId, thingtime: 'folder' }, { projection: { _id: 1 } })) : null;
			// The uploaded Mac events are this Thing's history, so these writes add no
			// revision of their own. A Thing id is its path, so only its details change;
			// a name or other property set in the account stays.
			const result = existing
				? JSON.stringify(existing.crystal?.metadata) === JSON.stringify(crystal.metadata)
					? null
					: await deps.update(actor.userId, thing.id, { crystal: { metadata: crystal.metadata } }, { recordsOwnHistory: true })
				: await deps.create(
						actor.userId,
						{ shareId: thing.id, thingtime: [thing.type === 'folder' ? 'folder' : 'data'], crystal, folderId: parent ? thing.parentId : null, acl: ['tt:user'] },
						null,
						null,
						{ sourceDeviceId: actor.deviceId, deviceStore: request.store, recordsOwnHistory: true }
				  );
			if (result && isFail(result)) return result.status === 409 ? fail(409, 'A device Thing changed while saving. Try again.') : fail(result.status, 'This device Thing could not be saved');
			saved.push(thing.id);
		}
		let appended = 0;
		const owned = new Map<string, boolean>();
		for (const event of request.events) {
			if (!owned.has(event.thingId)) {
				const doc: any = await things.findOne({ shareId: event.thingId }, { projection: { ownerId: 1 } });
				owned.set(event.thingId, doc?.ownerId === actor.userId && !(await paused(home, things, actor.userId, event.thingId)));
			}
			if (!owned.get(event.thingId)) {
				skipped.add(event.thingId);
				continue;
			}
			await deps.transaction((session) => deps.append(things, event, session));
			appended += 1;
			for (const note of request.notes[event.id] ?? [])
				await deps.note(actor.userId, { command: 'add-note', operationId: operationId('device-note', note.id), eventId: event.id, thingId: event.thingId, text: note.text });
			const name = request.names[event.id];
			if (name)
				await deps.name(actor.userId, { command: 'name-version', operationId: operationId('device-name', event.id, name), eventId: event.id, thingId: event.thingId, name, expectedRevision: 0 }).catch((error: unknown) => {
					// Already named in the account: the account's name stays.
					if (!(error instanceof StorageMutationError && error.status === 409)) throw error;
				});
		}
		return { ok: true, saved, paused: [...skipped], events: appended };
	};
}

export const saveDeviceThings = createDeviceThingsService();
export const deviceThingOperationId = operationId;
