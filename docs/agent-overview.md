# Agent overview read adapter

The committed feature is reusable framework and API code for reading an
authorized work graph. It does not ship a dashboard page, component, schema, or
Action definition. Create those as ordinary saved Things in Thingtime; the
adapter supplies data, while the saved page controls presentation and writes.
Keep the authored page and its Thing IDs in the intended private account. Do
not commit account-specific page or schema Things as application source.

Clients negotiate `api.agent-overview` **2.0.0** at the selected origin before
using the adapter. This is a breaking contract from the earlier preview. The
saved-page authoring client also negotiates `api.things` 1.37.0,
`api.things-update` 1.11.0, and `api.webpages-resolve` 1.7.0 for live-source
persistence and rendering. A 1.36.0 Things origin supports file-sync records
but does not promise the live-source addition.
The
caller supplies schema names or IDs for task and any available project, agent,
question, progress, and todo records using `taskSchema`, `projectSchema`,
`agentSchema`, `questionSchema`, `progressSchema`, and `todoSchema`. A task
schema is required. Optional role schemas can be omitted. The adapter queries
the selected schemas through canonical Things search and returns a public
allowlisted projection; schema references never grant access to records.

The GET endpoint accepts `view`, `q`, `status`, `projectId`, `taskId`, `cursor`
and optional comma-separated `activeStatuses`, `blockedStatuses`, and
`completeStatuses`. The default classifications are `active,in-progress,running`,
`blocked,needs-attention,waiting-approval,waiting-question`, and
`complete,completed,done`. Supplying an empty classification list disables
that group. The classification values are part of the cursor context; start a
new scan when schemas, filters, view, or classifications change.

Clients using multi-select filters negotiate `api.agent-overview` **2.1.0**.
Use `statuses`, `projectIds`, and `taskLevels` as JSON string arrays in the
query, such as `statuses=["In review, external","active"]`. JSON preserves
punctuation and whitespace in each value. Repeated query keys and comma-separated
lists are also accepted. Each list matches any selected value. The dimensions
combine with one another and with search. Use `[]` to clear a selection.
When supplied, `statuses` and `projectIds` take precedence over the existing
single-value `status` and `projectId` filters. Responses include the effective
selection arrays alongside the original scalar fields. Use `availableStatuses`
and `projects` to populate filter choices from all authorized scanned records
regardless of the current selection.

Pages that filter, search, sort or group in the template negotiate
`api.agent-overview` **2.3.0**. `pageSize` (a whole number from 1 to 500,
default 50) sets how many rows one response carries. It is a transport batch,
not a limit on records: `nextCursor` continues from the last row, and the next
request may ask for a different size. `coverage.pageSize` reports the size
used. Task rows also carry `priority` (a number where 1 is highest, or `null`
when the task has none), `priorityRank` (the priority, or 9 when unset, so an
ascending sort keeps unprioritised tasks last), `dueAt` and `projectTitle`, the title of the task's
authorized project. A board built for speed asks for one large page, keeps
`pageSize`, `taskLevels` and `archive` as its only changing source inputs, and
applies status, project, priority, search and sort with `where`, `search` and
`sort` on a keyed `ttEach`, so changing a filter needs no request (see
[Fast Builder pages](builder-performance.md)).

The adapter reads its schema sources (tasks, projects, agents, questions,
progress and todos) side by side. Each source still pages in its own order
through the canonical search, so one response waits for the longest source
rather than for all of them added together.

Each round trip asks the canonical search for up to 500 records
(`OVERVIEW_SCAN_PAGE`). The public search API keeps its 50-record page; only
this server-side scan passes the larger page size. A source with hundreds of
progress reports therefore costs two or three round trips instead of one per
50 records. This is a batch size, not a limit on how many records a
workspace may hold.

`api.agent-overview` **2.4.0** adds a `Server-Timing` header to the JSON read
(not to the event stream). It lists `authorize`, one `scan-<source>` entry for
each schema source with its page and record counts, `build`, `read` and
`total`, in milliseconds. The header carries durations and counts only, never
ids or record content. Open the request in the browser's Network panel, or
read `response.headers.get('Server-Timing')`, to see which source makes a read
slow before changing the adapter.

`api.agent-overview` **2.5.0** adds optional `fields`: a comma-separated list
of the record lists to send, from `rows`, `projects`, `agents`, `selected`,
`selectedChildren`, `todos`, `columns`, `reports` and `questions`. Filters,
`stats`, `nextCursor` and `coverage` always travel. `fields` trims what is
downloaded after every count is final, so `stats`, `reportCount` and
`lastActivityAt` are the same with or without it. It is not a limit on
records. A board that draws only task rows passes `fields=rows,projects` and
reads a task's report bodies with `taskId` when that task is opened; the
sample workspace measured 3.0 MB without `fields`, of which 2.5 MB was report
bodies the board never drew. The source scan also stopped asking the
canonical search for a match total it never showed, and each `scan-<source>`
entry in `Server-Timing` now splits its time into `query` and `project`.

`api.agent-overview` **2.5.1** splits `project` in each `scan-<source>` desc
into `verdicts` (the per-record visibility checks), `things` (the public Thing
projection) and `posts` (the post projection), still durations only. The
response body is unchanged. The same release removed a per-record cost in the
canonical search: every record with a relational (custom) audience used to
re-load the viewer's friends, groups, subspace roles and external accounts
and prepare its own ACL proof, seven reads per record. A 500-record page then
queued thousands of reads behind the 10-connection Mongo pool, shared by all
six concurrent source scans. Records checked at the same time now share one
viewer enrichment load (only while it is in flight, so a later page reads
memberships afresh) and the ACL proofs for one page are prepared together, so
a page costs a constant handful of reads. Verdicts are unchanged: each record is still
proven fresh, immediately before its own check, by the same evaluator. The
public projection's ACL read also changed from one `$or` branch per record,
which took about 225 ms just to plan for 500 records and scanned every
`acl-entry` row, to a chunked `targetId $in` on the existing
`(targetId, thingtime)` index. Locally, 500 custom-audience records went from
about 1,500 reads and 322 ms of projection to 17 reads and 38 ms.

`api.agent-overview` **2.6.0** adds rollups to every task row. Sub tasks are
the task's direct child tasks in the current archive view: `subtaskCount`,
`subtaskCompleteCount` (status in the complete group), `subtaskPercent` (whole
percent, `null` with no sub tasks) and `hasSubtasks`. A board that shows only
top-level tasks can still say how far each task's sub tasks are. The assignee
is the agent record named by the task's `agentId`, otherwise the most recently
updated agent whose `parentId` (or, failing that, `taskId`) is the task:
`assignee` (its title), `assigneeId`, `assigneeModel` and `hasAssignee`. A
subagent prepared with `parentExternalTaskId` and given its own `createTask`
and `createAgent` therefore shows on its sub task with its model. Everything
comes from records the viewer is already authorized to read; nothing is
fetched for a rollup.

Task cards using archive filtering and activity fields negotiate
`api.agent-overview` **2.2.0**. `archive=active|archived|all` defaults to
`active`; an invalid or repeated value is rejected. The filter uses the task
Thing's optional boolean `crystal.archived`, which a private saved Action can
toggle through the ordinary authorized Things update path. An archived task
also removes its descendants from the active board without rewriting them.
The archived view includes that task and its descendants, and `all` shows both.
An exact `taskId` still returns the selected task and its relational detail,
including `selectedChildren`, the authorized direct task children and tasks
under an agent assigned to that selected task. This detail list is independent
of the board archive filter and row pagination.
Archive changes do not alter task status, visibility, ownership or content.
The board's saved task Schema needs an optional `archived` boolean and its
archive/restore Action must verify the exact task and its write permission.
The owner-home Things library Archive action is a separate placement feature
and cannot serve Character-authored work graphs.

Task rows now include `archived`, `effectiveArchived`, the nearest authorized
`archivedAncestorId` (or `null`), and a semantic `statusGroup`
(`complete`, `blocked`, `waiting`, `todo`, `active`, or `other`),
`openQuestionCount`, `openQuestions` and all `questions` with open items first.
Each inline question includes only its ID, title, body, answer, status, task
ID and source timestamps. `lastActivityAt` is the newest valid
source creation/update timestamp among the authorized task and its directly
related progress, question, todo and agent Things; it is `null` when none is
known. A child task's own activity belongs to that child card. The row's
`relatedRecordsComplete` and `coverage.relatedRecordsComplete`/
`coverage.archiveTreeComplete` are false for a partial scan: a timestamp may
then be only the latest seen, question counts are lower bounds, and an unseen
archived ancestor may not yet be resolved. The adapter does not infer agent
runtime or activity from status. The saved page owns colours,
relative-time formatting and question presentation. Status classification
uses the page's configured groups; waiting and todo retain their distinct
semantic groups. Archive selection is part of cursor context.

To author a saved default with an explicit clear value, bind the input with
`{ "ttArg": "query.taskLevels", "fallback": "taskLevelsDefault" }` and set
the page block argument `taskLevelsDefault` to `top-level`. An absent query key
uses the fallback. A cleared multi-select sends `[]` to the adapter.
For typed source input references, negotiate `api.things` **1.60.0** on create,
`api.things-update` **1.25.0** on update and `api.webpages-resolve` **1.17.0**
on resolve.
For optional saved source `retainOnInputChange`, negotiate `api.things`
**1.65.0** on create, `api.things-update` **1.29.0** on update and
`api.webpages-resolve` **1.20.0** on resolve. It lists unique existing source
input names whose changes may keep the prior authorized result visible while
the next read loads. Singular ID keys such as `taskId` are excluded; identity
and access changes still clear protected results. Omit it for the default
empty list. List every view-only input (filters, sort, view) so a change never
blanks the page; see [fast Builder pages](builder-performance.md).

Use `taskLevels=top-level` for a page that opens on top-level tasks. A task
with an authorized task or agent parent is a `subtasks` match. A task with no
such parent, including a task linked directly to a project or one with a
detached or unresolved parent, is a `top-level` match. Existing orphan,
unresolved-parent, and cycle indicators remain available. Selecting both
levels, passing an empty `taskLevels`, or using `taskLevels=all` shows all task
rows. Omit `taskLevels` to keep the legacy hierarchy with project and agent
rows. The Projects and Agents views
continue showing their own rows. Task counts and task-related reports, questions
and todos follow the level filter. An exact `taskId` still reads its selected
task and related records directly. Filters apply before paging and changing a
selection requires a new cursor.

The adapter supports hierarchy, projects, agents, kanban, reports, and
questions views. It returns raw status values and numeric hierarchy `depth`; display
labels, indentation, titles and other layout belong to the saved Thing page.
There are no generated fallback titles or CSS-ready indent fields. Rows without
a title stay untitled. Cursor pages contain up to 50 rows, with `nextCursor`
when more remain; this processing size is not a record cap. Hierarchy traversal
preserves detached records and cycles. Complete scans can identify orphans;
partial scans mark unresolved parents. `coverage.complete` and
`coverage.countsLabel` distinguish full authorized results from lower-bound
partial counts. Source pages are individually consistent, not a database-wide
snapshot.

The response includes measured values only when they are valid and present in
the source Things. Missing progress, token usage, and timestamps remain
`null`; a missing token aggregate is `null`, never zero. Runtime can be
calculated from actual reported start/end times only. The API does not infer
usage from status or elapsed wall time and does not capture ChatGPT/Codex
messages, tool calls, process state, billing or agent runtime.

## Saved Things and reporting

For a connected ChatGPT/Codex account, use the [private reporting gateway](agent-reporting.md)
to authorize a distinct task Character and reuse this saved workspace through
MCP. Its independent `agents.report` permission is separate from Things access;
the read adapter itself does not create that delegation.

Author the page and its reusable components, schema references, and any
write Actions in Thingtime's Builder as saved Things. Use the normal ACL-checked
Thing APIs and write controls. Keep task records relational: link a subtask to
its parent with `parentId`, and associate project, task and agent Things with
their corresponding IDs. Store todos, questions and progress reports as
separate Things linked to the task using `parentId`; answer a question by
updating its question Thing. Record a milestone and final report explicitly.

For optional classification, configure the page's `activeStatuses`,
`blockedStatuses`, and `completeStatuses` to match its own status vocabulary.
Keep titles, status labels, and CSS layout in the saved page. Do not treat the
API response as a rendered dashboard or a task-control interface.

Progress percentages, token counts, and start/end times are agent-supplied
measurements. Record them only when measured and attributable; omit values that
are unknown. Never put credentials, tokens, private page contents or other
secrets in Things. Follow the existing Character and private-subspace
coordination rules for task identity and authorized audience; the work-graph
API does not bypass account, Character, ACL, app namespace, scoped-token, or
database-selection restrictions.

## Live reads and recovery

Append `stream=1` for server-sent events. The stream emits an initial
`snapshot`, later changed snapshots or `heartbeat` events, and explicit
`forbidden`/`error` events. It revalidates the actor and selected data plane
before each read. On revocation or account/database change, stop presenting the
old snapshot as current. On a transient error or disconnect, open a new
authorized read and reconcile from its current snapshot; missed events are not
replayed. A request without `stream=1` returns one snapshot. Responses are
private/no-store.

## Developer acceptance

The regression harness uses **`AGENT_OVERVIEW_AUTHORED_THINGS`**, an external
JSON fixture that identifies the locally authored page and its required schema,
component, Action and sample data Things. Keep this fixture outside the repo;
do not seed or commit the authored Thing definitions. Use disposable local
identities and data only. Verify fixture references, origin and current schema
contract before running the saved page. Production account credentials and
production Things do not belong in this test.

On 2026-10-19 the isolated acceptance runner created six Schema Things, sixteen
Action Things and two Webpage Things through the normal Things API from an
external authored file. It verified the 2.0.0 adapter, streaming writes without
reload, saved Actions, all four views, desktop/mobile layouts, ticking/stopped
runtime, separately editable heading/control/icon/repeated-card blocks,
reconnect and revocation. Production verification remains a separate release
step. Future acceptance must compare a
rendered row and measured value with source Things, check supported views,
filters, classifications, cursor paging, unknown values, partial coverage,
orphan/cycle cases, stream update/reconnect/revocation, and independently edit,
save and reload nested blocks in the actual Builder. Inspect desktop and mobile
top-to-bottom, including expanded saved-page controls. See
[the manual checklist](../TESTING.md#agent-overview-and-task-reporting).
