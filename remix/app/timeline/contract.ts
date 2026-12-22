import { TIMELINE_SNAPSHOT_PARTS_ADAPTER, parseTimelineSnapshotReference } from './snapshotParts.ts';
import { copyBoundedJson, type JsonValue } from '../utils/boundedJson.ts';

/** Bounded sync/view aggregates. records.ts normalizes these into identical
 * event and link records on BOTH sides of sync. No Mongo or queue fields here. */
export const TIMELINE_FORMAT_VERSION = 1;
export const TIMELINE_EVENT_KIND = 'timeline-event';
export const TIMELINE_LINK_KIND = 'timeline-link';
export const TIMELINE_RESERVED_PREFIX = 'timeline-';
export const TIMELINE_EVENT_MAX_BYTES = 4 * 1024 * 1024;
export const TIMELINE_PAGE_SIZE = 40;
export const TIMELINE_SOURCES = ['client', 'api', 'action', 'ai', 'system'] as const;
export const TIMELINE_OPERATIONS = ['create', 'update', 'delete', 'restore', 'merge', 'effect'] as const;
export type TimelineSnapshot = { adapter: string; version: number; value: JsonValue };
export type TimelineDependency = { thingId: string; eventId: string };
export type TimelineEvent = {
	formatVersion: 1;
	id: string;
	ownerId: string;
	thingId: string;
	branchId: string;
	parentIds: string[];
	operationId: string;
	actorId: string;
	source: typeof TIMELINE_SOURCES[number];
	clientId: string | null;
	occurredAt: string;
	mode: 'draft' | 'revision' | 'effect';
	operation: typeof TIMELINE_OPERATIONS[number];
	label: string;
	before: TimelineSnapshot | null;
	after: TimelineSnapshot | null;
	dependencies: TimelineDependency[];
	/** Where the Thing is stored; absent means the account. Events about a
	 * device-stored Thing (`device:<deviceId>`) stay on that device:
	 * parseTimelineEvent refuses them, so they are never stored or synced. */
	store?: `device:${string}`;
};

/** Client-authored versions retain draft provenance even after authority admission. */
export const isClientDraftVersion = (event: TimelineEvent) => event.mode === 'draft' && event.source === 'client' && event.actorId === event.ownerId && event.clientId !== null;

/** Authority-issued order; client timestamps are descriptive, never conflict rules.
 * Browser-only workspaces issue receipts in their isolated local data plane.
 * Those receipts never authorize account writes or enter account sync.
 * The server serializes acceptance per account/data-plane, so a pull cursor
 * cannot skip an earlier transaction which happened to commit late. */
export type TimelineReceipt = { formatVersion: 1; eventId: string; ownerId: string; position: number; acceptedAt: string };
export type TimelineEntry = { event: TimelineEvent; receipt: TimelineReceipt };
/** Device/cache identity only. Delegation never enters a portable event or
 * receipt and never grants remote authority. Direct sign-in keeps its old key. */
export type TimelineScope = { ownerId: string; apiOrigin: string; dataPlane: string; delegatedBy?: string };

export const TIMELINE_EVENT_JSON_BUDGET = { maxBytes: TIMELINE_EVENT_MAX_BYTES, maxDepth: 96, maxNodes: 200_000, sortKeys: true };
const object = (value: unknown): value is Record<string, any> => !!value && typeof value === 'object' && !Array.isArray(value);
const keys = (value: Record<string, unknown>, expected: string[]) => {
	if (Object.keys(value).length !== expected.length || expected.some(key => !Object.prototype.hasOwnProperty.call(value, key))) throw new Error('Invalid Timeline fields');
};
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,199}$/.test(value);
const timestamp = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
const snapshot = (value: unknown) => {
	if (value === null) return;
	if (!object(value)) throw new Error('Invalid Timeline snapshot');
	keys(value, ['adapter', 'version', 'value']);
	if (!id(value.adapter) || !Number.isSafeInteger(value.version) || value.version < 1) throw new Error('Invalid Timeline snapshot adapter');
};

/** An own data property, never a getter (copyBoundedJson refuses those). */
const dataProperty = (value: unknown, key: string): unknown => {
	const descriptor = object(value) ? Object.getOwnPropertyDescriptor(value, key) : undefined;
	return descriptor && 'value' in descriptor ? descriptor.value : undefined;
};
/** Links (parents, dependencies) are stored one record each (records.ts), so
 * how many a version has is not part of its own byte budget: a page version
 * keeps a link to every component it uses. Each link is checked on its own. */
const withoutDependencies = (input: unknown): { rest: unknown; links: unknown } => {
	const links = dataProperty(input, 'dependencies');
	if (!object(input) || !Array.isArray(links)) return { rest: input, links };
	const rest = Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(input)).map(([key, descriptor]) => [key, key === 'dependencies' ? [] : 'value' in descriptor ? descriptor.value : undefined]));
	return { rest, links: copyBoundedJson(links, { maxBytes: 2 + links.length * 512, maxDepth: 2, maxNodes: 1 + links.length * 3, sortKeys: true }, 'Timeline dependencies') };
};

/** A strict detached canonical copy; unknown fields and lossy JSON are refused. */
export function parseTimelineEvent(input: unknown): TimelineEvent {
	const { rest, links } = withoutDependencies(input);
	const value: unknown = copyBoundedJson(rest, TIMELINE_EVENT_JSON_BUDGET, 'Timeline event');
	if (!object(value)) throw new Error('Invalid Timeline event');
	if (Array.isArray(links)) value.dependencies = links;
	keys(value, ['formatVersion', 'id', 'ownerId', 'thingId', 'branchId', 'parentIds', 'operationId', 'actorId', 'source', 'clientId', 'occurredAt', 'mode', 'operation', 'label', 'before', 'after', 'dependencies']);
	validateTimelineEventFields(value);
	if (!Array.isArray(value.parentIds) || value.parentIds.length > 2 || value.parentIds.some(parent => !id(parent) || parent === value.id) || new Set(value.parentIds).size !== value.parentIds.length) throw new Error('Invalid Timeline parents');
	if (value.operation === 'merge' && value.parentIds.length !== 2) throw new Error('A Timeline merge needs two parents');
	if (!Array.isArray(value.dependencies)) throw new Error('Invalid Timeline dependencies');
	const dependencies = new Set<string>();
	for (const dependency of value.dependencies) {
		if (!object(dependency)) throw new Error('Invalid Timeline dependency');
		keys(dependency, ['thingId', 'eventId']);
		if (!id(dependency.thingId) || !id(dependency.eventId) || dependencies.has(dependency.thingId)) throw new Error('Invalid Timeline dependency');
		dependencies.add(dependency.thingId);
	}
	return value as TimelineEvent;
}

/** Shared scalar/snapshot validation for the normalized record and aggregate.
 * Callers must first make a bounded inert copy and validate their exact keys. */
export function validateTimelineEventFields(value: Record<string, any>): void {
	if (value.formatVersion !== TIMELINE_FORMAT_VERSION) throw new Error('Unsupported Timeline format');
	for (const key of ['id', 'ownerId', 'thingId', 'branchId', 'operationId', 'actorId']) if (!id(value[key])) throw new Error(`Invalid Timeline ${key}`);
	if (value.clientId !== null && !id(value.clientId)) throw new Error('Invalid Timeline clientId');
	if (!TIMELINE_SOURCES.includes(value.source) || !TIMELINE_OPERATIONS.includes(value.operation) || !['draft', 'revision', 'effect'].includes(value.mode)) throw new Error('Invalid Timeline operation');
	if (!timestamp(value.occurredAt)) throw new Error('Invalid Timeline timestamp');
	if (typeof value.label !== 'string' || !value.label.trim() || value.label.length > 240) throw new Error('Invalid Timeline label');
	snapshot(value.before);
	snapshot(value.after);
	for (const side of ['before', 'after'] as const) if (value[side]?.adapter === TIMELINE_SNAPSHOT_PARTS_ADAPTER) {
		const reference = parseTimelineSnapshotReference(value[side].value);
		if (value[side].version !== 1 || reference.eventId !== value.id || reference.side !== side || value.source === 'client' || value.mode !== 'revision') throw new Error('Invalid retained Timeline snapshot provenance');
	}
	if (value.mode === 'effect' ? value.operation !== 'effect' : value.operation === 'effect') throw new Error('Invalid Timeline effect mode');
	if (value.operation === 'create' && (value.before !== null || value.after === null)) throw new Error('Invalid Timeline creation');
	if (value.operation === 'delete' && (value.before === null || value.after !== null)) throw new Error('Invalid Timeline deletion');
	if (['update', 'restore', 'merge'].includes(value.operation) && (value.before === null || value.after === null)) throw new Error('Invalid Timeline change');
}

export function parseTimelineReceipt(input: unknown): TimelineReceipt {
	const value: unknown = copyBoundedJson(input, { maxBytes: 2048, maxDepth: 2, maxNodes: 10, sortKeys: true }, 'Timeline receipt');
	if (!object(value)) throw new Error('Invalid Timeline receipt');
	keys(value, ['formatVersion', 'eventId', 'ownerId', 'position', 'acceptedAt']);
	if (value.formatVersion !== 1 || !id(value.eventId) || !id(value.ownerId) || !Number.isSafeInteger(value.position) || value.position < 1 || !timestamp(value.acceptedAt)) throw new Error('Invalid Timeline receipt');
	return value as TimelineReceipt;
}

export function parseTimelineEntry(input: unknown): TimelineEntry {
	if (!object(input)) throw new Error('Invalid Timeline entry');
	keys(input, ['event', 'receipt']);
	// Each part is a bounded inert copy of its own (the event's links unbounded).
	const event = parseTimelineEvent(dataProperty(input, 'event'));
	const receipt = parseTimelineReceipt(dataProperty(input, 'receipt'));
	if (receipt.eventId !== event.id || receipt.ownerId !== event.ownerId) throw new Error('Timeline receipt does not match its event');
	return { event, receipt };
}

export const timelineEventText = (event: TimelineEvent): string => JSON.stringify(parseTimelineEvent(event));

export function timelineScopeKey(scope: TimelineScope): string {
	if (!id(scope.ownerId) || !id(scope.dataPlane)) throw new Error('Invalid Timeline scope');
	const url = new URL(scope.apiOrigin);
	if (!['https:', 'http:'].includes(url.protocol) || url.origin !== scope.apiOrigin) throw new Error('Invalid Timeline origin');
	if (scope.delegatedBy !== undefined && (!id(scope.delegatedBy) || scope.delegatedBy === scope.ownerId)) throw new Error('Invalid Timeline principal');
	return JSON.stringify([scope.apiOrigin, scope.dataPlane, scope.ownerId, ...(scope.delegatedBy === undefined ? [] : ['delegated', scope.delegatedBy])]);
}
