# App permissions and outside requests

Status: proposed, 2 January 2027. Nothing is built. Evidence and the owner's words: [note](../NOTES/app-permissions-and-outside-requests-2027-01-02.md). Checklist: [59](../TODO/claude-todo/59-app-permissions-and-outside-requests.md).
It builds on [Run grants, per-item sharing and roles](run-grants-and-item-sharing.md) and changes nothing in it.
Line numbers were read at `89aca78b5e`; check them again before building. Paths are under `remix/app/`, and these short names are used:
`registry` = `schemas/registry.ts`, `execute` = `api/utils/actions/execute.ts`, `consent` = `api/utils/things/appConsent.ts`, `table` = `api/utils/auth/permissions.ts`, `net` = `api/utils/lopu/network.server.ts`.

**Outcome.** An app author adds an outside service by saving Actions, with no change to Thingtime's code. A person sees what an app asks for the first time they open it, ticks what they allow, and can change it later. The same request step runs in the browser and on the server. A key stays in the Vault and is used only for the app and the address its owner allowed.

**Non-goals.** No step that runs author code. No provider list in code. No change to what existing tokens, connected apps, audiences, run grants or agreements mean. No request to a private network address. No second permissions list.

**Both Lead Engineer chats read this plan before any code lands.** Each milestone is its own pull request with its own security review.

## A. What an app asks for

The server works out what an app asks for. The page never supplies it.

- **App root.** `appRootOf` (`consent:36-39`): the top-level folder when it is a Builder app, otherwise the page itself. For a run that starts without a page, the root is derived from the Action in the same way.
- **Sources.** The stored dependencies of the root's pages (`resolveCompositionFromRoot`) and the Actions inside the app folder. Both are needed, as in section C of the run grants plan.
- **What is read from each Action.** Its outside request steps (method, origin, literal path prefix, where it may run), the key slots those steps name, the data rules it declares, and the Action itself as something to run.
- **The list is a projection, not a saved Thing.** It is computed from saved content, so it cannot drift from what runs. An author who changes an Action changes the list.

`GET /api/v1/things/app-permissions?root=<id>` returns the list, the person's current ticks and a revision. `POST` the same path with `{ root, expectedRevision, changes }` applies ticks in one transaction; a stale revision changes nothing and answers 409. Account sessions only. New feature `api.things-app-permissions` 1.0.0.

## B. Grants

**Decision: one protected row per ticked item, owned by the person who ticks.** It reuses kind `acl-entry`, as agreements do (`consent:41-44`), with a new family `app-grant`.

```
shareId: acl-entry:<len>:<rootId>:app-grant:<permission>:<sha256(item)>:<personId>
crystal: { family: 'app-grant', permission: <id from the table>, item: { … }, appOwnerId }
```

- **Item shapes.** Endpoint: `{ method, origin, path, from: 'browser' | 'server' }`. Key: `{ slot, credentialId, origin }`. Data: a rule as in `runScope.ts` (`schemaId`, `folderId`, `ids`, `fields`). Run: `{ actionId }`.
- **Exact.** A row allows its item and nothing else. There is no wildcard host and no parent permission. `path` ends in `*` only where the step has a computed part after a literal prefix.
- **Lookup.** The run path reads one row by its id. No new index is expected; confirm with `explain` before building, as the repository's index rules require.
- **Not bound to a program hash.** Changed content is already stopped by the approval of content (`contentApproval.ts`, 409 `review_needed`). An app that asks for a new item has no row for it, so the person is asked about that item only.
- **Withdrawal.** Unticking deletes the row; the next step that needs it is refused. Deleting the app removes the rows with it, as for agreements. Forks and copies carry no rows.
- **Nobody else reads them.** Generic reads refuse the kind, and exports leave it out, as today.

## C. The permissions table

Every tick box of the prompt is a row of `table`, in a new column `prompt`. Rows start unticked. No row implies another.

| `key` | Title | Item | Milestone |
| --- | --- | --- | --- |
| `app.request.server` | Call an address from Thingtime's server | Endpoint | M1 |
| `app.key.use` | Use one of your saved keys | Key | M1 |
| `app.request.browser` | Call an address from your browser | Endpoint | M4 |
| `app.key.read` | Let the app's page read a saved key | Key | M4 |
| `app.data.read` | Read your Things | Data rule | M5 |
| `app.data.write` | Add and change your Things | Data rule | M5 |
| `app.data.delete` | Delete your Things | Data rule | M5 |
| `app.actions.run` | Run an Action | Action | M5 |
| `app.page-load` | Load the owner's rows when the page opens | App | M5, today's `page-load` agreement |
| `app.data-folder` | Keep your data for this app in a private folder | App | M5, today's `app-data` agreement |

- These rows have no `token` and no `app` column. A token or a connected app cannot hold them (section G).
- The run path takes the permission id from a type derived from the table, as the route guards do, so a step cannot be checked against an id that nobody can tick.
- `permissions.test.ts` gains: the prompt offers exactly the `prompt` column; every id that the step checks is in the column; every row of the column gates a code path. A row lands in the same pull request as its check, because the test fails for a row that gates nothing.

## D. The prompt

- **When.** The first time a person opens an app that asks for something they have not decided. It lists only undecided items. "Not now" opens the app with those parts off; a control that needs one says which tick is missing and opens the same sheet.
- **Where later.** One row in the app's menu, "What this app can do", opens the same sheet with every item and its state.
- **Layout.** One sheet, Quiet surfaces: a small label per group (Addresses, Keys, Your data, Actions), one row per item with a tick box, one primary button. No box inside the sheet, no radio buttons.
- **Words per group.** Each group has one plain sentence about what ticking means. For addresses: "The app can send what you type and what it can read to this address." For a browser address: "The service sees your internet address." For a key: "Thingtime adds this key to the request. The app cannot read it." For reading a key: "Every part of this app can then read the key, and so can any address the app may call."
- **Presets.** "Tick all" and "Untick all" are shortcuts; each box stays editable.
- **One writer.** Ticks are saved only by a press of the signed-in person. No Action, token, connected app, agent or page can save one. `/api/v1/things/app-permissions` joins the decisions that an Action cannot send (`refusedActionRequest`, `schemas/browserActions.ts:24-30`).

## E. The request step

**Decision: `http.request` gains a second form.** A step has exactly one of `path` (Thingtime's own API, unchanged) or `url` (an outside address).

```
{ op: 'http.request', method, url: 'https://api.example.com/v1/search',
  query?, headers?, body?, key?: { slot, in: 'header' | 'query', name, prefix? },
  from?: 'browser' | 'server', expect?: 'json' | 'text', onError?: 'continue' }
```

- **Address.** HTTPS on port 443. The origin is literal text. The path is literal up to the first computed part. Query values, header values and the body may be computed from the step scope and are encoded by the runtime.
- **What the grant covers.** Method, origin and the literal path prefix. A step whose resolved address leaves its own declared prefix is refused.
- **Headers.** The author names them. The runtime refuses `host`, `cookie`, `content-length`, `connection`, `transfer-encoding`, every `proxy-*`, `x-forwarded-*` and `x-thingtime-*`. `authorization` is allowed only through `key`.
- **Answer in the scope.** `{ status, ok, contentType, body }`. With `onError: 'continue'` a refused or failed request is recorded as `{ failed: true, status, error }`, as for a Thingtime request today.
- **Static check at save time.** The registry accepts the `url` form only with a literal origin and rejects it where an Action declares a run kind that refuses it (section G).

**On the server (M1).**

- A shared function carries the transport rules of `net:8-40` and nothing of Lopu's own choices: public addresses only, checked after the name is resolved, the checked address used for the connection, no redirect, no cookie, no Thingtime header. `lopuNetworkRequest` then calls the shared function with its own limits, and its behaviour does not change.
- Size and time come from the Action's own limits (`registry:1685-1697`) and the 285 seconds of a run. These are real constraints of the host and are named as such. There is no extra product cap.
- Before each outside step the run checks: an account session, the approval of content, and the grant row for this person, app, permission and endpoint.
- Rate limit `actions.request`, by `user:<id>` and by `user:<id>:origin:<host>`. Defaults are set after measuring; a provider's own limit is the provider's and is reported in its words.
- The run record keeps method, origin, path and status. It never keeps a key, a header value or a body.

**In the browser (M4).**

- The main document keeps its fixed `connect-src`. A request frame with an opaque origin and its own policy (`connect-src https:`, nothing else) sends the request, built like `platformRuntimeCsp` in `remix/scripts/csp.mjs`. It has no cookie, no storage and no access to the page.
- Only Thingtime's runtime can ask the frame, because a saved page holds no script (`registry:1567-1569`). The runtime checks the grant before it asks. The frame sends with `credentials: 'omit'`, `redirect: 'error'` and no referrer.
- **When the browser is refused.** A step without `from` runs where its Action runs. If the browser's request fails before an answer arrives, which is how a CORS refusal looks, the runtime sends the step to the server: `POST /api/v1/actions/request` with the Action id, the step and the scope values it needs. The server rebuilds the request from the saved, approved step, checks `app.request.server` for it, and sends it. It never takes an address from the browser. New feature `api.actions-request` 1.0.0.
- A step with a `key` always goes to the server, unless the person ticked `app.key.read` for that key.
- `from: 'server'` or `from: 'browser'` pins a step; a pinned browser step does not fall back.

**Pacing.** `each` gains an optional `intervalMs`, so a loop stays inside a provider's public rate. The wait counts against the run's time. A list that needs longer than one run is paged by the app, with a cursor in its own data.

## F. Keys

- **Slots, not ids.** A step names a slot, such as `geoapify`. The prompt shows the slot with the app's title for it, and the person picks which of their Vault entries fills it. The grant row binds slot, entry and origin. An app copied to another account therefore works without editing ids.
- **One key, one origin.** A key is sent only to the origin in its grant row. A second origin is a second tick.
- **Use (M1).** The server reads the entry with `revealUserVaultValue` for its owner and puts it into the header or query that the step names. The value never enters the step scope, the answer, the run record or a log.
- **Read in the page (M4).** `app.key.read`, off by default, only for the person's own key, ticked with a fresh password or passkey as `/api/v1/vault/reveal` requires today. It exists for keys that a browser library must hold, such as a map's public token.
- **Shared by an author (M6).** The owner of a key ticks, on the key, "People who use this app may have Thingtime send this key to <origin>". It is a protected row owned by the key's owner. The key is only ever added by the server, is never readable by a visitor, and is counted per visitor. The visitor's prompt says "Uses a key that @author provides". Removing the tick stops the next request.

## G. Who may trigger an outside request

| Run | M1 to M6 | M7 |
| --- | --- | --- |
| The Action's owner, signed in, in an app they approved | Allowed with the grant | Same |
| A visitor's shared read-only run | Refused | Allowed as the visitor, with the visitor's grants |
| A delegated run (the owner's authority) | Refused | Refused |
| An app data run | Refused | Allowed as the visitor; see the condition below |
| A token or a connected app | Refused | Refused; question 5 |
| A signed-out visitor | Refused | Refused; question 6 |

- The existing lists stay as they are and a test pins each: the shared read-only ops (`sharedCompositionCore.ts:92-93`), the refused ops of a delegated run, `CONFINED_ACTION_OPS` (`registry:6507`).
- A delegated run never sends an outside request, because it would carry the owner's data out under a visitor's press.
- **Condition for M7.** A visitor's run of another author's app may send out only what that run can read. For an app data run this depends on the output confinement decision of the run grants plan (M5b and question 7 there). M7 does not start before that decision.

## H. Providers as saved Things

- **The solver takes a table (M2).** `optimize` accepts `costs: { seconds, meters }`, two square tables in the order of the places. They are validated (square, finite, not negative, one row per place) and counted against the run's memory guard. With a table the local solver is used for every size, and the answer carries no provider. `costSource: 'road' | 'straight'` stays.
- **Kept from #2025 (M2).** The house number in a match and the straight-line answer marked as storable. Both are general. The `provider` input and `api/utils/maps/providers/` are dropped.
- **Routes (M3).** Photon, Geoapify and openrouteservice become the owner's private saved Actions with the request step, and the page gets "Where map data comes from". These are saved Things in the owner's account, not source, and are delivered and verified separately from the framework.
- **`lookup` (M8).** Google geocoding is rebuilt as a saved Action. `lookup` and `ACTION_LOOKUP_PROVIDERS` are marked deprecated, keep working for saved Actions that use them, and are removed only after a count on the live database shows none left.
- **A missing general function** in `compute` is added as a general function with a test. No adapter for one provider's answer enters the code.

## I. Milestones

Every pull request also updates `docs/apiDocs.ts`, the pinned versions in `docs/apiCapabilities.test.ts`, the feature maps, `TESTING.md`, the Builder guide (`docs/builderGuide.ts`, `docs/templateSchema.ts`) and the MCP and Lopu hints. Versions are today's plus one MINOR unless stated; take the next free number at merge.

### M1. Grants, the prompt, and the request step on the server

For the Action's owner, in their own app.

- Pull request A: the shared transport function, with `lopuNetworkRequest` moved onto it. No behaviour changes.
- Pull request B: the `app-grant` family, `/api/v1/things/app-permissions`, the rows `app.request.server` and `app.key.use`, the prompt, the `url` form of `http.request` on the server, key slots, `each.intervalMs`, the rate limit.

**Versions:** new `api.things-app-permissions` 1.0.0; MINOR for `api.actions-run` and `api.webpages-resolve`.
**Tests:** a step without a grant is refused and sends nothing; a grant for one path does not cover its neighbour or another method; a private, loopback or link-local answer from DNS is refused, also when the name changes its answer between check and connect; a redirect is refused; no cookie and no Thingtime header leaves; a key reaches only its origin and appears in no answer, record or log; an edited Action stops with 409 until approved; unticking stops the next step; every other run kind in section G is refused through the real API; the permissions-table tests of section C; the prompt at 360, 768, 1280 and 1440 px, light and dark.
**Stop if:** any request leaves without a row; a key can be read back by any path; an existing Action, token or agreement behaves differently; the table test has to be loosened.

### M2. The solver takes a table

`costs` on `optimize`, the house number and the storable straight-line answer. MINOR for `api.maps`.
**Tests:** a table gives the same plan as the same costs fetched inside; a malformed table is refused with its reason; no provider is called when a table is given.
**Stop if:** an answer with a caller's table can be mistaken for a provider's answer.

### M3. Routes on saved Actions

The owner's private Actions and page pass, on a test stack first, then staging and live. Needs M1 and M2 live.
**Acceptance:** one address lookup and one route on each provider with the owner's own data, compared with the provider's own site; the prompt shown once; a saved location and a saved road line survive a reload.

### M4. The request step in the browser

The request frame and its policy, `app.request.browser`, `POST /api/v1/actions/request`, `from`, and `app.key.read`.
**Versions:** new `api.actions-request` 1.0.0; MINOR for `api.actions-run`.
**Tests:** the frame cannot read a cookie, storage or the page; the main document's `connect-src` is unchanged; a refused browser request reaches the server only with `app.request.server` ticked, and the server ignores an address sent by the browser; a pinned step does not fall back; a key goes to the browser only with `app.key.read`; real browsers against a test server with and without CORS.
**Stop if:** the frame can reach anything of the signed-in session, or author content can ask the frame.

### M5. Data, paths and running, in the same prompt

The rows `app.data.*` and `app.actions.run`, enforced with the scope hooks of the run grants plan (section D there). `page-load` and `app-data` agreements are shown in the same sheet; their rows and meaning do not change.
**Default for an app the person made themselves:** its data rows are shown ticked, because it has that access today, and unticking narrows it. For another person's app everything starts unticked (question 1).
**Tests:** an unticked rule refuses that read or write at the API; rules do not widen each other; existing apps behave as before with no ticks changed.
**Stop if:** an existing app loses access without a press, or gains any.

### M6. Keys that an author shares with an app

Section F, last item. **Tests:** a visitor cannot read the key by any path; the count is per visitor; removing the tick stops the next request; the author's other keys are out of reach.
**Stop if:** a shared key can leave to an origin other than the one ticked.

### M7. Visitors of another author's app

Section G, last column. Its own note and security review first, after the output confinement decision.

### M8. Retire the provider list

Section H, `lookup`.

### Metrics

Zero differences for Actions without an outside step. Every refusal is tested at the API, not only in the page. Added time of the grant check on a run, reported from the M1 tests; a target is set after measuring. No new index.

## J. Threats

| Threat | Defence |
| --- | --- |
| A request to a private or local address | Public addresses only, checked after the name is resolved, and the checked address is the one connected to |
| A redirect to another host | Refused |
| The person's Thingtime session leaves with a request | The server sends no cookie or token; the frame has an opaque origin and omits credentials |
| An app sends a key to another address | One key, one origin, in the grant row |
| Page code reads a key | The server adds it; reading is a separate tick with fresh verification |
| An author changes an Action after the tick | Approval of content stops the run until the person approves |
| An author adds an address | No row for it; the person is asked about that item only |
| A visitor's press carries the owner's data out | A delegated run never sends an outside request |
| An app for other people sends out what a visitor typed | Refused until M7; then the prompt says so, and the run grants plan's confinement applies |
| A token or connected app gains outside reach | The rows have no `token` or `app` column, and the run path refuses a credential |
| A program ticks its own boxes | Only a press of the signed-in person saves a tick; no Action can send that request |
| The server used as an open relay | A request is rebuilt from a saved, approved step; an address is never taken from a caller |
| A loop floods a provider | Rate limit per person and origin, `each.intervalMs`, the run's time and work guards |

## K. Questions for the owner

Each has a default that is built if there is no answer. None of them blocks M1 to M3.

1. **Should your own apps ask before they use your data?** Today an app you made uses all of your data. *Ticked to start:* nothing breaks, and you can untick. *Unticked to start:* safer, but every app you have stops until you tick.
   Recommendation: ticked for apps you made, unticked for other people's. **Default: that.** Addresses and keys always start unticked, also in your own apps, because they are new reach.
2. **When should the prompt appear?** *On first open, as a sheet:* you decide before anything runs. *At the first press that needs it:* fewer interruptions, but a page that loads data on open stays empty until you press.
   Recommendation: on first open, only for what is undecided, with "Not now". **Default: that.**
3. **May an author share a key with everyone who uses their app?** *Yes, with a tick per key, app and address:* visitors need no key of their own; the author pays for their use. *No:* every person brings their own key.
   Recommendation: yes, as written in section F. **Default: yes, built in M6.**
4. **May an app's page read a key?** Needed for a map's public token. *Yes, with its own tick and your password or passkey:* works, and the sheet warns that every part of the app can read it. *No:* such libraries cannot use your keys.
   Recommendation: yes, off by default. **Default: that, built in M4.**
5. **May a token or a connected app run an Action that calls outside?** Today's tokens were approved to act inside Thingtime. *No:* only you, signed in. *Yes, with a new separate tick:* agents can use such Actions.
   Recommendation: no for now. **Default: no.** It can be added later without changing existing tokens.
6. **May a signed-out visitor's page call outside?** *No:* nobody is there to tick. *Yes, asked each visit:* public pages can search a map without an account.
   Recommendation: no until M7 is decided. **Default: no.**
7. **Should a redirect to the same host be followed?** *No:* simplest and safest; the author writes the final address. *Yes, same host only:* fewer surprises with some services.
   Recommendation: no. **Default: no.**

## Index lines

`PLAN/README.md`: `[App permissions and outside requests](app-permissions-and-outside-requests.md) — one request step for outside addresses on client and server, a prompt with tick boxes per address, key, data rule and Action, and providers as saved Actions instead of server code (proposed, 2027-01-02).`
