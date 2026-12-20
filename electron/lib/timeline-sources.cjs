// Local Timeline sources: read-only histories kept on this device, published to
// History as a registry so it needs no code per source. Each entry is a Timeline
// event about a device-stored Thing (`store: "device:<deviceId>"`). Those Things,
// their events and the notes and names added to them stay on this device: the
// Timeline server refuses any event that carries a `store`.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { FILE_HISTORY_VERSION } = require('./commander-file-history.cjs');

const TIMELINE_SOURCES_VERSION = '1.0.0';
const FILES = 'commander-files';
const ADAPTER = 'device-file';
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;
const VERBS = { added: 'Added', changed: 'Changed', removed: 'Removed' };
const OPERATIONS = { added: 'create', changed: 'update', removed: 'delete' };
const ID = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,199}$/;
// Commander's record kinds as Thing types.
const TYPES = { file: 'file', directory: 'folder', application: 'app' };

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');

/** A stable id for this Mac, the same in every Thingtime app on it. The hardware
 * UUID is hashed so it never leaves this process. */
async function macDeviceKey() {
	const { stdout } = await promisify(execFile)('/usr/sbin/ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 3000 });
	const uuid = /"IOPlatformUUID" = "([^"]+)"/.exec(stdout)?.[1];
	if (!uuid) throw new Error('This Mac has no hardware UUID.');
	return uuid;
}

const iso = (ms) => (Number.isSafeInteger(ms) ? new Date(ms).toISOString() : null);

function deviceThing(deviceId, filePath) {
	return `device:${deviceId}:${hash(filePath).slice(0, 32)}`;
}

/** A Timeline event for one Commander history entry. */
function fileEvent(deviceId, entry) {
	const store = `device:${deviceId}`;
	const eventId = (id) => `${store}:history:${id}`;
	const state = (row) => ({ adapter: ADAPTER, version: 1, value: { path: entry.path, kind: entry.kind, size: row.size ?? null, modifiedAt: iso(row.modifiedAtMs), indexedAt: iso(row.indexedAtMs) } });
	const operation = OPERATIONS[entry.event];
	const current = state(entry);
	const previous = entry.previous ? state(entry.previous) : null;
	// History before Commander kept it is unknown: a change then shows only the path.
	const before = operation === 'create' ? null : previous ?? (operation === 'delete' ? current : { adapter: ADAPTER, version: 1, value: { path: entry.path, kind: entry.kind } });
	return {
		formatVersion: 1,
		id: eventId(entry.id),
		ownerId: store,
		thingId: deviceThing(deviceId, entry.path),
		branchId: 'main',
		parentIds: entry.previous ? [eventId(entry.previous.id)] : [],
		operationId: eventId(entry.id),
		actorId: 'commander',
		source: 'system',
		clientId: null,
		occurredAt: new Date(entry.indexedAtMs).toISOString(),
		mode: 'revision',
		operation,
		label: `${VERBS[entry.event]} on this Mac`,
		before,
		after: operation === 'delete' ? null : current,
		dependencies: [],
		store
	};
}

function parseRequest(request) {
	if (!request || typeof request !== 'object' || request.version !== TIMELINE_SOURCES_VERSION) throw new Error('Unsupported Timeline sources request.');
	const { action } = request;
	if (action === 'list') return { action };
	if (request.source !== FILES) throw new Error('Unknown Timeline source.');
	const thingId = request.thingId ?? null;
	if (thingId !== null && (typeof thingId !== 'string' || !ID.test(thingId))) throw new Error('Invalid Thing.');
	if (action === 'read') {
		const { before = null, limit = DEFAULT_LIMIT, includeIgnored = false } = request;
		if (before !== null && !(Number.isSafeInteger(before) && before > 0)) throw new Error('Invalid cursor.');
		if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error('Invalid page size.');
		if (typeof includeIgnored !== 'boolean') throw new Error('Invalid option.');
		return { action, thingId, before, limit, includeIgnored };
	}
	if (!thingId) throw new Error('A Thing is required.');
	if (action === 'reveal' || action === 'open-commander') return { action, thingId };
	const eventId = request.eventId;
	if (typeof eventId !== 'string' || !ID.test(eventId)) throw new Error('Invalid event.');
	if (action === 'note') {
		if (typeof request.text !== 'string' || !request.text.trim()) throw new Error('A note needs text.');
		return { action, thingId, eventId, text: request.text };
	}
	if (action === 'remove-note') {
		if (typeof request.noteId !== 'string' || !ID.test(request.noteId)) throw new Error('Invalid note.');
		return { action, thingId, eventId, noteId: request.noteId };
	}
	if (action === 'name') {
		if (request.name !== null && (typeof request.name !== 'string' || !request.name.trim())) throw new Error('Invalid name.');
		return { action, thingId, eventId, name: request.name === null ? null : request.name.trim() };
	}
	throw new Error('Unsupported Timeline sources action.');
}

class TimelineSources {
	constructor({ files, userData, reveal, openExternal, deviceKey = macDeviceKey, now = () => new Date() }) {
		this.files = files;
		this.propertiesFile = path.join(userData, 'device-things.json');
		this.reveal = reveal;
		this.openExternal = openExternal;
		this.deviceKey = deviceKey;
		this.now = now;
		// Thing id to path for the Things this source returned. Actions take a
		// Thing id, never a path, so a page can only act on what it was shown.
		this.paths = new Map();
		this.writes = Promise.resolve();
	}

	async deviceId() {
		this.device ??= this.deviceKey().then((key) => hash(`thingtime-device-v1:${key}`).slice(0, 24));
		return this.device;
	}

	async request(raw) {
		const request = parseRequest(raw);
		const deviceId = await this.deviceId();
		const store = `device:${deviceId}`;
		if (request.action === 'list')
			return { version: TIMELINE_SOURCES_VERSION, sources: [{ id: FILES, label: 'Files on this Mac', types: ['file', 'folder', 'app'], version: '1.0.0', store }] };
		if (request.thingId && !request.thingId.startsWith(`${store}:`)) throw new Error('That Thing is not on this device.');
		if (request.action === 'read') return this.#read(deviceId, request);
		const filePath = this.paths.get(request.thingId);
		if (!filePath) throw new Error('Open that file in History first.');
		if (request.action === 'reveal') {
			this.reveal(filePath);
			return { version: TIMELINE_SOURCES_VERSION, ok: true };
		}
		if (request.action === 'open-commander') {
			await this.openExternal(`com.thingtime.commander://search?q=${encodeURIComponent(filePath)}`);
			return { version: TIMELINE_SOURCES_VERSION, ok: true };
		}
		if (!request.eventId.startsWith(`${store}:history:`)) throw new Error('That event is not on this device.');
		return this.#change(request);
	}

	async #read(deviceId, { thingId, before, limit, includeIgnored }) {
		let filePath = null;
		if (thingId) {
			filePath = this.paths.get(thingId);
			if (!filePath) return { version: TIMELINE_SOURCES_VERSION, available: false, reason: 'unknown-thing' };
		}
		const page = await this.files.request({ version: FILE_HISTORY_VERSION, before, limit, path: filePath, includeIgnored });
		if (!page.available) return { version: TIMELINE_SOURCES_VERSION, available: false, reason: page.reason };
		const properties = await this.#properties();
		const events = [];
		const things = new Map();
		const notes = {};
		const names = {};
		for (const entry of page.entries) {
			if (!OPERATIONS[entry.event]) continue;
			const event = fileEvent(deviceId, entry);
			events.push(event);
			this.paths.set(event.thingId, entry.path);
			if (!things.has(event.thingId)) {
				const parent = path.dirname(entry.path);
				things.set(event.thingId, {
					id: event.thingId,
					type: TYPES[entry.kind] ?? 'file',
					parentId: parent === entry.path ? null : deviceThing(deviceId, parent),
					store: event.store,
					name: path.basename(entry.path) || entry.path,
					path: entry.path
				});
			}
			const saved = properties[event.thingId];
			if (saved?.notes?.[event.id]?.length) notes[event.id] = saved.notes[event.id];
			if (saved?.names?.[event.id]) names[event.id] = saved.names[event.id];
		}
		return { version: TIMELINE_SOURCES_VERSION, available: true, events, things: [...things.values()], notes, names, next: page.next ?? null };
	}

	async #properties() {
		try {
			const value = JSON.parse(await fs.readFile(this.propertiesFile, 'utf8'));
			return value?.formatVersion === 1 && value.things && typeof value.things === 'object' ? value.things : {};
		} catch (error) {
			if (error.code === 'ENOENT') return {};
			throw error;
		}
	}

	/** Notes and names are properties of the device Thing, kept on this device. */
	#change(request) {
		const run = this.writes.then(async () => {
			const things = await this.#properties();
			const thing = (things[request.thingId] ??= { notes: {}, names: {} });
			thing.notes ??= {};
			thing.names ??= {};
			if (request.action === 'note') {
				const note = { id: crypto.randomUUID(), text: request.text, createdAt: this.now().toISOString() };
				(thing.notes[request.eventId] ??= []).push(note);
			} else if (request.action === 'remove-note') {
				const kept = (thing.notes[request.eventId] ?? []).filter((note) => note.id !== request.noteId);
				if (kept.length) thing.notes[request.eventId] = kept;
				else delete thing.notes[request.eventId];
			} else if (request.name === null) delete thing.names[request.eventId];
			else thing.names[request.eventId] = request.name;
			const temporary = `${this.propertiesFile}.${process.pid}.tmp`;
			await fs.writeFile(temporary, JSON.stringify({ formatVersion: 1, things }), { mode: 0o600 });
			await fs.rename(temporary, this.propertiesFile);
			return { version: TIMELINE_SOURCES_VERSION, ok: true, notes: thing.notes[request.eventId] ?? [], name: thing.names[request.eventId] ?? null };
		});
		this.writes = run.catch(() => {});
		return run;
	}
}

module.exports = { TimelineSources, TIMELINE_SOURCES_VERSION, fileEvent, deviceThing };
