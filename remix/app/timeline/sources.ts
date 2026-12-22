import { historyComparison, historyDay, type HistoryCard } from './browserModel.ts';
import type { TimelineChange, TimelineValue } from './changes.ts';
import type { TimelineEvent } from './contract.ts';
import type { LocalTimelineRow } from './localStore.ts';
import type { HistoryNoteView } from './notes.ts';

/**
 * A Timeline source is a read-only history that History discovers instead of
 * hard-coding, such as Commander's file history on this Mac. Its manifest says
 * what it is; each entry is a real Timeline event about a Thing kept in the
 * source's `store`. A device store (`device:<deviceId>`) never leaves that
 * device: the Timeline server refuses events that carry one.
 */
export type TimelineSourceManifest = {
	id: string;
	label: string;
	/** Thing types its events are about, such as `file` and `folder`. */
	types: string[];
	version: string;
	store: `device:${string}`;
	/** The source can save its Things to the account (Save to account, Sync this folder). */
	saves?: boolean;
};
/** A device-stored Thing. Its type narrows a plain Thing; the source owns
 * `path`, and notes and names are its properties, kept where it is stored. */
export type DeviceThing = { id: string; type: string; parentId: string | null; store: `device:${string}`; name: string; path: string };
export type DeviceNote = { id: string; text: string; createdAt: string };
/** Where a device Thing is kept: `syncing` uploads new changes to the account,
 * `kept` stays on this device and keeps the account copy. `via` names the saved
 * folder it syncs with; `inside` is false when the device could only save the folder itself. */
export type DeviceThingStorage = { status: 'syncing' | 'kept'; via?: string; inside?: boolean; error: string | null; savedAt: string | null; syncedAt: string | null };
export type TimelineSourcePage =
	| { events: TimelineEvent[]; things: DeviceThing[]; notes: Record<string, DeviceNote[]>; names: Record<string, string>; saved: Record<string, DeviceThingStorage>; next: number | null }
	| { unavailable: string };
export type TimelineSource = TimelineSourceManifest & {
	/** Newest first, older than `before` (null for the newest page); `thingId`
	 * narrows to one Thing's history. */
	read: (before: number | null, limit: number, thingId?: string | null) => Promise<TimelineSourcePage>;
	reveal: (thingId: string) => Promise<void>;
	openInApp: (thingId: string) => Promise<void>;
	note: (thingId: string, eventId: string, text: string) => Promise<void>;
	removeNote: (thingId: string, eventId: string, noteId: string) => Promise<void>;
	name: (thingId: string, eventId: string, name: string | null) => Promise<void>;
	/** Save to account (files, apps) or Sync this folder; present when `saves`. */
	save?: (thingId: string, ownerId: string) => Promise<DeviceThingStorage | null>;
	/** Keep on this device: stop uploading; the account copy stays. */
	keep?: (thingId: string) => Promise<void>;
};

export const isDeviceEvent = (event: Pick<TimelineEvent, 'store'>) => !!event.store?.startsWith('device:');
export const isDeviceThingId = (thingId: string) => thingId.startsWith('device:');

export const sizeLabel = (bytes: number) => {
	const units = ['B', 'KB', 'MB', 'GB', 'TB'];
	let value = bytes;
	let unit = 0;
	while (value >= 1000 && unit < units.length - 1) {
		value /= 1000;
		unit += 1;
	}
	return `${unit === 0 ? value : value.toFixed(1)} ${units[unit]}`;
};

const DEVICE_FIELDS: Record<string, string> = { path: 'Path', kind: 'Type', size: 'Size', modifiedAt: 'Modified', indexedAt: 'Indexed' };

/**
 * Compares two versions of one device Thing, read-only, with the same checks as
 * account versions (same Thing, same adapter). Sizes and times read as people
 * write them; a version where the Thing was removed reads as Removed.
 */
export function deviceComparison(first: TimelineEvent, second: TimelineEvent): { error: string; changes: TimelineChange[] } {
	const result = historyComparison(first, second);
	if (result.error) return { error: result.error, changes: [] };
	const show = (key: string, slot: TimelineValue): TimelineValue => {
		if (!slot.exists || slot.value === null) return slot;
		if (key === 'size' && typeof slot.value === 'number') return { exists: true, value: sizeLabel(slot.value) };
		if ((key === 'modifiedAt' || key === 'indexedAt') && typeof slot.value === 'string') return { exists: true, value: new Date(slot.value).toLocaleString() };
		return slot;
	};
	const state = (slot: TimelineValue): TimelineValue => ({ exists: true, value: slot.exists ? 'On this device' : 'Removed' });
	return {
		error: '',
		changes: result.changes.flatMap((change) =>
			!change.path.length
				? [{ path: ['State'], before: state(change.before), after: state(change.after) }]
				: change.path.length === 1 && DEVICE_FIELDS[change.path[0]]
				? [{ path: [DEVICE_FIELDS[change.path[0]]], before: show(change.path[0], change.before), after: show(change.path[0], change.after) }]
				: []
		)
	};
}

/** A History card for a device event. The event is real; it is only never synced. */
export function deviceEventCard(source: Pick<TimelineSourceManifest, 'label'>, event: TimelineEvent, thing: DeviceThing | undefined, notes: DeviceNote[] = [], name?: string): HistoryCard {
	const state = (event.after ?? event.before)?.value as { path?: string; kind?: string; size?: number } | undefined;
	const path = thing?.path || state?.path || '';
	const folder = path.slice(0, path.lastIndexOf('/')) || '/';
	const row: LocalTimelineRow = { scope: event.store ?? '', event, receipt: null, status: 'accepted', accessedAt: 0, bytes: 0 };
	const kind = thing?.type ?? state?.kind ?? 'file';
	const views: HistoryNoteView[] = notes.map((note) => ({
		note: { formatVersion: 1, id: note.id, ownerId: event.ownerId, eventId: event.id, thingId: event.thingId, author: 'owner', text: note.text, createdAt: note.createdAt },
		status: 'accepted',
		failure: null
	}));
	return {
		row,
		title: thing?.name ?? (path.slice(path.lastIndexOf('/') + 1) || path),
		kind,
		kinds: [kind],
		chips: [],
		fields: [{ name: 'Folder', value: folder }, ...(kind === 'file' && typeof state?.size === 'number' ? [{ name: 'Size', value: sizeLabel(state.size) }] : [])],
		changeCount: 0,
		large: false,
		day: historyDay(new Date(event.occurredAt)),
		source: source.label,
		removed: event.operation === 'delete',
		excerpt: '',
		blockCount: null,
		notes: views,
		name,
		system: null,
		external: source.label,
		synced: false
	};
}

/**
 * One card per change. A device change that was also uploaded to the account
 * keeps this device's card, which has the device controls, and takes the
 * account copy's sync state. Where no device source is present (another
 * device, the web) the account copy shows on its own.
 */
export function mergeDeviceCopies(account: HistoryCard[], device: HistoryCard[]) {
	if (!device.length) return account;
	const uploaded = new Map(account.map((card) => [card.row.event.id, card]));
	const shown = device.map((card) => {
		const copy = uploaded.get(card.row.event.id);
		return copy ? { ...card, synced: true, row: { ...card.row, status: copy.row.status } } : card;
	});
	const onDevice = new Set(device.map((card) => card.row.event.id));
	return mergeHistoryCards(
		account.filter((card) => !onDevice.has(card.row.event.id)),
		shown
	);
}

/** Interleaves two lists by time without reordering either one. `newest` picks
 * the direction both lists are already in. */
export function mergeHistoryCards(first: HistoryCard[], second: HistoryCard[], newest = true) {
	if (!second.length) return first;
	if (!first.length) return second;
	const merged: HistoryCard[] = [];
	let i = 0;
	let j = 0;
	while (i < first.length && j < second.length) {
		const a = first[i].row.event.occurredAt;
		const b = second[j].row.event.occurredAt;
		merged.push((newest ? a >= b : a <= b) ? first[i++] : second[j++]);
	}
	return merged.concat(first.slice(i), second.slice(j));
}
