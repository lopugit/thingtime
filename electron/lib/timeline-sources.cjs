// Local Timeline sources: read-only histories kept on this device, published to
// History as a registry so it needs no code per source. Each entry is a Timeline
// event about a device-stored Thing (`store: "device:<deviceId>"`). Those Things,
// their events and the notes and names added to them stay on this device: the
// Timeline server refuses any event that carries a `store`. Saving one to the
// account is the owner's choice per Thing or folder: Thingtime Node then uploads
// its records (never file contents) with this device's own credential, and keeps
// uploading new changes until the owner chooses Keep on this device.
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
const OWNER = /^[A-Za-z0-9_-]{1,128}$/;
// Processing batches, not limits: a large folder is sent in many requests.
const SAVE_THINGS = 200;
const SAVE_EVENTS = 100;
// Under Thingtime Node's 1 MiB local message frame.
const SAVE_BYTES = 600_000;
const HISTORY_PAGE = 500;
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
	if (action === 'reveal' || action === 'open-commander' || action === 'keep') return { action, thingId };
	if (action === 'save') {
		if (typeof request.ownerId !== 'string' || !OWNER.test(request.ownerId)) throw new Error('Sign in to save to your account.');
		return { action, thingId, ownerId: request.ownerId };
	}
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
	/** `node` saves through Thingtime Node: `save({ ownerId, deviceId, body })` and
	 * `pairedDeviceIds()`. Without it the source is read-only. */
	constructor({ files, userData, reveal, openExternal, node = null, deviceKey = macDeviceKey, now = () => new Date() }) {
		this.files = files;
		this.propertiesFile = path.join(userData, 'device-things.json');
		this.reveal = reveal;
		this.openExternal = openExternal;
		this.deviceKey = deviceKey;
		this.now = now;
		// Thing id to path for the Things this source returned. Actions take a
		// Thing id, never a path, so a page can only act on what it was shown.
		this.paths = new Map();
		this.types = new Map();
		this.node = node;
		this.writes = Promise.resolve();
		this.syncing = Promise.resolve();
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
			return { version: TIMELINE_SOURCES_VERSION, sources: [{ id: FILES, label: 'Files on this Mac', types: ['file', 'folder', 'app'], version: '1.0.0', store, ...(this.node ? { saves: true } : {}) }] };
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
		if (request.action === 'save') return this.#save(request, filePath);
		if (request.action === 'keep') return this.#keep(request.thingId);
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
			this.types.set(event.thingId, TYPES[entry.kind] ?? 'file');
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
		const { saved } = await this.#document();
		const storage = {};
		for (const thing of things.values()) {
			const state = savedState(saved, thing.id, thing.path);
			if (state) storage[thing.id] = state;
		}
		return { version: TIMELINE_SOURCES_VERSION, available: true, events, things: [...things.values()], notes, names, saved: storage, next: page.next ?? null };
	}

	async #document() {
		try {
			const value = JSON.parse(await fs.readFile(this.propertiesFile, 'utf8'));
			if (value?.formatVersion !== 1) return { things: {}, saved: {} };
			return { things: plain(value.things) ? value.things : {}, saved: plain(value.saved) ? value.saved : {} };
		} catch (error) {
			if (error.code === 'ENOENT') return { things: {}, saved: {} };
			throw error;
		}
	}

	async #properties() {
		return (await this.#document()).things;
	}

	/** One write at a time to `device-things.json`, which only this app reads. */
	#update(change) {
		const run = this.writes.then(async () => {
			const document = await this.#document();
			const result = await change(document);
			const temporary = `${this.propertiesFile}.${process.pid}.tmp`;
			await fs.writeFile(temporary, JSON.stringify({ formatVersion: 1, ...document }), { mode: 0o600 });
			await fs.rename(temporary, this.propertiesFile);
			return result;
		});
		this.writes = run.catch(() => {});
		return run;
	}

	/** Notes and names are properties of the device Thing, kept on this device. */
	#change(request) {
		return this.#update(({ things }) => {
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
			return { version: TIMELINE_SOURCES_VERSION, ok: true, notes: thing.notes[request.eventId] ?? [], name: thing.names[request.eventId] ?? null };
		});
	}

	/** Save to account (a file or app) or Sync this folder (a folder and everything in it). */
	async #save({ thingId, ownerId }, filePath) {
		if (!this.node) throw new Error('Saving to your account needs the installed Thingtime app.');
		const type = this.types.get(thingId) ?? 'file';
		await this.#update(({ saved }) => {
			const before = saved[thingId]?.ownerId === ownerId ? saved[thingId] : null;
			saved[thingId] = { path: filePath, type, ownerId, deviceId: before?.deviceId ?? null, status: 'syncing', cursor: before?.cursor ?? 0,
				inside: type === 'folder', error: null, savedAt: before?.savedAt ?? this.now().toISOString(), syncedAt: before?.syncedAt ?? null };
		});
		await this.sync([thingId]);
		const { saved } = await this.#document();
		return { version: TIMELINE_SOURCES_VERSION, ok: !saved[thingId]?.error, saved: savedState(saved, thingId, filePath) };
	}

	/** Keep on this device: stop uploading. The account copy and its history stay. */
	async #keep(thingId) {
		const kept = await this.#update(({ saved }) => {
			if (!saved[thingId]) return false;
			saved[thingId].status = 'kept';
			return true;
		});
		return { version: TIMELINE_SOURCES_VERSION, ok: kept };
	}

	/** Uploads new changes for every saved Thing, or only `ids`. One run at a time. */
	sync(ids = null) {
		const run = this.syncing.then(() => this.#syncAll(ids));
		this.syncing = run.catch(() => {});
		return run;
	}

	async #syncAll(ids) {
		if (!this.node) return;
		const { saved } = await this.#document();
		const due = Object.keys(saved).filter((thingId) => saved[thingId].status === 'syncing' && (!ids || ids.includes(thingId)));
		if (!due.length) return;
		const deviceId = await this.deviceId();
		for (const thingId of due) {
			let outcome;
			try {
				outcome = await this.#syncOne(deviceId, thingId, saved[thingId]);
			} catch (error) {
				// Thingtime Node's refusals are fixed text; anything else may name a path.
				outcome = { error: error?.code && typeof error.message === 'string' ? error.message.slice(0, 300) : 'Could not save to your account. Try again later.' };
			}
			await this.#update(({ saved: current }) => {
				if (current[thingId]?.status !== 'syncing') return;
				Object.assign(current[thingId], outcome, { syncedAt: this.now().toISOString() });
			});
		}
	}

	async #syncOne(deviceId, thingId, entry) {
		const store = `device:${deviceId}`;
		const folder = entry.type === 'folder';
		// Newest first back to the last saved change, then sent oldest first.
		let inside = folder;
		let rows = [];
		for (let before = null; ; ) {
			const page = await this.files.request({ version: FILE_HISTORY_VERSION, before, limit: HISTORY_PAGE, ...(inside ? { under: entry.path } : { path: entry.path }) });
			if (!page.available) {
				// An older Commander cannot read a whole folder: save the folder itself.
				if (inside && page.reason === 'commander-outdated') {
					inside = false;
					rows = [];
					before = null;
					continue;
				}
				throw Object.assign(new Error("Commander's history is unavailable on this Mac."), { code: 'history_unavailable' });
			}
			const fresh = page.entries.filter((row) => row.id > entry.cursor && OPERATIONS[row.event]);
			rows.push(...fresh);
			if (page.next == null || page.entries.some((row) => row.id <= entry.cursor)) break;
			before = page.next;
		}
		rows.reverse();
		const idOf = (filePath) => deviceThing(deviceId, filePath);
		const records = new Map();
		const add = (filePath, kind, row) =>
			records.set(idOf(filePath), {
				id: idOf(filePath),
				type: filePath === entry.path ? entry.type : (TYPES[kind] ?? 'file'),
				parentId: filePath === entry.path ? null : idOf(path.dirname(filePath)),
				name: path.basename(filePath) || filePath,
				path: filePath,
				size: row?.size ?? null,
				modifiedAt: row ? iso(row.modifiedAtMs) : null,
				indexedAt: row ? iso(row.indexedAtMs) : null
			});
		if (!entry.cursor) add(entry.path, null, null);
		else if (!rows.length) return { error: null, inside };
		for (const row of rows) {
			// Folders between this one and a new path, if Commander has no record of them.
			for (let dir = path.dirname(row.path); dir.startsWith(`${entry.path}/`) && !records.has(idOf(dir)); dir = path.dirname(dir)) add(dir, 'directory', null);
			add(row.path, row.kind, row);
		}
		const depth = (filePath) => filePath.split('/').length;
		const things = [...records.values()].sort((a, b) => depth(a.path) - depth(b.path));
		const { things: properties } = await this.#document();
		// Every request names the saved Thing itself, so the account can say when it is kept on this device.
		const root = { id: thingId, type: entry.type, parentId: null, name: path.basename(entry.path) || entry.path, path: entry.path, size: null, modifiedAt: null, indexedAt: null };
		const send = async ({ things: batch = [], ...body }) => {
			const withRoot = batch.some((thing) => thing.id === thingId) ? batch : [root, ...batch];
			const result = await this.#post(thingId, entry, { version: 1, store, things: withRoot, events: [], notes: {}, names: {}, ...body });
			if (Array.isArray(result?.paused) && result.paused.includes(thingId)) throw Object.assign(new Error('kept'), { kept: true });
		};
		try {
			for (let start = 0; start < things.length; start += SAVE_THINGS) await send({ things: things.slice(start, start + SAVE_THINGS) });
			let batch = [];
			let bytes = 0;
			const flush = async () => {
				if (!batch.length) return;
				const notes = {};
				const names = {};
				for (const event of batch) {
					const own = properties[event.thingId];
					const list = (own?.notes?.[event.id] ?? []).map((note) => ({ id: note.id, text: note.text }));
					if (list.length) notes[event.id] = list;
					if (own?.names?.[event.id]) names[event.id] = own.names[event.id];
				}
				await send({ events: batch, notes, names });
				const cursor = Math.max(...batch.map((event) => Number(event.id.slice(event.id.lastIndexOf(':') + 1))));
				await this.#update(({ saved }) => {
					if (saved[thingId]) saved[thingId].cursor = Math.max(saved[thingId].cursor ?? 0, cursor);
				});
				batch = [];
				bytes = 0;
			};
			for (const row of rows) {
				const event = { ...fileEvent(deviceId, row), ownerId: entry.ownerId, actorId: entry.ownerId, source: 'client' };
				delete event.store;
				const size = Buffer.byteLength(JSON.stringify(event));
				if (batch.length && (batch.length >= SAVE_EVENTS || bytes + size > SAVE_BYTES)) await flush();
				batch.push(event);
				bytes += size;
			}
			await flush();
		} catch (error) {
			if (error?.kept) return { status: 'kept', error: null };
			throw error;
		}
		return { error: null, inside };
	}

	/** Sends one batch through Thingtime Node with this Mac's device for the owner's account. */
	async #post(thingId, entry, body) {
		const candidates = [...new Set([entry.deviceId, ...(await this.node.pairedDeviceIds())].filter(Boolean))];
		for (const deviceId of candidates) {
			try {
				const result = await this.node.save({ ownerId: entry.ownerId, deviceId, body });
				if (entry.deviceId !== deviceId) {
					entry.deviceId = deviceId;
					await this.#update(({ saved }) => {
						if (saved[thingId]) saved[thingId].deviceId = deviceId;
					});
				}
				return result;
			} catch (error) {
				if (error?.code !== 'not_paired') throw error;
			}
		}
		throw Object.assign(new Error('Pair this Mac with this account in Thingtime first.'), { code: 'not_paired' });
	}
}

const plain = (value) => !!value && typeof value === 'object' && !Array.isArray(value);

/** What History shows about a Thing's storage, without paths or account ids. */
function savedState(saved, thingId, filePath) {
	const own = saved[thingId];
	if (own) return { status: own.status, type: own.type, inside: own.inside === true, error: own.error ?? null, savedAt: own.savedAt ?? null, syncedAt: own.syncedAt ?? null };
	for (const [folderId, entry] of Object.entries(saved))
		if (entry.status === 'syncing' && entry.inside && filePath?.startsWith(`${entry.path}/`)) return { status: 'syncing', via: folderId, error: entry.error ?? null, savedAt: entry.savedAt ?? null, syncedAt: entry.syncedAt ?? null };
	return null;
}

module.exports = { TimelineSources, TIMELINE_SOURCES_VERSION, fileEvent, deviceThing };
