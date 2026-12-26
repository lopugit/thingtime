# Editable Builder definitions and browser Actions

Saved Component instances can bind scalar arguments from their parent data
scope with an explicit `argBindings` map. For example,
`{ type: 'component', component: 'record-editor', argBindings: { recordId: '{item.id}' } }`
passes the current collection row ID into that Component's source and controls.
An exact token preserves strings, booleans and finite numbers. Missing or
non-scalar values become an empty string and replace the preceding row value.
Interpolated text remains text, and inserted values are never reinterpreted
as template syntax.

Literal `args`, saved arguments and defaults keep their existing behavior.
Bindings merge after those literal values. The argument inspector exposes
**Use parent data** for each declared argument. Expanding a Component into
editable blocks carries its literal arguments and binding map separately.
Each nested live Component owns its Actions, local field changes and Enter
submissions, including when a parent source surrounds it.
Changing a Component's bound identity retires its earlier Action completion and
pending state, so an older save cannot close or overwrite the new row's editor.

Create/update clients require `api.things` 1.62.0 or
`api.things-update` 1.27.0, and resolve/preview clients require
`api.webpages-resolve` 1.19.0. Bindings supply data and never establish access
to an Action, Component, attachment or other dependency. Stored references and
the normal viewer authorization remain authoritative.

Components, pages and Actions remain ordinary Things. Owners can use **Edit
definition** in a Component/page menu or the Action inspector to edit every
stored definition field. Fields mode supports nested objects and arrays,
explicit scalar types, insertion, removal and reordering; Source mode edits the
same JSON. Saving validates the canonical schema and uses `expectedUpdatedAt`
with `replaceCrystal`, so removing a property persists and stale edits refuse to
overwrite a newer revision. Sharing and record identities stay unchanged.

In **Actions → New action → Edit full program**, authors can edit inputs,
steps, conditions, expressions, capabilities and limits. The guided server
builder remains available. New full-program Actions are private by default.
Request steps require the browser runtime; replace server `things.*` steps with
requests when changing runtimes. Permissions can be derived from the steps.
A browser Action runs only while the home database is selected; with another
database selected the run answers 409 (`api.actions-run` 1.56.1).

## Browser request program

```json
{
  "name": "Load records",
  "runtime": "browser",
  "inputs": [{"name": "query", "type": "string", "default": ""}],
  "capabilities": [{
    "capability": "http.request",
    "endpoints": ["GET /api/v1/things"]
  }],
  "steps": [{
    "op": "http.request",
    "method": "GET",
    "path": "/api/v1/things",
    "feature": "api.things",
    "minimumVersion": "1.28.0",
    "query": {"q": "$input.query", "limit": 20}
  }, {
    "op": "return",
    "value": "$step.1.things"
  }]
}
```

`http.request` supports literal same-origin `/api/v1/...` paths and GET, POST,
PUT, PATCH and DELETE. Each step declares the endpoint's semantic feature and
minimum compatible version from its API docs. Query parameters accept scalars;
JSON bodies, inputs and results use the existing Action references, `ttConcat`
and pure `ttExpr` grammar. `compute`, `when`, `fail`, `return` and explicitly
allowlisted `actions.invoke` compose browser flows. Browser child Actions must
also use the browser runtime. Server programs keep their existing vocabulary.

The browser uses its current session. Definitions cannot supply credentials,
custom headers, another origin or redirects. Every request pins the account that
started the run with `X-Thingtime-Expected-Actor`; the server refuses a changed
account before executing the endpoint. Existing endpoint authorization, quotas
and validation remain authoritative. Browser programs are owner-only: foreign
or shared composition programs cannot borrow the viewer's private authority.
A deployment forwarding to a fallback API refuses these fenced requests.

The server prepares and validates a browser program; the client executes it.
Preparation is not execution and does not create a successful server run record.
The inspector shows the actual browser trace for that session. HTTP errors,
account changes, recursion, and operation/child/depth/time/byte limits stop the
flow; it never automatically retries writes. Earlier successful steps may have
committed before a later step fails. Review state before manually rerunning a
partially completed mutation.

### Carry on after one failure: `onError`

A batch should not lose its other items because one request is refused. Put
`onError: "continue"` on an `http.request`, `actions.invoke` or `each` step
(`api.actions-run` 1.57.0; saving it needs `api.things` 1.94.0 or
`api.things-update` 1.49.0):

```json
{
  "op": "each",
  "list": "$input.items",
  "action": "save-one-item",
  "inputs": {"item": "$item"},
  "onError": "continue"
}
```

- A refused request, or a child Action that fails, becomes the result of the
  step: `{ "failed": true, "status": 409, "error": "…", "reason": "…" }`. In
  `each`, the failed item holds that value in the list and the other items
  still run.
- `status` is the HTTP status of the refusal. It is `null` when there was no
  answer (so the request may or may not have arrived) and when the failure was
  not a request, such as a child's own `fail` step. `reason` is there when the
  response had one.
- Read it in a later step, for example `"when": "$step.2.failed"`, and save
  what happened for that item. Nothing is sent again.
- A 401 or 403 is recorded the same way. The request was still refused, and
  recording it gives no access.
- The run still ends when it is out of time or budget, when the account or
  database changed, when the run was cancelled, and when the step's own values
  are wrong (an expression that fails, a list that is not a list).
- Without the field a run ends at the failure, as it always did. An Action
  saved before this version is unchanged.
- Server Actions take the same field on `actions.invoke` and `each`. What the
  child wrote before it failed stays written. In a shared run, or a run with
  another person's authority, `error` is the child's own `fail` text or a
  general message.

### Ids in a copied app

A private copy gets new Things with new ids (`api.things-fork` **1.9.2** or later).
To copy a whole app with everything in its folder, see
[Copy a whole app](copy-an-app.md). Ids
in the steps of a copied Action, browser or server, then name the copied Things:
request paths and their declared endpoints, queries, bodies, conditions,
expressions, messages, child inputs, and argument defaults and choices. This
covers an id that is a whole string, a path segment, a query value or an object
key, and a generated id between other characters, such as in a comma list. Write
an id whole: one joined from parts is not recognised. Action keys, schema names
and saved rows are not changed.

An id of a Thing that was not copied stays as written and gives the copy no
access. A schema that only a request names is not copied. List it in the
`schemas` of a `things.read` capability on the Action to copy it as well.

An import of an exported app follows the same rule (`api.things-import`
**1.16.1**). A file holds the app's folder, so a folder id in a step, also as
`ownedFolderId`, then names the imported folder. A copy leaves the folder behind
and keeps that id as written. In a file written by hand, do not use the name of
a Thing kind, such as `folder` or `data`, as an id: steps use those words as
ordinary values, so they stay as written. Ids of chat archive records stay too.

The protocol is `api.actions-run` **1.7.0**, `api.things` **1.28.0** and
`api.things-update` **1.5.0**. Older run clients receive a refusal for browser
programs. Ordinary server programs retain their existing execution/history.
This foundation does not itself convert existing native workspace blocks.

## Cursor pagination

A GET request can collect a cursor-backed list with editable fields:

```json
"pagination": {
  "cursorParam": "cursor",
  "cursorPath": "nextCursor",
  "itemsPath": "things",
  "itemKey": "id",
  "maxPages": 20,
  "maxItems": 5000
}
```

The response must contain the configured list and cursor; `null` ends the list.
Dot paths select nested response fields. The first response supplies metadata;
subsequent pages replace the list and cursor. An optional item key deduplicates
overlapping pages, preserving first-seen order and the latest item values.
Repeated cursors, missing fields, changed accounts and exhausted budgets fail
the Action without returning a partial list. No request is retried. Every page
spends the same operation, time and result-byte budgets as other steps.
Browser programs may explicitly raise `timeoutMs` up to 120000 and
`maxResultBytes` up to 8388608; these larger envelopes also require the 1.8
execution protocol. Defaults and server Action limits stay unchanged.

Use the composer's **Add paginated request** preset, then edit its destination,
capability and response fields. Configure page/item budgets alongside the
Action's existing limits; these budgets protect a run from a broken server loop.

Pagination requires `api.actions-run` **1.8.0**, `api.things` **1.29.0** for
creation/PATCH and `api.things-update` **1.6.0** for that update route. Clients
send `executionVersion: "1.8.0"` when preparing browser programs. The server
refuses pagination for older or incompatible execution clients before any
request can run. Programs without pagination retain their 1.7 runtime contract.

## Verification

- `npm --prefix remix run test:actions`
- `npm --prefix remix run test:api-capabilities`
- `node remix/scripts/verify-actions.mjs <disposable-local-origin>`
- `TT_BROWSER_ACTION_TEST_LOCAL=1 node --import tsx scripts/test-browser-actions-local.mts`
  from `remix/`: explicitly opt-in; checks the dedicated loopback replica,
  creates fixture accounts via HTTP, then verifies real preparation/execution,
  ACLs, account fencing and stale definition protection. Sign-up rate limits
  apply; use a fresh disposable database for independent suite runs.

The isolated `thingtime-editable-services` checkout derives Vite **17120**, HMR
**17121**, Nitro **17122**. Local UI: <http://localhost:17120/actions>.
Acceptance used a disposable replica set on loopback **17123**, configured in
ignored `remix/.env`. No production data was copied. As of 2026-09-23, Funnel
could not be checked: the local `tailscale` wrapper targets an absent
`/Applications/Tailscale.app` executable. No public mapping was changed.

## JSON inputs

Actions can declare `type: "json"` for structured programs, objects, arrays or
scalar JSON values. The guided builder parses a JSON default; the inspector
provides a JSON editor. Typed JSON form fields decode once before transport.
API callers pass the actual JSON value in `inputs`; strings such as `"null"` or
`"$input.other"` remain literal strings, including across nested Actions.
Explicit null, false, zero and empty strings survive. Omitting an input selects
its declared default or triggers the required-input refusal.

Each JSON value is limited to 64 KiB of UTF-8 JSON, 4,000 nodes and depth 64.
Only JSON data is accepted. Resolved defaults and child invocations also obey
the Action's total input byte budget. Cycles, executable objects, getters and
sparse arrays are refused. The server independently validates every input.

This addition requires `api.things` 1.33.0 for creation, `api.things-update`
1.10.0 for updates, and `api.actions-run` 1.12.0 for preparation/execution.
The browser execution grammar remains 1.11.0; JSON data adds no executable node.
The Web standards draft-saving suite uses `api.webpages-suites-install` 1.3.0.

## Run an Action when a private page opens

An owner can add an optional `activationAction` to the saved standalone
Webpage definition. It stays separate from read sources; what they do around it
is under [What waits and what is read again](#what-waits-and-what-is-read-again).
For example:

```json
{
  "action": "owner-saved-action-id",
  "cadence": "day",
  "timeZone": "Australia/Melbourne",
  "dayInput": "day",
  "inputs": { "collection": "my-daily-records" },
  "queryResult": { "selectedId": "record.id" }
}
```

Use the exact owner-private saved Action ID. `cadence: "open"` runs once per opening;
`"day"` also runs when the configured civil date changes while the page is
open. Day cadence requires a valid IANA timezone. Optional `dayInput` names
a declared string input; the server supplies the stable `YYYY-MM-DD` value.
An optional `cutoffTime` of `"HH:mm"` advances that date to tomorrow at the
configured local time. Omit it or use `"00:00"` to follow the ordinary local
calendar date. A skipped wall time takes effect at the clock jump. A repeated
wall time takes effect at its first occurrence.

To use a saved preference, set `cutoffTime` to
`{ "thingId": "settings-id", "schemaId": "settings-schema-id", "field": "cutoffTime" }`.
The source must be the owner's exact readable private Data Thing with that
schema. An absent field defaults to midnight. An invalid field or unavailable
source prevents activation. The viewer re-resolves this setting after a
successful authored Action, when the tab becomes visible, and on reopening.
A stale schedule revision returns a conflict before execution. The viewer
checks the current schedule once and re-arms when it receives a new revision.

Other inputs are literal saved scalars. Write Actions may ensure a stable
Thing identity so a second opening, tab or explicit retry can reuse it.
An ensure key must be literal, the bound civil-date input, or `$item` in an
ordered ensure batch whose `civilDateRange` starts at that input. Arbitrary
writes and composed child Actions are refused.

Only the full owning account viewing its saved private standalone page can
run the binding. Builder previews, shared readers, historical branches and
held content do not start it. Page copies and portable imports leave the
activation opt-in unset. Remove the
descriptor in **Edit definition** to disable it. A saved Action can also
read an ordinary private setting and return without creating or selecting
anything. No refresh or retry bypasses the server's live page, actor,
revision and date checks.

The optional `queryResult` maps named page-local query keys to result
paths. Returned scalar values fill the mapped keys that the reader has not
selected manually or set in a deep link. A result with no mapped values
leaves selection unchanged. A page switch invalidates a late result.

### What waits and what is read again

On the first run after the page opens, each source is read as few times as is
safe:

| Source | Before the run ends | After the run |
| --- | --- | --- |
| Its saved inputs name a `queryResult` key, directly or through a block argument | Waits | Read once, with the key |
| Its Action is listed in `readAfter` | Waits | Read once |
| Any other source, and the Action only read | Read | Not read again |
| Any other source, and the Action may have written, without `readAfter` | Read | Read again |
| Any other source, with `readAfter` present | Read | Not read again |

- "Only read" means that the run's trace is complete and holds nothing but
  `compute`, `fail`, `return`, `things.get` and `things.search` steps, or, in a
  browser Action, `http.request` steps for `GET /api/v1/things` and
  `GET /api/v1/things/search`. Any other step or request, a missing trace, or a
  trace of 60 entries (the most one holds) counts as "may have written". So does
  `things.ensure`, unless its trace entry says `reads: true`: every Thing it
  answers with, one or a whole batch (`each`), was there at least a minute
  before the step (`api.actions-run` 1.56.0). So the opening that makes the
  Things, and any within the next minute, reads again and the later ones do not.
  To read once on every opening, list the sources that show the Things in
  `readAfter`.
- Sources with the same Action and the same inputs share one read, whatever the
  order in which each writes its inputs. A press, a refresh or a run that may
  have written starts new reads.
- `readAfter` is an optional list of saved Action keys, written as the sources
  write them, for example `"readAfter": ["list-today"]`. Use it when the activation writes and you know
  which sources show what it wrote. An empty list says that none do. A source
  that is missing from the list keeps showing the data from before the run
  until its next refresh, so leave the field out when you are not sure.
- The wait ends when the run succeeds, fails or reaches its time limit; the
  source then reads with what the page has. A page opened in a hidden tab does
  not run its activation yet, so nothing waits. A key that is in the link, or
  that the person picked, never makes a source wait.
- While a source waits, its last result for this page stays on screen and the
  page shows one loading sign. A list does not say that it is empty.
- An input that passes the whole of `query` names no key, so that source does
  not wait. It is read again because its inputs changed.
- Later runs read every source again, as before: a new day, **Retry**, a tab that
  is shown later, and a changed schedule.

Saving `readAfter` requires `api.things` 1.86.0 or `api.things-update` 1.46.0.
Older servers refuse it.

Authoring a cutoff or batch requires `api.things` 1.57.0 or
`api.things-update` 1.23.0. The live viewer negotiates `api.webpages-resolve`
1.15.0 and `api.actions-run` 1.45.0 before activation. The canonical Actions endpoint
accepts `source: "activation"`, `action`, `activationPageId`,
`activationPageRevision` and `activationOnceKey` ("open" or the civil date),
plus `activationScheduleRevision` from the owner-only resolve response for a
sourced cutoff. The request takes its Action inputs from the saved binding.

When the page was saved after `activationPageRevision`, the answer is 409 with
`reason: "activation-page-changed"` (`api.actions-run` **1.54.0**) and nothing
has run. The live page then reads itself once and starts one run with the new
revision, under the same loading sign. If that read brings no new revision, or
the second run is refused too, the page shows its error and **Retry**. A draft
with unsaved edits keeps its own revision and shows the error.

A server or browser Action in an activation can use `$app.dataFolderId`. It is
the reader's own private folder for the app that holds the page, the same one a
button on the page would use, and it is made on first use (`api.actions-run`
**1.52.0**). An Action saved with `appData: true` cannot be an activation.

## Search in one folder

`folderId` on a server Action's `things.search` step returns only the Data
Things directly in that folder. It takes a literal id, a reference such as
`$input.folder` or `$app.dataFolderId`, or an expression. Things in a folder
inside it are not included. It means the same as a `folderId` `eq` condition of
`/api/v1/things/search`, which a browser Action can send.

It is one more condition. The scope, schema, filters and access rules of the
step still apply, so another person's folder id adds nothing. Without it, or
with an empty value, the search is unchanged. When the Action must have a
folder, put a `fail` step before the search:

```json
{ "op": "fail", "when": { "ttExpr": ["not", "$input.folder"] }, "message": "Choose a folder" }
```

Saving the step needs `api.things` **1.85.0** or `api.things-update` **1.45.0**,
because an older server drops the field and searches everywhere. Running it
needs `api.actions-run` **1.52.0**.

## Create or reuse an owned Data Thing

In a server Action, add a `things.ensure` step through the full program
editor. Give it a literal schema reference, a non-empty text `key`, and
creation `values`. The key can resolve from an input or expression. An
optional `folderId` assigns a newly created Thing to an owned folder.
Declare `things.read` and `things.create` for the selected schema.

The invoker, saved Action ID, key and selected data plane identify the
Thing. Concurrent runs return the same private creation. Later runs return
the readable current `{ id, crystal, schema, schemaId }` and preserve edits,
folder moves and explicit audience changes. A mismatched schema or refused
read fails the run. Deleting the Data Thing frees the key.

Use `each` to ensure an ordered list in the same saved Action and key
namespace. `key`, `values` and `folderId` can read `$item` or `$index`.
For example, `{ "ttExpr": ["civilDateRange", "$input.day", 7] }` in `each`
with `"key": "$item"` addresses seven consecutive dates. The step returns
an array of ordinary ensure results. An empty list returns an empty array.
Every item consumes the existing Action operation budget. An oversized batch
fails before it writes, and a later per-item failure can leave completed keys
in place. Retrying with the same keys reuses those Things.

Set `matchFields` to plain crystal field names to reuse an existing owned
Thing when the intent has no protected key yet. Each field must have a scalar
creation value. Matching checks the exact schema and current access, and
prefers the oldest matching record. It leaves that record and its identity
as saved. Only newly created records carry the Action's protected key.

## Bind data without a local form boundary

An ordinary webpage block can opt in to `source.passive: true`. Its source
uses the existing Action access checks, inputs, effects and refresh behavior.
The block and its children receive the bound `result` in their data scope.
Their existing DOM, click, form and event boundaries handle interaction.

The setting requires `api.things` 1.57.0 or `api.things-update` 1.23.0 for
saving and `api.webpages-resolve` 1.15.0 for loading. Component sources use
their existing control surface.

## Exclude a map point from viewport fitting

Map source points may set `fitBounds: false` to keep their marker and normal
selection behavior while excluding its coordinates from automatic viewport
fitting. Omit it to include a point when the map fits its points and route.
This requires `api.things` 1.56.0.

## Load an independent map points layer

A saved `tt-mapbox` can add points from a literal Action reference in
`pointsSource`. The existing static points, favourites and selected-route
layers keep their own source and refresh behavior.

```json
{
  "action": "saved-map-points-action",
  "itemsPath": "points",
  "refresh": "interval",
  "intervalMs": 30000,
  "showError": false
}
```

Optional `inputs` can bind ordinary scalars from the current map scope.
Use the same cursor fields as a collection source. `itemsPath`,
`cursorPath`, `cursorInput` and `itemKey` default to `items`,
`nextCursor`, `cursor` and `id`. The source validates and combines
all cursor pages before publishing them. A failed read removes this layer
and leaves the rest of the map usable. If an editable status block already
reports the same read, set `showError: false` to suppress the map’s
additional source warning.

Authoring uses `api.things` 1.56.0 and `api.things-update` 1.22.0.
The live map negotiates `api.webpages-resolve` 1.14.0 and
`api.actions-run` 1.44.0. Shared composition and private copies follow
the stored literal Action reference and apply their existing access rules.

## Share a selection across a live page

An authored `$ui` button can toggle one selected string or number with
`{ "op": "toggle-member", "scope": "page", "key": "picked", "value": "{item.id}" }`.
Use `clear-selection` with the same scope and key to clear it. The current
`page.selection.picked` exposes `items` and `count`. Optional scalar
`context` separates uses of the same key. Toggling in a new context starts a
fresh list, and a context-scoped clear affects only that context.

`{ "op": "set-members", "scope": "page", "key": "picked", "values": [...],
"mode": "replace" }` changes many members in one step; `mode` is `replace`
(default), `add` or `remove`, and repeated values count once. For Select all,
`values` is `{ "ttExpr": ["map", "{result.items}", "$item.id"] }`. An explicit
`$ui` page query can set `clearSelection: "picked"`. Selection clears on real
navigation or a change of account, database or access. Page source refreshes
preserve it.

A `button type="button"` with an existing authored Action can also set
`data-tt-modifier-action-inputs` to the same toggle object. Ctrl/Cmd primary
activation runs the toggle once, including macOS Ctrl-primary context events.
Ordinary click and secondary menus retain their own actions. With
`"range": true` in that object, a Shift click, or Shift with Space on the
focused button, adds the rows from the one ticked last to this one; see
[Selecting rows](builder-lists-and-scrolling.md#selecting-rows). Provide an
ordinary `$ui` control for touch and keyboard users, and bind the selected state
to `aria-pressed`. For a condition, `valueArg` can read an operand from the
current scope, for example `{ "arg": "page.selection.picked.items", "op":
"includes", "valueArg": "item.id" }`.

## Process a page selection in Action batches

An ordinary Action button on the owner's live page can set
`data-tt-action-batch` to `{ "input": "ids", "size": 20, "selectionKey": "picked" }`.
Supply the matching `context` when using a context-scoped selection. The click
captures the complete current selection and supplies one slice at a time under
the named Action input. Keep other inputs, such as the destination, in
ordinary `data-tt-action-inputs`. One pending control covers the whole run.
The handler checks identity before each slice, stops at the first uncertain
or refused result, and reports the confirmed item count. The selection remains
available after the result. Inspect run history before retrying and use
idempotent writes with stable per-item keys.

## Provide a keyed collection to descendants

A passive ordinary block source can drain cursor pages and publish an index
under `page.collections.<as>`. For example:

```json
{
  "action": "read-annotations",
  "passive": true,
  "collection": { "as": "annotations", "groupBy": "targetId" }
}
```

Optional `itemsPath`, `cursorPath`, `cursorInput` and `itemKey` default to
`items`, `nextCursor`, `cursor` and `id`. Group keys are nonempty strings
or finite numbers. The complete cursor result becomes visible together,
and failed reads keep the collection unavailable. The saved Action and
existing source permission checks authorize the rows.

A descendant `ttEach` can set `arg: "page.collections.annotations"` and
`keyArg: "item.id"` to repeat only the matching list. Expanded collections
preserve this binding as `itemsPath` and `itemsKeyArg`. A keyed repeat also
binds `total` and `remaining` for a summary when an authored `max` is used.

These composition bindings use `api.things` 1.58.0, `api.things-update`
1.24.0 and `api.webpages-resolve` 1.16.0. For Actions that must read a Data
Thing in an exact folder owned by the invoker, set `things.get.ownedFolderId`
to a literal ID or a reference. Require `ownedFolderVerified: true` from the
read before dependent writes. Older executors omit the marker. Authoring
uses the same Things versions and execution requires
`api.actions-run` 1.46.0.

## Keep sources and page state fast

A source Action should answer only what the page cannot work out itself.
Filter, search, sort and count a loaded result in the template with `where`,
`search` and `sort` on `ttEach`, `tt-collection` and `ttCount`, so a filter
change needs no request. Bind a source input to page state only for work the
server must do, such as another page of results or a server-side search, and
list every view-only input in `retainOnInputChange` so the previous result
stays on screen while the next one loads. Return only the fields the page
draws. See [fast Builder pages](builder-performance.md).
