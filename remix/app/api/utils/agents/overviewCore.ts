import { createHash } from 'node:crypto';
import { INVALID_PAGINATION_CURSOR, MAX_PAGINATION_CURSOR_CHARS } from '~/schemas/paginationCursor';

/** Public, inert projections for saved Builder pages. Never forward raw crystals. */
export const OVERVIEW_ROLES = ['task', 'project', 'agent', 'question', 'progress', 'todo'] as const;
export type OverviewRole = (typeof OVERVIEW_ROLES)[number];
export type OverviewThing = { id: string; crystal: Record<string, unknown>; createdAt?: string; updatedAt?: string };
const taskLevels = ['top-level', 'subtasks'] as const;
/** One response page. A transport batch, never a cap on records: nextCursor continues. */
export const OVERVIEW_DEFAULT_PAGE_SIZE = 50, OVERVIEW_MAX_PAGE_SIZE = 500;
/** Record lists a caller may leave out with `fields`. Filters, stats, paging
 * and coverage always travel: they are small and every page needs them. */
export const OVERVIEW_SECTIONS = ['rows', 'projects', 'agents', 'selected', 'selectedChildren', 'todos', 'columns', 'reports', 'questions'] as const;
export type OverviewSection = (typeof OVERVIEW_SECTIONS)[number];
type TaskLevel = (typeof taskLevels)[number];
type StatusGroup = 'complete' | 'blocked' | 'waiting' | 'todo' | 'active' | 'other';
type InlineQuestion = { id: string; title: string; body: string; answer: string; status: string; answered: boolean; taskId: string; createdAt: string | null; updatedAt: string | null };
export type OverviewInput = { view: string; q: string; status: string; projectId: string; taskId: string; cursor: string; schemas: Partial<Record<OverviewRole, string>>; scanStart?: Partial<Record<OverviewRole, string | null>>;
	statuses?: string[]; projectIds?: string[]; taskLevels?: TaskLevel[];
	archive?: 'active' | 'archived' | 'all';
	pageSize?: number;
	/** Sections to send. Omitted sends every section. Never changes counts or paging. */
	fields?: OverviewSection[];
	activeStatuses?: string[]; blockedStatuses?: string[]; completeStatuses?: string[] };
export type OverviewRow = ReturnType<typeof overviewRow>;
const text = (value: unknown): string => typeof value === 'string' ? value : '';
const measurement = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const date = (value: unknown): string | null => { const raw = value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : text(value); return raw && Number.isFinite(Date.parse(raw)) ? raw : null; };

const chatHref = (value: unknown): string => {
  const raw = text(value);
  // URL parsers strip tabs/newlines before resolving an authority. Reject
  // controls before checking the authored prefix so /<tab>/ cannot become //.
  if (!raw || raw.length > 2048 || /[\\\u0000-\u001f\u007f]/.test(raw)) return '';
  try {
    const url = new URL(raw, 'https://thingtime.invalid');
    return url.protocol === 'https:' && !url.username && !url.password && (raw.startsWith('https://') || (raw.startsWith('/') && !raw.startsWith('//'))) ? raw : '';
  } catch { return ''; }
};

export class OverviewError extends Error {
	constructor(public status: number, message: string) { super(message); }
}

const defaultStatuses = {
	active: ['active', 'in-progress', 'running'],
	blocked: ['blocked', 'needs-attention', 'waiting-approval', 'waiting-question'],
	complete: ['complete', 'completed', 'done']
};
const statusGroups = (input: OverviewInput) => ({ active: input.activeStatuses ?? defaultStatuses.active, blocked: input.blockedStatuses ?? defaultStatuses.blocked, complete: input.completeStatuses ?? defaultStatuses.complete });
const normalizedValues = (values: string[]) => [...new Set(values)].sort();
const hasControlCharacters = (value: string) => Array.from(value).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
export const overviewContext = (input: OverviewInput) => {
	const legacy = [input.schemas, input.view, input.q, input.status, input.projectId, input.taskId, statusGroups(input), input.archive ?? 'active'];
	if (input.statuses === undefined && input.projectIds === undefined && !input.taskLevels?.length) return JSON.stringify(legacy);
	// Keep cursors compact even when many projects or statuses are selected.
	const context = [...legacy,
		input.statuses === undefined ? null : normalizedValues(input.statuses),
		input.projectIds === undefined ? null : normalizedValues(input.projectIds),
		normalizedValues(input.taskLevels ?? [])];
	return createHash('sha256').update(JSON.stringify(context)).digest('base64url');
};
export const overviewCursor = (input: OverviewInput, after?: string, scanStart = input.scanStart) => Buffer.from(JSON.stringify({ context: overviewContext(input), ...(after ? { after } : {}), ...(scanStart ? { scanStart } : {}) })).toString('base64url');
export function decodeOverviewCursor(input: OverviewInput): { after?: string; scanStart?: OverviewInput['scanStart'] } {
	try {
		const decoded = JSON.parse(Buffer.from(input.cursor, 'base64url').toString('utf8'));
		if (decoded.context !== overviewContext(input) || (decoded.after !== undefined && typeof decoded.after !== 'string')) throw new Error();
		if (decoded.scanStart !== undefined && (!decoded.scanStart || typeof decoded.scanStart !== 'object' || Array.isArray(decoded.scanStart) || Object.entries(decoded.scanStart).some(([role,cursor]) => !OVERVIEW_ROLES.includes(role as OverviewRole) || (cursor !== null && typeof cursor !== 'string')))) throw new Error();
		if (!decoded.after && !decoded.scanStart) throw new Error();
		return decoded;
	} catch { throw new OverviewError(409, 'Overview pagination changed. Return to the first page.'); }
}

export function parseOverviewInput(params: URLSearchParams): OverviewInput {
	const cursor = params.get('cursor') || '';
	if (cursor.length > MAX_PAGINATION_CURSOR_CHARS || cursor === INVALID_PAGINATION_CURSOR) throw new OverviewError(400, 'Overview pagination token exceeds the transport budget');
	const schemas: OverviewInput['schemas'] = {};
	for (const role of OVERVIEW_ROLES) {
		const value = params.get(`${role}Schema`);
		if (value) {
			if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:-]*$/.test(value) || value.length > 512) throw new OverviewError(400, 'Invalid overview schema reference');
			schemas[role] = value;
		}
	}
	if (!schemas.task) throw new OverviewError(400, 'Choose a task schema for this overview');
	const statuses = (key: string, fallback: string[]) => {
		if (params.getAll(key).length > 1) throw new OverviewError(400, `Send ${key} once as comma-separated status values`);
		const raw = params.get(key);
		if (raw === null) return [...fallback];
		if (hasControlCharacters(raw)) throw new OverviewError(400, `Invalid ${key} status values`);
		if (!raw.trim()) return [];
		const values = raw.split(',').map(value => value.trim());
		if (values.some(value => !value)) throw new OverviewError(400, `Invalid ${key} status values`);
		return normalizedValues(values);
	};
	const filterValues = (key: string) => {
		if (!params.has(key)) return undefined;
		const invalid = () => new OverviewError(400, `Invalid ${key} filter values`);
		const values = params.getAll(key).flatMap(entry => {
			if (!entry.trimStart().startsWith('[')) {
				if (hasControlCharacters(entry)) throw invalid();
				return entry.split(',').map(value => value.trim()).filter(Boolean);
			}
			let decoded: unknown;
			try { decoded = JSON.parse(entry); } catch { throw invalid(); }
			if (!Array.isArray(decoded) || decoded.some(value => typeof value !== 'string' || hasControlCharacters(value))) throw invalid();
			return decoded as string[];
		});
		return normalizedValues(values);
	};
	const requestedLevels = filterValues('taskLevels');
	if (requestedLevels?.some(level => level !== 'all' && !taskLevels.some(value => value === level))) throw new OverviewError(400, 'Invalid taskLevels filter values');
	const levels = requestedLevels && taskLevels.filter(level => !requestedLevels.length || requestedLevels.includes('all') || requestedLevels.includes(level));
	const archive = params.getAll('archive');
	if (archive.length > 1 || (archive.length && !['active', 'archived', 'all'].includes(archive[0]))) throw new OverviewError(400, 'Invalid archive filter');
	// A saved Action forwards an unset input as an empty value: that means the default.
	const rawPageSize = params.getAll('pageSize').filter(Boolean);
	const pageSize = rawPageSize.length ? Number(rawPageSize[0]) : OVERVIEW_DEFAULT_PAGE_SIZE;
	if (rawPageSize.length > 1 || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > OVERVIEW_MAX_PAGE_SIZE) throw new OverviewError(400, `pageSize must be a whole number from 1 to ${OVERVIEW_MAX_PAGE_SIZE}`);
	// An unset saved-Action input arrives empty: that means every section.
	const fields = filterValues('fields');
	if (fields?.some(field => !OVERVIEW_SECTIONS.some(section => section === field))) throw new OverviewError(400, `fields accepts: ${OVERVIEW_SECTIONS.join(', ')}`);
	return { schemas, pageSize, ...(fields?.length ? { fields: fields as OverviewSection[] } : {}), view: params.get('view') || 'hierarchy', q: params.get('q') || '', status: params.get('status') || '', projectId: params.get('projectId') || '', taskId: params.get('taskId') || '', cursor,
		statuses: filterValues('statuses'), projectIds: filterValues('projectIds'), taskLevels: levels, archive: (archive[0] || 'active') as OverviewInput['archive'],
		activeStatuses: statuses('activeStatuses', defaultStatuses.active), blockedStatuses: statuses('blockedStatuses', defaultStatuses.blocked), completeStatuses: statuses('completeStatuses', defaultStatuses.complete) };
}

/** Whether a question still waits for its answer. */
export const isOpenQuestion = (row: { status: string; answer: string }): boolean =>
	!['answered', 'complete', 'resolved'].includes(row.status.toLowerCase()) && !row.answer.trim();

export function overviewRow(thing: OverviewThing, role: OverviewRole) {
	const c = thing.crystal;
	const usage = measurement(c.tokenUsage ?? c.totalTokens);
	const progress = measurement(c.progress);
	const startedAt = date(c.startedAt), endedAt = date(c.endedAt ?? c.completedAt);
	const priority = measurement(c.priority) || null;
	return { id: thing.id, title: text(c.title) || text(c.name), description: text(c.description) || text(c.body), body: text(c.body), answer: text(c.answer),
		chatUrl: chatHref(c.chatUrl), externalId: text(c.externalId), model: text(c.model), reasoningEffort: text(c.reasoningEffort),
		recordType: text(c.recordType) || (role === 'agent' ? 'agent' : `agent-${role}`), status: text(c.status), statusGroup: 'other' as StatusGroup, done: typeof c.done === 'boolean' ? c.done : null,
		archived: c.archived === true, effectiveArchived: false, archivedAncestorId: null as string | null,
		lastActivityAt: null as string | null, relatedRecordsComplete: false, questions: [] as InlineQuestion[], openQuestions: [] as InlineQuestion[], openQuestionCount: 0,
		projectId: text(c.projectId), parentId: text(c.parentId), agentId: text(c.agentId), taskId: text(c.taskId) || text(c.parentId),
		hierarchyParentId: text(c.parentId) || (role === 'agent' ? text(c.taskId) || text(c.projectId) : role === 'task' ? text(c.projectId) : ''),
		// priorityRank sorts ascending with unprioritised rows last; templates cannot order nulls.
		priority, priorityRank: priority ?? 9, dueAt: date(c.dueAt), projectTitle: '',
		progress, tokenUsage: usage, startedAt, endedAt, createdAt: date(c.createdAt ?? thing.createdAt), updatedAt: date(thing.updatedAt),
		hasTokenUsage: usage !== null, hasProgress: progress !== null, hasStartedAt: startedAt !== null, hasEndedAt: endedAt !== null,
		depth: 0, orphan: false, unresolvedParent: false, cycle: false, questionCount: 0, reportCount: 0,
		// Task rollups, filled in buildOverview: direct sub tasks and the assigned agent.
		subtaskCount: 0, subtaskCompleteCount: 0, subtaskPercent: null as number | null, hasSubtasks: false,
		assignee: '', assigneeId: '', assigneeModel: '', hasAssignee: false };
}

/** Iterative traversal preserves every row, including detached children and cycles. */
export function hierarchyRows(rows: OverviewRow[]): OverviewRow[] {
	const byId = new Map(rows.map(row => [row.id, row]));
	const children = new Map<string, OverviewRow[]>();
	for (const row of rows) { const key = byId.has(row.hierarchyParentId) ? row.hierarchyParentId : ''; const siblings = children.get(key) || []; siblings.push(row); children.set(key, siblings); }
	const visited = new Set<string>(), output: OverviewRow[] = [];
	const walk = (start: OverviewRow, cycle: boolean) => {
		const stack = [{ row: start, depth: 0, projectId: start.projectId }];
		while (stack.length) {
			const { row, depth, projectId } = stack.pop()!;
			if (visited.has(row.id)) continue;
			visited.add(row.id);
			output.push({ ...row, projectId: row.projectId || projectId, depth, orphan: !!row.hierarchyParentId && !byId.has(row.hierarchyParentId), cycle });
			const inherited = row.recordType === 'agent-project' ? row.id : row.projectId || projectId;
			for (const child of [...(children.get(row.id) || [])].reverse()) if (!visited.has(child.id)) stack.push({ row: child, depth: depth + 1, projectId: inherited });
		}
	};
	for (const row of children.get('') || []) walk(row, false);
	for (const row of rows) if (!visited.has(row.id)) walk(row, true);
	return output;
}

export function buildOverview(input: OverviewInput, records: Record<OverviewRole, OverviewThing[]>, complete: boolean, measuredAt: string) {
	const normalized = Object.fromEntries(OVERVIEW_ROLES.map(role => [role, records[role].map(row => overviewRow(row, role))])) as Record<OverviewRole, OverviewRow[]>;
	const reports = normalized.progress, questions = normalized.question;
	const groups = statusGroups(input);
	const statusGroup = (status: string): StatusGroup => {
		if (groups.complete.includes(status)) return 'complete';
		if (status === 'waiting' || status.startsWith('waiting-')) return 'waiting';
		if (groups.blocked.includes(status)) return 'blocked';
		if (status === 'todo' || status === 'to-do') return 'todo';
		if (groups.active.includes(status)) return 'active';
		return 'other';
	};
	const related = (rows: OverviewRow[]) => {
		const byTask = new Map<string, OverviewRow[]>();
		for (const row of rows) { const id = row.taskId || row.parentId; const group = byTask.get(id) || []; group.push(row); byTask.set(id, group); }
		return byTask;
	};
	const questionsByTask = related(questions), reportsByTask = related(reports), todosByTask = related(normalized.todo), agentsByTask = related(normalized.agent);
	const activityAt = (rows: OverviewRow[]) => {
		let latest: number | null = null;
		for (const row of rows) { const at = date(row.updatedAt) ?? date(row.createdAt); if (at) latest = Math.max(latest ?? 0, Date.parse(at)); }
		return latest === null ? null : new Date(latest).toISOString();
	};
	const inlineQuestion = (row: OverviewRow): InlineQuestion => ({ id: row.id, title: row.title, body: row.body, answer: row.answer, status: row.status, answered: !isOpenQuestion(row), taskId: row.taskId, createdAt: row.createdAt, updatedAt: row.updatedAt });
	const childCount = (rows: OverviewRow[]) => { const out = new Map<string, number>(); for (const row of rows) { const parent = row.taskId || row.parentId; out.set(parent, (out.get(parent) || 0) + 1); } return out; };
	const questionCounts = childCount(questions), reportCounts = childCount(reports);
	const allRows = hierarchyRows([...normalized.project.map(row => ({ ...row, statusGroup: statusGroup(row.status) })), ...normalized.task.map(row => {
		const taskQuestions = questionsByTask.get(row.id) || [];
		const openQuestions = taskQuestions.filter(isOpenQuestion).map(inlineQuestion);
		const allQuestions = [...taskQuestions.filter(isOpenQuestion), ...taskQuestions.filter(question => !isOpenQuestion(question))].map(inlineQuestion);
		return { ...row, statusGroup: statusGroup(row.status), questionCount: questionCounts.get(row.id) || 0, openQuestionCount: openQuestions.length, questions: allQuestions, openQuestions,
			relatedRecordsComplete: complete, reportCount: reportCounts.get(row.id) || 0,
			lastActivityAt: activityAt([row, ...(reportsByTask.get(row.id) || []), ...(questionsByTask.get(row.id) || []), ...(todosByTask.get(row.id) || []), ...(agentsByTask.get(row.id) || [])]) };
	}), ...normalized.agent.map(row => ({ ...row, statusGroup: statusGroup(row.status) }))]).map(row => !complete && row.orphan ? { ...row, orphan: false, unresolvedParent: true } : row);
	const projectTitles = new Map(normalized.project.map(row => [row.id, row.title]));
	for (const row of allRows) row.projectTitle = projectTitles.get(row.projectId) || '';
	const taskIds = new Set(normalized.task.map(row => row.id));
	const byId = new Map(allRows.map(row => [row.id, row]));
	const ancestorCache = new Map<string, string | null>();
	const archivedAncestor = (row: OverviewRow) => {
		const path: string[] = [], seen = new Set([row.id]);
		let id = row.hierarchyParentId, result: string | null = null, cycle = false;
		while (id) {
			if (seen.has(id)) { cycle = true; break; }
			seen.add(id);
			const parent = byId.get(id);
			if (!parent) break;
			if (taskIds.has(id) && parent.archived) { result = id; break; }
			if (ancestorCache.has(id)) { result = ancestorCache.get(id)!; break; }
			path.push(id); id = parent.hierarchyParentId;
		}
		if (!cycle) for (const nodeId of path) ancestorCache.set(nodeId, result);
		return result;
	};
	for (const row of allRows) if (taskIds.has(row.id)) { row.archivedAncestorId = archivedAncestor(row); row.effectiveArchived = row.archived || !!row.archivedAncestorId; }
	const taskRows = allRows.filter(row => taskIds.has(row.id));
	const archivedTaskIds = new Set(taskRows.filter(row => row.effectiveArchived).map(row => row.id));
	const archiveMode = input.archive ?? 'active';
	const matchesArchive = (id: string) => archiveMode === 'all' || archivedTaskIds.has(id) === (archiveMode === 'archived');
	const agentIds = new Set(normalized.agent.map(row => row.id));
	const agentRows = allRows.filter(row => agentIds.has(row.id));
	const matchesAgentArchive = (row: OverviewRow) => {
		const taskId = taskIds.has(row.taskId) ? row.taskId : taskIds.has(row.parentId) ? row.parentId : '';
		return taskId ? matchesArchive(taskId) : archiveMode !== 'archived';
	};
	const taskById = new Map(taskRows.map(row => [row.id, row]));
	// Rollups on each task row, from records the viewer is already authorized to
	// read. Sub tasks are the direct child tasks in the current archive view, so
	// a parent shown with sub tasks hidden (taskLevels=top-level) still says how
	// far they are. The assignee is the agent named by the task's agentId, else
	// the most recently updated agent whose parent (or task) is this task.
	for (const row of taskRows) {
		const parent = taskById.get(row.parentId);
		if (!parent || parent === row || !matchesArchive(row.id)) continue;
		parent.subtaskCount += 1;
		if (row.statusGroup === 'complete') parent.subtaskCompleteCount += 1;
	}
	const agentById = new Map(agentRows.map(row => [row.id, row]));
	const latestAgent = new Map<string, OverviewRow>();
	for (const agent of agentRows) {
		const taskId = taskIds.has(agent.parentId) ? agent.parentId : taskIds.has(agent.taskId) ? agent.taskId : '';
		const current = taskId ? latestAgent.get(taskId) : undefined;
		if (taskId && (!current || (agent.updatedAt || '') > (current.updatedAt || ''))) latestAgent.set(taskId, agent);
	}
	for (const row of taskRows) {
		if (row.subtaskCount) { row.hasSubtasks = true; row.subtaskPercent = Math.round(100 * row.subtaskCompleteCount / row.subtaskCount); }
		const agent = agentById.get(row.agentId) || latestAgent.get(row.id);
		if (agent) { row.assignee = agent.title; row.assigneeId = agent.id; row.assigneeModel = agent.model; row.hasAssignee = true; }
	}
	const statuses = input.statuses ?? (input.status && input.status !== 'all' ? [input.status] : []);
	const projectIds = input.projectIds ?? (input.projectId ? [input.projectId] : []);
	const levels = input.taskLevels ?? [];
	const statusFilter = new Set(statuses), projectFilter = new Set(projectIds);
	const matchesStatus = (status: string) => !statusFilter.size || statusFilter.has(status);
	const matchesTaskLevel = (row: OverviewRow) => {
		const nested = taskIds.has(row.parentId) || agentIds.has(row.parentId);
		return !levels.length || levels.includes(nested ? 'subtasks' : 'top-level');
	};
	const matches = (row: OverviewRow) => matchesStatus(row.status) && (!projectFilter.size || projectFilter.has(row.projectId) || projectFilter.has(row.id)) && (!input.q || `${row.title}\n${row.description}`.toLocaleLowerCase().includes(input.q.toLocaleLowerCase()));
	const tasks = taskRows.filter(row => matchesArchive(row.id) && matches(row) && matchesTaskLevel(row));
	const selected = taskRows.find(row => row.id === input.taskId) || null;
	const selectedAgentIds = new Set(agentRows.filter(row => row.taskId === input.taskId || row.parentId === input.taskId).map(row => row.id));
	const selectedChildren = selected ? taskRows.filter(row => row.id !== selected.id && (row.parentId === selected.id || selectedAgentIds.has(row.parentId))) : [];
	// Relational child records store only parentId. Resolve their scope through
	// already-authorized task projections; never fetch a hidden parent or rely
	// on a caller-supplied projectId to grant access. Global status filters refer
	// to the parent's task status; question/todo state is retained on each row.
	const forSelected = (rows: OverviewRow[]) => rows.map(row => {
		const parent = taskById.get(row.taskId || row.parentId);
		return { row: { ...row, projectId: row.projectId || parent?.projectId || '', chatUrl: row.chatUrl || parent?.chatUrl || '', externalId: row.externalId || parent?.externalId || '' }, parent };
	}).filter(({ row, parent }) => input.taskId ? row.taskId === input.taskId || row.parentId === input.taskId :
		(parent ? matchesArchive(parent.id) : archiveMode !== 'archived') &&
		(!projectFilter.size || projectFilter.has(row.projectId)) &&
		matchesStatus(parent?.status || row.status) &&
		(!levels.length || (!!parent && matchesTaskLevel(parent))) &&
		(!input.q || `${row.title}\n${row.description}\n${parent?.title || ''}\n${parent?.description || ''}`.toLocaleLowerCase().includes(input.q.toLocaleLowerCase()))
	).map(({ row }) => row);
	const selectedQuestions = forSelected(questions), selectedReports = forSelected(reports), selectedTodos = forSelected(normalized.todo);
	const source = input.view === 'agents' ? agentRows.filter(row => matchesAgentArchive(row) && matches(row)) : input.view === 'projects' ? normalized.project.filter(matches) : input.view === 'reports' ? selectedReports : input.view === 'questions' ? selectedQuestions : input.view === 'kanban' || levels.length ? tasks : allRows.filter(row => (taskIds.has(row.id) ? matchesArchive(row.id) : agentIds.has(row.id) ? matchesAgentArchive(row) : true) && matches(row));
	let start = 0;
	if (input.cursor) {
		try {
			const decoded = decodeOverviewCursor(input);
			if (!decoded.after) throw new Error();
			const index = source.findIndex(row => row.id === decoded.after);
			if (index < 0) throw new Error();
			start = index + 1;
		} catch { throw new OverviewError(409, 'Overview pagination changed. Return to the first page.'); }
	}
	// A processing page, never a maximum record count. Ancestors need not be on
	// the same page; depth and parentId remain present and no child is dropped.
	const pageSize = input.pageSize ?? OVERVIEW_DEFAULT_PAGE_SIZE;
	const rows = source.slice(start, start + pageSize);
	const nextCursor = start + rows.length < source.length ? overviewCursor(input, rows[rows.length - 1].id) : null;
	const values = tasks.flatMap(row => row.tokenUsage === null ? [] : [row.tokenUsage]);
	const columnStatuses = [...new Set(tasks.map(row => row.status))];
	return { view: input.view, q: input.q, status: input.status, projectId: input.projectId, archive: archiveMode,
		statuses, projectIds, taskLevels: levels,
		availableStatuses: normalizedValues(taskRows.map(row => row.status).filter(Boolean)),
		statusGroups: groups,
		stats: { projects: normalized.project.length, tasks: tasks.length, agents: normalized.agent.length, active: tasks.filter(row => groups.active.includes(row.status)).length,
			blocked: tasks.filter(row => groups.blocked.includes(row.status)).length, questions: selectedQuestions.filter(isOpenQuestion).length,
			complete: tasks.filter(row => groups.complete.includes(row.status)).length, tokenUsage: values.length ? values.reduce((sum, value) => sum + value, 0) : null },
		rows, projects: normalized.project, agents: agentRows, selected, selectedChildren, todos: selectedTodos,
		columns: columnStatuses.map(status => ({ status, statusGroup: statusGroup(status), count: tasks.filter(row => row.status === status).length, rows: rows.filter(row => taskIds.has(row.id) && row.status === status) })),
		reports: selectedReports, questions: selectedQuestions, nextCursor, measuredAt,
		coverage: { complete, relatedRecordsComplete: complete, archiveTreeComplete: complete,
			countsScope: complete ? 'all-authorized-records' : 'scanned-authorized-records', countsLabel: complete ? 'Authorized records; task counts follow the current filters' : 'Partial scan; counts are lower bounds, not totals', matchedRows: source.length, pageSize } };
}
