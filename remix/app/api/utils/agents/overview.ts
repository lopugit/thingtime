import { searchThings, type SearchQuery, type SearchResult, type SearchTiming } from '../things/search';
import type { Viewer, AppLens } from '../things/things';
import { buildOverview, decodeOverviewCursor, overviewCursor, OverviewError, OVERVIEW_ROLES, OVERVIEW_SECTIONS, type OverviewInput, type OverviewRole, type OverviewThing } from './overviewCore';

/** Records per source round trip. The public search cap is 50; this
 * server-side scan asks for more so a long source costs few round trips. */
export const OVERVIEW_SCAN_PAGE = 500;

/** Where one read spent its time: durations and counts only, never record content. */
export type OverviewTiming = { sources: Partial<Record<OverviewRole, { ms: number; pages: number; records: number; queryMs: number; projectMs: number; verdictsMs: number; thingsMs: number; postsMs: number }>>; buildMs: number; totalMs: number };

export type OverviewSearch = (viewer: Viewer, query: SearchQuery, app: AppLens, options?: { maxLimit?: number; skipTotal?: boolean; onTiming?: (timing: SearchTiming) => void }) => Promise<{ ok: false; status: number; error: string } | SearchResult>;

/** Search remains the sole read boundary: ACL, scoped PAT and app namespace
 * checks are exactly those of the canonical Things API. The deadline bounds
 * work for one response, not the number of records a project may contain. */
export async function readAgentOverview(viewer: Viewer, input: OverviewInput, app: AppLens = null, options: {
	search?: OverviewSearch; signal?: AbortSignal; budgetMs?: number; now?: () => number; onTiming?: (timing: OverviewTiming) => void;
} = {}) {
	const search = options.search || searchThings, now = options.now || Date.now;
	const startedAt = now(), deadline = startedAt + (options.budgetMs ?? 8_000);
	const sources: OverviewTiming['sources'] = {};
	const decoded = input.cursor ? decodeOverviewCursor(input) : null;
	const scanStart = decoded?.scanStart;
	const coreInput = { ...input, scanStart, cursor: decoded?.after ? input.cursor : '' };
	const records = Object.fromEntries(OVERVIEW_ROLES.map(role => [role, []])) as Record<OverviewRole, OverviewThing[]>;
	const cursors = new Map<OverviewRole, string | null>();
	const seen = new Map<OverviewRole, Set<string>>();
	for (const role of OVERVIEW_ROLES) if (input.schemas[role] && (!scanStart || Object.prototype.hasOwnProperty.call(scanStart, role))) { cursors.set(role, scanStart?.[role] ?? null); seen.set(role, new Set()); }
	let complete = true, failed = false;
	// Each source is its own page chain, so the sources are read side by side:
	// one response waits for the longest source, not for the sum of them.
	const scan = async (role: OverviewRole) => {
		try {
			while (!failed && cursors.has(role)) {
				options.signal?.throwIfAborted();
				if (now() >= deadline) { complete = false; return; }
				const schema = input.schemas[role]!, pageStartedAt = now(), spent = sources[role] ||= { ms: 0, pages: 0, records: 0, queryMs: 0, projectMs: 0, verdictsMs: 0, thingsMs: 0, postsMs: 0 };
				const query: SearchQuery = { thingtime: 'data', sort: 'oldest', limit: OVERVIEW_SCAN_PAGE, cursor: cursors.get(role),
					conditions: [{ mode: 'any', conditions: [{ field: 'crystal.schema', op: 'eq', value: schema }, { field: 'crystal.schemaId', op: 'eq', value: schema }] }] };
				// An in-flight canonical query cannot be forcibly canceled, but its
				// completion is fenced and no additional work starts after the deadline.
				const result = await new Promise<Awaited<ReturnType<OverviewSearch>> | null>((resolve, reject) => {
					const abort = () => { clearTimeout(timer); reject(options.signal?.reason); };
					const timer = setTimeout(() => { options.signal?.removeEventListener('abort', abort); resolve(null); }, Math.max(1, deadline - now()));
					options.signal?.addEventListener('abort', abort, { once: true });
					// The scan never shows a match total, so it does not pay for the count.
					void search(viewer, query, app, { maxLimit: OVERVIEW_SCAN_PAGE, skipTotal: true, onTiming: timing => { spent.queryMs += timing.pageMs; spent.projectMs += timing.projectMs; spent.verdictsMs += timing.verdictsMs; spent.thingsMs += timing.thingsMs; spent.postsMs += timing.postsMs; } }).then(value => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); resolve(value); }, error => { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); reject(error); });
				});
				options.signal?.throwIfAborted();
				if (failed) return;
				if (!result) { complete = false; return; }
				if (result.ok === false) throw new OverviewError(result.status, 'The authorized overview records could not be read');
				spent.ms += now() - pageStartedAt; spent.pages += 1; spent.records += result.things.length;
				records[role].push(...result.things.map(row => ({ id: row.id, crystal: row.crystal, createdAt: row.createdAt, updatedAt: row.updatedAt })));
				if (!result.nextCursor) cursors.delete(role);
				else {
					if (seen.get(role)!.has(result.nextCursor)) throw new OverviewError(409, 'Overview source pagination did not advance');
					seen.get(role)!.add(result.nextCursor); cursors.set(role, result.nextCursor);
				}
			}
		} catch (error) { failed = true; throw error; }
	};
	await Promise.all([...cursors.keys()].map(scan));
	// Canonical search pages are immutable snapshots individually, not a
	// database-wide transaction. Disclose this scope rather than claim atomic totals.
	// Deduplicate live pagination overlaps without retaining any foreign envelope.
	for (const role of OVERVIEW_ROLES) records[role] = [...new Map(records[role].map(row => [row.id, row])).values()];
	const buildStartedAt = now();
	const result = buildOverview(coreInput, records, complete && !scanStart, new Date(now()).toISOString());
	options.onTiming?.({ sources, buildMs: now() - buildStartedAt, totalMs: now() - startedAt });
	if (!result.nextCursor && !complete) result.nextCursor = overviewCursor(input, undefined, Object.fromEntries(cursors));
	// `fields` trims what travels, after every count is final: a board that draws
	// only rows does not download every report body. Never a limit on records.
	const sent: Partial<typeof result> & Omit<typeof result, (typeof OVERVIEW_SECTIONS)[number]> = { ...result };
	if (input.fields) for (const section of OVERVIEW_SECTIONS) if (!input.fields.includes(section)) delete sent[section];
	return { ...sent, consistency: 'authorized-page-scan' as const,
		coverage: { ...result.coverage, scanContinued: !!scanStart, sourceScanComplete: complete, unresolvedParents: !complete || !!scanStart } };
}
