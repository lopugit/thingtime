import { THEME_CONTENT_ADAPTER, themeContentValue } from './themeContent.ts';
import { ALGORITHM_CONTENT_ADAPTER, algorithmContentValue } from './algorithmContent.ts';
import { readActionOutcome } from './actionOutcome.ts';
import { timelineFileVersion } from '../fileSync/fileVersions';
import type { TimelineEvent, TimelineSnapshot } from './contract.ts';
import type { LocalTimelineRow } from './localStore.ts';
import type { HistoryNoteView } from './notes.ts';
import { timelineDisplayChanges, timelineChangeLabel, timelineValueLabel } from './changes.ts';
import { TIMELINE_SNAPSHOT_PARTS_ADAPTER } from './snapshotParts.ts';
import { TIMELINE_UNDO_LABEL } from './publishedVersion.ts';
import { mergeHistoryCards } from './sources.ts';
import { TIMELINE_VERSION_NAME_KIND, TIMELINE_VERSION_NAME_LABELS, type TimelineVersionName } from './versionNames.ts';

export const HISTORY_LOOKS = ['list', 'cards', 'line', 'frames'] as const;
export type HistoryLook = (typeof HISTORY_LOOKS)[number];
export type HistoryFilters = {
	look: HistoryLook;
	thingId: string;
	related: boolean;
	kind: string;
	source: string;
	operation: string;
	sync: string;
	query: string;
	day: string;
	compact: boolean;
	realTime: boolean;
	messages: boolean;
	/** Timeline sources switched off, by source id (`hide=a,b`). Each source,
	 * such as files on this Mac, has its own switch and starts on. */
	hidden: string[];
};
const choice = (value: string | null, values: readonly string[]) => (value && values.includes(value) ? value : '');
/** Per-viewer defaults (Settings → History → "Show messages in the timeline"). The URL carries
 * `messages=on|off` only when the state differs from the viewer's default, so a default of
 * off still lets the in-panel toggle stick instead of snapping back on the next read. */
export type HistoryFilterDefaults = { messages?: boolean };
export function readHistoryFilters(params: URLSearchParams, initialThing = '', defaults?: HistoryFilterDefaults): HistoryFilters {
	const target = params.get('thing') ?? initialThing;
	const day = params.get('day') ?? '';
	const validDay =
		/^\d{4}-\d\d-\d\d$/.test(day) &&
		Number.isFinite(Date.parse(`${day}T12:00:00Z`)) &&
		new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
	return {
		look: (choice(params.get('look'), HISTORY_LOOKS) || 'list') as HistoryLook,
		thingId: /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,199}$/.test(target) ? target : '',
		related: params.get('scope') === 'related' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,199}$/.test(target),
		kind: choice(params.get('kind'), ['webpage', 'component', 'data', 'post', 'file', 'folder', 'action', 'schema', 'theme', 'feed-algorithm']),
		source: choice(params.get('source'), ['client', 'api', 'action', 'ai', 'system']),
		operation: choice(params.get('operation'), ['create', 'update', 'delete', 'restore', 'merge', 'effect']),
		sync: choice(params.get('sync'), ['pending', 'accepted']),
		query: (params.get('q') ?? '').slice(0, 160),
		day: validDay ? day : '',
		compact: params.get('density') === 'compact',
		realTime: params.get('spacing') === 'time',
		messages: params.has('messages') ? params.get('messages') !== 'off' : defaults?.messages ?? true
	};
}
export function writeHistoryFilters(params: URLSearchParams, state: HistoryFilters, defaults?: HistoryFilterDefaults) {
	const result = new URLSearchParams(params);
	for (const [key, value] of Object.entries({
		look: state.look === 'list' ? '' : state.look,
		thing: state.thingId,
		scope: state.related && state.thingId ? 'related' : '',
		kind: state.kind,
		source: state.source,
		operation: state.operation,
		sync: state.sync,
		q: state.query,
		day: state.day,
		density: state.compact ? 'compact' : '',
		spacing: state.realTime ? 'time' : '',
		messages: state.messages === (defaults?.messages ?? true) ? '' : state.messages ? 'on' : 'off'
	})) {
		if (value) result.set(key, value);
		else result.delete(key);
	}
	return result;
}
const object = (value: unknown): Record<string, any> | null =>
	value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : null;
const text = (value: unknown, max = 160) => (typeof value === 'string' ? value.slice(0, max) : '');
/** Presentation only: historical labels never consult today's Thing. */
export function historyContent(snapshot: TimelineSnapshot | null): {crystal: Record<string, any> | null; kinds: string[]} | null {
	const value = object(snapshot?.value);
	if (!value || snapshot?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER) return null;
	if (snapshot?.adapter === THEME_CONTENT_ADAPTER) {
  try { return {crystal:themeContentValue(snapshot).crystal,kinds:['theme']}; } catch { return null; }
 }
	if (snapshot?.adapter === ALGORITHM_CONTENT_ADAPTER) {
		try { return { crystal: algorithmContentValue(snapshot).crystal, kinds: ['feed-algorithm'] }; } catch { return null; }
	}
	if (snapshot?.adapter === 'thing-content' || snapshot?.adapter === 'webpage-draft')
		return {
			crystal: object(value.crystal),
			kinds: Array.isArray(value.thingtime)
				? (value.thingtime.filter((kind: unknown) => typeof kind === 'string') as string[])
				: snapshot.adapter === 'webpage-draft'
				? ['webpage']
				: []
		};
	if (snapshot?.adapter === 'definition-source' && typeof value.source === 'string' && value.source.length <= 256_000) {
		try {
			return { crystal: object(JSON.parse(value.source)), kinds: [] };
		} catch {
			return null;
		}
	}
	return null;
}
export const historySource = (event: TimelineEvent) =>
	({ client: 'You · editor', api: 'API', action: 'Action', ai: 'Lopu', system: 'Thingtime' }[event.source]);
export const historyDate = (event: TimelineEvent) => new Date(event.occurredAt);
/** Day grouping follows the viewer's local calendar, including DST. */
export function historyDay(value: Date) {
	return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
}
export function historyDayLabel(key: string) {
	return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(`${key}T12:00:00`));
}
/** A system line is derived from the recorded operation alone, never stored
 * and never a version number: the record does not say which version it was. */
export function historySystemLine(event: TimelineEvent): string | null {
	if (readActionOutcome(event)) return null;
	// Undo is recorded as a restore whose label is the only signal every client shares.
	if (event.operation === 'restore' && event.label === TIMELINE_UNDO_LABEL) return 'Undid just this change · later edits to other properties were kept';
	if (event.operation === 'restore') return 'Restored from an earlier version · nothing was lost';
	if (event.operation === 'merge') return 'Combined two versions · both remain in History';
	if (event.operation === 'create' && event.label === 'Recovered deleted Thing') return 'Recovered deleted Thing · its earlier moments are still here';
	if (event.mode === 'effect' && event.after?.adapter === 'timeline-branch') return event.label === 'Created branch' ? 'Started a private variation' : 'Updated a private variation';
	if (versionNameRecord(event)) {
		if (event.label === TIMELINE_VERSION_NAME_LABELS.named) return 'Named this version';
		if (event.label === TIMELINE_VERSION_NAME_LABELS.cleared) return 'Removed this version name';
		if (event.label === TIMELINE_VERSION_NAME_LABELS.renamed) return 'Renamed this version';
		return event.after === null ? 'Removed this version name' : event.before === null ? 'Named this version' : 'Renamed this version';
	}
	return null;
}
/** The name record carried by a `timeline-version-name` effect event: the new
 * record, or the removed one when the name was cleared. */
const versionNameRecord = (event: TimelineEvent): Record<string, any> | null =>
	event.mode === 'effect' && (event.after ?? event.before)?.adapter === TIMELINE_VERSION_NAME_KIND ? object((event.after ?? event.before)!.value) : null;
/** `name` is the 📌 version name of this row (from the connection's name cache);
 * a name-change effect event is titled by the name it recorded. */
/** A change a device recorded (such as Commander's file history), uploaded to the account. */
const deviceFileValue = (snapshot: TimelineEvent['before']) =>
	snapshot?.adapter === 'device-file' && snapshot.value && typeof snapshot.value === 'object' ? (snapshot.value as { path?: unknown; kind?: unknown }) : null;
export function historyCard(row: LocalTimelineRow, notes: HistoryNoteView[] = [], name?: TimelineVersionName) {
	const { event } = row;
	const outcome = readActionOutcome(event);
	const file = timelineFileVersion(event, event.after ? 'after' : 'before');
	const device = deviceFileValue(event.after) ?? deviceFileValue(event.before);
	const devicePath = typeof device?.path === 'string' ? device.path : '';
	const content = file
		? { crystal: { name: file.name, size: file.content.size, trashed: file.trashed }, kinds: ['file'] }
		: device
		? {
				crystal: { name: devicePath.slice(devicePath.lastIndexOf('/') + 1) || devicePath },
				kinds: [device.kind === 'directory' ? 'folder' : typeof device.kind === 'string' ? device.kind : 'file']
		  }
		: historyContent(event.after ?? event.before);
	const crystal = content?.crystal;
	const title =
		(outcome?.actionName ?? '') || text(versionNameRecord(event)?.name) || text(crystal?.title || crystal?.name) || (event.after?.adapter === 'folder-placement' ? 'Moved Thing' : 'Thing');
	const kind = outcome ? 'action' : content?.kinds[0] ?? '';
	const large = [event.before, event.after].some((snapshot) => snapshot?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER);
	const changes = large || event.mode === 'effect' ? [] : timelineDisplayChanges(event.before, event.after);
	const chips = changes.slice(0, 3).map((change) => ({
		label: timelineChangeLabel(change.path),
		before: timelineValueLabel(change.before, change.path).slice(0, 80),
		after: timelineValueLabel(change.after, change.path).slice(0, 80)
	}));
	const fields = outcome
		? [
				{ name: 'Run', value: outcome.status === 'started' ? 'Accepted' : outcome.status === 'ok' ? 'Finished' : 'Stopped with an error' },
				...(outcome.durationMs === null
					? []
					: [
							{ name: 'Duration', value: `${outcome.durationMs} ms` },
							{ name: 'Operations', value: String(outcome.opsUsed) }
					  ])
		  ]
		: device
		? [{ name: 'Folder', value: devicePath.slice(0, devicePath.lastIndexOf('/')) || '/' }]
		: crystal
		? Object.entries(crystal)
				.filter(([key, value]) => !['title', 'name'].includes(key) && ['string', 'number', 'boolean'].includes(typeof value))
				.slice(0, 3)
				.map(([key, value]) => ({ name: timelineChangeLabel([key]), value: String(value).slice(0, 140) }))
		: [];
	return {
		row,
		title,
		kind,
		kinds: outcome ? ['action'] : content?.kinds ?? [],
		chips,
		fields,
		changeCount: changes.length,
		large,
		day: historyDay(historyDate(event)),
		source: device ? 'From a device' : historySource(event),
		removed: event.operation === 'delete',
		excerpt: text(crystal?.description || crystal?.text || crystal?.body),
		blockCount: kind === 'webpage' && Array.isArray(crystal?.blocks) ? crystal.blocks.length : null,
		notes,
		name: name?.name,
		system: historySystemLine(event),
		/** The label of the read-only source this card came from (see `sources.ts`). */
		external: undefined as string | undefined,
		/** A device card whose change is also in the account (see `mergeDeviceCopies`). */
		synced: false
	};
}
export type HistoryCard = ReturnType<typeof historyCard>;
export function filterHistoryCards(cards: HistoryCard[], filters: HistoryFilters) {
	const query = filters.query.trim().toLocaleLowerCase();
	return cards.filter(
		(card) =>
			(!filters.kind || card.kinds.includes(filters.kind)) &&
			(!filters.source || (filters.source === 'device' ? !!card.external : !card.external && card.row.event.source === filters.source)) &&
			(!filters.operation || card.row.event.operation === filters.operation) &&
			(!filters.sync || ((!card.external || card.synced) && card.row.status === filters.sync)) &&
			(!filters.day || card.day === filters.day) &&
			(!query ||
				[
					card.title,
					card.name ?? '',
					card.row.event.label,
					card.row.event.thingId,
					card.source,
					...card.chips.flatMap((chip) => [chip.label, chip.before, chip.after]),
					...card.notes.map((view) => view.note.text)
				]
					.join(' ')
					.toLocaleLowerCase()
					.includes(query))
	);
}
/** Stable oldest-first ordering uses server acceptance for committed versions;
 * client clocks never imply ancestry. Read-only source cards have no receipt and
 * are placed by time. Coordinates are bounded and non-overlapping. */
export function historyPositions(cards: HistoryCard[], width: number, realTime: boolean) {
	const external = cards.filter((card) => card.external).sort((a, b) => a.row.event.occurredAt.localeCompare(b.row.event.occurredAt));
	const account = external.length ? cards.filter((card) => !card.external) : cards;
	const accountOrdered = [...account].sort(
		(a, b) =>
			(a.row.receipt?.position ?? Number.MAX_SAFE_INTEGER) - (b.row.receipt?.position ?? Number.MAX_SAFE_INTEGER) ||
			a.row.event.occurredAt.localeCompare(b.row.event.occurredAt) ||
			a.row.event.id.localeCompare(b.row.event.id)
	);
	const ordered = mergeHistoryCards(accountOrdered, external, false);
	let previous = 0;
	return ordered.map((card, index) => {
		const gap = index ? Math.max(0, historyDate(card.row.event).getTime() - historyDate(ordered[index - 1].row.event).getTime()) : 0;
		const x = index ? previous + width + 28 + (realTime ? Math.min(360, (gap / 3_600_000) * 12) : 0) : 16;
		previous = x;
		return { card, x, index };
	});
}
/** Comparing captured values is read-only and requires the same adapter/Thing.
 * Placement and split-snapshot records need reconstruction, not a guessed diff. */
export function historyComparison(first: TimelineEvent, second: TimelineEvent) {
	if (first.ownerId !== second.ownerId || first.thingId !== second.thingId) return { error: 'Choose two versions of the same Thing.', changes: [] };
	if (
		first.mode === 'effect' ||
		second.mode === 'effect' ||
		first.after?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER ||
		second.after?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER ||
		first.after?.adapter === 'folder-placement' ||
		second.after?.adapter === 'folder-placement' ||
		(first.after && second.after && first.after.adapter !== second.after.adapter)
	)
		return { error: 'These versions need their full content reconstructed before they can be compared here.', changes: [] };
	const dependencies = (event: TimelineEvent) => JSON.stringify([...event.dependencies].sort((a, b) => a.thingId.localeCompare(b.thingId)));
	return { error: '', changes: timelineDisplayChanges(first.after, second.after), dependenciesChanged: dependencies(first) !== dependencies(second) };
}
