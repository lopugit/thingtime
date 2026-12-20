import { historyDay, type HistoryCard } from './browserModel.ts';
import type { TimelineEvent } from './contract.ts';
import type { LocalTimelineRow } from './localStore.ts';

/**
 * A read-only history kept outside the account Timeline, such as an app on this
 * computer. Its entries join the History looks (List, Cards, Line, Frames) and
 * filters, but are never written to the Timeline, synced, or opened as a
 * version of a Thing.
 */
export type TimelineSourceEntry = {
	/** Unique within the source. */
	id: string;
	occurredAt: string;
	operation: 'create' | 'update' | 'delete';
	label: string;
	title: string;
	kind: string;
	fields: { name: string; value: string }[];
};
/** `next` is the cursor for older entries; `unavailable` explains an empty source. */
export type TimelineSourcePage = { entries: TimelineSourceEntry[]; next: number | null } | { unavailable: string };
export type TimelineSource = {
	id: string;
	label: string;
	/** Newest first, entries older than `before` (null for the newest page). */
	read: (before: number | null, limit: number) => Promise<TimelineSourcePage>;
};

const PREFIX = 'source:';
export const isTimelineSourceEvent = (event: Pick<TimelineEvent, 'id'>) => event.id.startsWith(PREFIX);

/** A History card for a source entry. Its event exists only in memory. */
export function timelineSourceCard(source: Pick<TimelineSource, 'id' | 'label'>, entry: TimelineSourceEntry): HistoryCard {
	const event: TimelineEvent = {
		formatVersion: 1,
		id: `${PREFIX}${source.id}:${entry.id}`,
		ownerId: '',
		thingId: '',
		branchId: 'main',
		parentIds: [],
		operationId: '',
		actorId: '',
		source: 'system',
		clientId: null,
		occurredAt: entry.occurredAt,
		mode: 'effect',
		operation: entry.operation,
		label: entry.label,
		before: null,
		after: null,
		dependencies: []
	};
	const row: LocalTimelineRow = { scope: source.id, event, receipt: null, status: 'pending', accessedAt: 0, bytes: 0 };
	return {
		row,
		title: entry.title,
		kind: entry.kind,
		kinds: [entry.kind],
		chips: [],
		fields: entry.fields,
		changeCount: 0,
		large: false,
		day: historyDay(new Date(entry.occurredAt)),
		source: source.label,
		removed: entry.operation === 'delete',
		excerpt: '',
		blockCount: null,
		notes: [],
		name: undefined,
		system: null,
		external: source.label
	};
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
