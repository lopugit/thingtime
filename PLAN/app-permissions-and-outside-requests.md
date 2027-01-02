# App permissions and outside requests

Status: proposed, 2 January 2027. Nothing is built. Lead Engineer 2 read it on 2 January 2027; its nine changes are in. Lead Engineer 1 read it at `4751585125` on 2 January 2027; its sixteen findings are in. The owner approved the plan on 2 January 2027, with the default answers of section K. Later the same day he asked that Actions run saved code and that the route solver become a saved Action: section L, and the changed sections H and I, are proposed and not yet read by the Lead Engineers or approved. Evidence and the owner's words: [note](../NOTES/app-permissions-and-outside-requests-2027-01-02.md) and, for saved code, [note](../NOTES/actions-run-saved-code-2027-01-02.md). Checklist: [59](../TODO/claude-todo/59-app-permissions-and-outside-requests.md).
It builds on [Run grants, per-item sharing and roles](run-grants-and-item-sharing.md) and changes nothing in it.
Line numbers were read at `89aca78b5e`; check them again before building. Paths are under `remix/app/`, and these short names are used:
`registry` = `schemas/registry.ts`, `execute` = `api/utils/actions/execute.ts`, `consent` = `api/utils/things/appConsent.ts`, `table` = `api/utils/auth/permissions.ts`, `net` = `api/utils/lopu/network.server.ts`.

**Outcome.** An app author adds an outside service by saving Actions, with no change to Thingtime's code. A person sees what an app asks for the first time they open it, ticks what they allow, and can change it later. The same request step runs in the browser and on the server. A key stays in the Vault and is used only for the app and the address its owner allowed. An Action can hold code of its author, which runs apart from the server, limited by time and resources and reached only through the same permissions.

**Non-goals.** No author code inside the server process. No module for one purpose and no provider list in code. No limit on the number or complexity of steps. No change to what existing tokens, connected apps, audiences, run grants or agreements mean. No request from the server to a private network address. No second permissions list.

**Both Lead Engineer chats read this plan before any code lands.** Each milestone is its own pull request with its own security review.

## A. What an app asks for

The server works out what an app asks for. The page never supplies it.

- **App root.** `appRootOf` (`consent:36-39`): the top-level folder when it is a Builder app, otherwise the page itself.
- **Which root a run uses.** The app of the opened page, or the app of the Action when there is no page. Child runs keep that root. A caller names the page, so the name is only a claim: the server derives the root from it and then refuses an Action that is not in that root's own computed list. An Action saved in another app and used on this page is therefore ticked and checked under this page's app.
- **Sources.** The stored dependencies of the root's pages (`resolveCompositionFromRoot`) and the Actions inside the app folder. Both are needed, as in section C of the run grants plan.
- **What is read from each Action.** Its outside request steps (method, origin, literal path prefix, where it may run), the key slots those steps name, the data rules it declares, and the Action itself as something to run.
- **The list is a projection, not a saved Thing.** It is computed from saved content, so it cannot drift from what runs. An author who changes an Action changes the list.

`GET /api/v1/things/app-permissions?root=<id>` returns the list, the person's current ticks and a revision. `POST` the same path with `{ root, expectedRevision, changes }` applies ticks in one transaction; a stale revision changes nothing and answers 409. Account sessions only: the route itself refuses a token, another origin and a request that a program sent (`writtenByProgram()`), because the list of decisions an Action cannot send is checked only in the browser runtime. New feature `api.things-app-permissions` 1.0.0.

## B. Grants

**Decision: one protected row per ticked item, owned by the person who ticks.** It reuses kind `acl-entry`, as agreements do (`consent:41-44`), with a new family `app-grant`.

```
shareId: acl-entry:<len>:<rootId>:app-grant:<permission>:<sha256(item)>:<personId>
crystal: { family: 'app-grant', permission: <id from the table>, item: { … }, appOwnerId }
```

- **Item shapes.** Endpoint: `{ method, origin, path, from: 'browser' | 'server' }`. Key: `{ slot, origin }`, with the chosen `credentialId` in the crystal beside it. Data: a rule as in `runScope.ts` (`schemaId`, `folderId`, `ids`, `fields`). Run: `{ actionId }`.
- **One key per slot and origin.** The id of a key row hashes slot and origin only, which is all a run knows. When the person picks another Vault entry for the same slot and origin, the row is replaced, not added.
- **Exact.** A row allows its item and nothing else. There is no wildcard host and no parent permission. `path` ends in `*` only where the step has a computed part after a literal prefix.
- **Lookup.** The run path reads one row by its id and also matches owner, kind, family and `appOwnerId`, as `consentRow` does. An id alone is not proof. No new index is expected; confirm with `explain` before building, as the repository's index rules require.
- **Not bound to a program hash.** A grant covers an address, not what is sent to it. What is sent is covered by an approval, and the rule for an outside step is stricter than for other steps: **the content must have been last saved or approved from an account session of the person who ticked.** This holds in the person's own app too. The approval row keeps a second hash for it, set only by a save from that session or by a press of Approve, and only the outside step checks it (`contentApproval.ts`; a refusal is 409 `review_needed`). Consequence: after an app's content arrives in any other way, its owner approves it once before its outside steps work. An app that asks for a new item has no row for it, so the person is asked about that item only.
- **Withdrawal.** Unticking deletes the row; the next step that needs it is refused. Deleting the app removes the rows with it, as for agreements. Forks and copies carry no rows. A page can move to another app, and a folder can stop being an app: withdrawal reuses what `setAppConsent` does (`consent:55-64`), so a later move cannot bring a withdrawn tick back into force. `accessRowsOf` lists `app-grant` beside `consent` by M7 at the latest.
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
| `app.code.run` | Run the app's own program | Action | C1, section L |
| `app.page-load` | Load the owner's rows when the page opens | App | M5, today's `page-load` agreement |
| `app.data-folder` | Keep your data for this app in a private folder | App | M5, today's `app-data` agreement |

- These rows have no `token` and no `app` column. A token or a connected app cannot hold them (section G).
- The run path takes the permission id from a type derived from the table, as the route guards do, so a step cannot be checked against an id that nobody can tick.
- `permissions.test.ts` gains: the prompt offers exactly the `prompt` column; every id that the step checks is in the column; every row of the column gates a code path. A row lands in the same pull request as its check, because the test fails for a row that gates nothing.

## D. The prompt

- **When.** The first time a person opens an app that asks for something they have not decided. It lists only undecided items. "Not now" opens the app with those parts off; a control that needs one says which tick is missing and opens the same sheet.
- **Where later.** One row in the app's menu, "What this app can do", opens the same sheet with every item and its state.
- **Layout.** One sheet, Quiet surfaces: a small label per group (Addresses, Keys, Your data, Actions), one row per item with a tick box, one primary button. No box inside the sheet, no radio buttons.
- **Words per group.** Each group has one plain sentence about what ticking means. For addresses: "The app can send what you type and what it can read to this address." For an address that the app loads from without a press: "This app can call it as soon as it opens." For a browser address: "The service sees your internet address." For a key: "Thingtime sends this key to <address>. Tick it only for the service the key belongs to." For reading a key: "Every part of this app can then read the key, and so can any address the app may call." A note beside it says that a key which its provider limits to one website does not work from the browser here, because the request frame sends no website address.
- **Presets.** "Tick all" and "Untick all" are shortcuts; each box stays editable. "Tick all" never ticks `app.key.read`, because that tick needs a fresh password or passkey for each key.
- **Drawn by Thingtime.** The sheet is drawn above the app by Thingtime itself, so nothing in the app can cover it, restyle it or press in it.
- **One writer.** Ticks are saved only by a press of the signed-in person. No Action, token, connected app, agent or page can save one. `/api/v1/things/app-permissions` joins the decisions that an Action cannot send (`refusedActionRequest`, `schemas/browserActions.ts:24-30`).

## E. The request step

**Decision: a new step, `web.request`.** `http.request` stays what it is: a call to Thingtime's own API. Every list and check that names `http.request` today means that, so a second form under the same name would be let in wherever a change was forgotten. One example on `main`: the page activation check accepts `http.request` with `GET` as a read, and an outside `GET` can carry data in its query. A new name is refused everywhere it is not listed. The Builder shows one "Request" step with two forms; only the stored name differs.

```
{ op: 'web.request', method, url: 'https://api.example.com/v1/search',
  query?, headers?, body?, key?: { slot, in: 'header' | 'query', name, prefix? },
  from?: 'browser' | 'server', expect?: 'json' | 'text', onError?: 'continue' }
```

- **Address.** HTTPS on port 443, no user info. Thingtime's own hosts (the site, its aliases and the deployment's own host) are refused, so the step cannot reach the API around the rules for `http.request` or start runs in a loop. The origin is literal text. The path is literal up to the first computed part. Query values, header values and the body may be computed from the step scope and are encoded by the runtime.
- **Computed path parts.** Each is one encoded segment: after decoding it holds no `/`, `?`, `#` and no dot segment. Otherwise the step is refused.
- **What the grant covers.** Method, the normalised origin and the literal path prefix. The prefix is checked on the normalised address, after the computed parts are in. A step whose address leaves its declared prefix is refused.
- **Headers.** Header names are literal, so the person can see what they allow; only values may be computed, and a value with a line break is refused. The runtime refuses `host`, `cookie`, `content-length`, `connection`, `keep-alive`, `transfer-encoding`, `te`, `trailer`, `upgrade`, `expect`, `accept-encoding` (the transport sets it), `origin`, `referer`, `forwarded`, `via`, `x-real-ip`, every `proxy-*`, `x-forwarded-*` and `x-thingtime-*`, and the method overrides `x-http-method-override`, `x-http-method` and `x-method-override`. `authorization` is allowed only through `key`. `GET` and `HEAD` have no body.
- **Answer in the scope.** `{ status, ok, contentType, body }`. With `onError: 'continue'` a refused or failed request is recorded as `{ failed: true, status, error }`, as for a Thingtime request today.
- **Static check at save time.** The registry accepts the step only with a literal origin and rejects it where an Action declares a run kind that refuses it (section G). It has its own capability entry and its own line in the effects summary; it does not reuse the `endpoints` entry of `http.request`, which names a Thingtime feature and version.

**On the server (M1).**

- A shared function carries the transport rules of `net:8-40` and nothing of Lopu's own choices: public addresses only, checked with `isPublicUnicastAddress` (`api/utils/network/publicAddress.ts`) after the name is resolved, the checked address used for the connection, no redirect unless the caller allows hops and each hop is checked again, no cookie, no Thingtime header. `lopuNetworkRequest` then calls the shared function with its own limits. The other helpers that send outbound requests move onto it later, one pull request each, because their inputs and results need their own review. The aim is one transport for outbound requests.
- Outside steps are refused while a custom database is selected, as delegated runs are.
- Size and time come from the Action's own limits (`registry:1685-1697`) and the 285 seconds of a run. These are real constraints of the host and are named as such. There is no extra product cap. The answer is read as a stream inside the Action's result limit, and it is counted against the run's memory guard while it streams, before it is parsed, because an Action's own limits can be unlimited. A compressed answer is accepted only with the same limits applied to the size after unpacking.
- **A key that comes back.** Some services repeat the request's address or headers in an answer or an error. The exact key value is removed from the answer's body and headers before the answer enters the step scope. This is best effort, which is why the prompt says where the key goes and does not promise that the app cannot read it.
- Before each outside step the run checks: an account session, the approval of content, and the grant row for this person, app, permission and endpoint.
- Rate limit `actions.request`, by `user:<id>` and by `user:<id>:origin:<host>`, with `failClosed: true`: when the limiter cannot answer, the step is refused. Defaults are set after measuring; a provider's own limit is the provider's and is reported in its words.
- **The run record.** A run record holds `inputs`, `result`, an error text and a trace. For a run with an outside step:
  - The trace entry of the step keeps method, origin, the literal path prefix and the status. It never keeps a computed path part, a query, a key, a header value or a body.
  - `inputs` stay as for every run: they are what the person sent, in the person's own record. A typed address is therefore in `inputs` and nowhere else.
  - `result` is left out, as for a run with `lookup` today, because a service's answer is not Thingtime's to keep.
  - Errors from the network have fixed wording. No address, query or key reaches the error text.
- **No automatic retry.** A run that reached an outside step is not retried by itself. After a lost answer to anything but `GET` or `HEAD`, the error says that the request may have been carried out. Retries that continue from a stored answer would need receipts (`things/requestReceipt.ts`), a mark on the step before it is sent, and a decision on where the answer is kept; that is not part of M1.

**In the browser (M4).**

- The main document keeps its fixed `connect-src`. A request frame sends the request. It is a document of its own, served with its own policy header (`connect-src https:`, nothing else) and `sandbox allow-scripts`, built like `platformRuntimeCsp` in `remix/scripts/csp.mjs`. It is not a `srcdoc` frame, which would inherit the main page's policy. It has an opaque origin, so it has no cookie, no storage and no access to the page.
- The frame accepts a message only from `window.parent` with the site's exact origin, and the runtime hands it one `MessageChannel` port, once. Other frames on the page cannot ask it. The runtime checks the grant before it asks. The frame sends with `credentials: 'omit'`, `redirect: 'error'` and no referrer.
- **What the browser cannot check.** A page cannot see which address a name resolves to. The runtime refuses literal private addresses and `.local` names. A public name that points at a device on the person's own network is not caught in the browser; that limit is stated in the Builder guide. The frame also sends `Origin: null`, so a key that its provider limits to one website does not work from it.
- **When the browser is refused.** A step without `from` runs where its Action runs. The runtime may send a step to the server with `POST /api/v1/actions/request`. New feature `api.actions-request` 1.0.0. Its rules:
  - The browser names the step by Action id, step position and the approved revision of the content, and sends the scope values the step needs. It never sends the step or an address. A revision that is not the approved one answers 409.
  - The server rebuilds the request from the saved, approved step, checks `app.request.server` for it, and adds a key only under the same grant rows as a server run.
  - Account session only. The route joins those an Action cannot send, and it counts against the same rate limits as a server run.
  - **By itself only for `GET` and `HEAD`.** A browser that blocks a cross-origin answer has often already sent the request, so sending a `POST` again from the server would do it twice. A page also cannot tell a refused preflight from a blocked answer or a host that is down. Every other method goes to the server only when the author wrote `from: 'server'`.
- A step with a `key` always goes to the server, unless the person ticked `app.key.read` for that key.
- `from: 'server'` or `from: 'browser'` pins a step; a pinned browser step never goes to the server.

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
| A run that starts by itself: page activation, or a Component source that loads on open or when an input changes | `GET` and `HEAD` only, with the grant; the prompt says "This app can call it as soon as it opens" | Same |
| A press on a control | Every method, with the grant | Same |
| An automatic retry of a run that reached an outside step | Refused; the person runs it again | Same |
| A scheduled or background run | Refused | Refused |
| A run that Lopu starts | Refused | Refused |
| An MCP run or a device run | Refused | Refused |
| A child run through `actions.invoke` or `each` | Allowed where its parent is allowed | Same |

- **Refused unless listed.** The run path names the kinds that may send an outside step. Every other kind, including one added later, is refused, and a test starts a run of an unlisted kind and expects the refusal.
- **Child runs.** A child keeps the root of its parent (section A), uses that root's grants for the same person, and inherits every refusal of its parent.
- **A method that can change something needs a press.** The server cannot tell a press from a load by what the browser says, so it does not try. It reads from the saved Component how the Action is used. An Action that a page uses for activation, or that a Component uses as a source, sends only `GET` and `HEAD` outside, whichever way the run started. Saving a page or Component that names an Action with another outside method as its activation or source is refused, and the run path checks the same thing again. A changing method therefore runs only from an Action that a control runs.

- **The code step** has its own table in section L. It sends nothing out, so it is not an outside request.
- The existing lists stay as they are and a test pins each: the shared read-only ops (`sharedCompositionCore.ts:92-93`), the refused ops of a delegated run, `CONFINED_ACTION_OPS` (`registry:6507`).
- A delegated run never sends an outside request, because it would carry the owner's data out under a visitor's press.
- **Condition for M7.** A visitor's run of another author's app may send out only what that run can read. For an app data run this depends on the output confinement decision of the run grants plan (M5b and question 7 there). M7 does not start before that decision.

## H. Providers and the solver as saved Things

- **The solver is a saved Action (M3).** The route solver leaves the server code and becomes an Action with a code step (section L). The built-in solver gets no new input: pull request #2034, which added a travel-time table to `optimize`, was closed unmerged, as #2025 was before it. Nothing is kept from either.
- **Routes (M3).** Photon, Geoapify and openrouteservice become the owner's private saved Actions with the request step. The solver becomes a saved Action that takes the stops and a travel-time table from any of them. The page gets "Where map data comes from". These are saved Things in the owner's account, not source, and are delivered and verified separately from the framework.
- **Sizes.** A travel-time table for 300 places is 1.3 MB of JSON. Before M3 starts, the Action input and result limits and the host's request limits are checked against the owner's real route sizes.
- **What leaves the code afterwards (M3b).** Listed in section L, "What is removed". The live solver stays until Routes runs on the saved one, so Routes never stops working.
- **`lookup` (M8).** Google geocoding is rebuilt as a saved Action. `lookup` and `ACTION_LOOKUP_PROVIDERS` are marked deprecated, keep working for saved Actions that use them, and are removed only after a count on the live database shows none left.
- **A missing general function** in `compute` is added as a general function with a test. No adapter for one provider's answer enters the code.

## I. Milestones

Every pull request also updates `docs/apiDocs.ts`, the pinned versions in `docs/apiCapabilities.test.ts`, the feature maps, `TESTING.md`, the Builder guide (`docs/builderGuide.ts`, `docs/templateSchema.ts`) and the MCP and Lopu hints. Versions are today's plus one MINOR unless stated; take the next free number at merge.

### M1. Grants, the prompt, and the request step on the server

For the Action's owner, in their own app.

- Pull request A: the shared transport function, with `lopuNetworkRequest` moved onto it.
- Pull requests A2 and later: the other outbound helpers, one each, so that there is one transport for outbound requests.
- Pull request B: the `app-grant` family, `/api/v1/things/app-permissions`, the rows `app.request.server` and `app.key.use`, the prompt, `web.request` on the server, key slots, `each.intervalMs`, the rate limit.

**Versions:** new `api.things-app-permissions` 1.0.0; MINOR for `api.actions-run` and `api.webpages-resolve`.
**Tests:** a step without a grant is refused and sends nothing; a grant for one path does not cover its neighbour or another method; a private, loopback or link-local answer from DNS is refused, also when the name changes its answer between check and connect; a redirect is refused; no cookie and no Thingtime header leaves; user info, another port, and a computed path part with `/`, `?`, `#` or a dot segment are refused, and the prefix is checked after normalising; a key reaches only its origin and appears in no record or log; a service that echoes the request returns an answer without the key; the run record holds no query, no key, no answer and no `result`, its trace holds no computed path part, and a network error has fixed wording; a compressed answer larger than the limit after unpacking is refused; an Action whose content was not last saved or approved from the person's own session sends nothing outside, also in their own app; an Action used as a source or for activation sends only `GET` and `HEAD`, a save that names one with another outside method as a source is refused, and the run path refuses it too; an Action saved in another app runs under the opened page's app when that app's list holds it, and is refused when the caller names a page whose list does not; a key row is found by slot and origin and a second key replaces the first; a row with the right id and a wrong owner, kind, family or `appOwnerId` is refused; Thingtime's own hosts, a computed header name, a method override header, a line break in a value and a body on `GET` are refused; the step is refused while a custom database is selected and when the rate limiter cannot answer; an answer larger than the memory guard stops while it streams; a run that reached an outside step is not retried by itself, and a lost answer to a `POST` says that it may have been carried out; `/things/app-permissions` refuses a token, another origin and a request sent by a program; unticking stops the next step; every other run kind in section G is refused through the real API, and so is a kind that the list does not name; every list that names `http.request` today is pinned and does not accept `web.request`; the permissions-table tests of section C; the prompt at 360, 768, 1280 and 1440 px, light and dark.
**Stop if:** any request leaves without a row; a key can be read back by any path; an existing Action, token or agreement behaves differently; the table test has to be loosened.

### M2. The code step

Replaces "The solver takes a table". Its parts C0 to C4 are in section L.

### M3. Routes on saved Actions

The owner's private Actions (the three providers and the solver) and the page pass, on a test stack first, then staging and live. Needs M1 and C1 live.
**Acceptance:** one address lookup and one route on each provider with the owner's own data, compared with the provider's own site; the saved solver gives the same plan as the built-in one on the owner's real routes; the prompt shown once; a saved location and a saved road line survive a reload.

### M3b. Remove the built-in solver

After M3 is verified on the live page: the removals of section L. MAJOR for `api.maps`.
**Stop if:** a count on the live database or the request logs shows another caller of `optimize`.

### M4. The request step in the browser

The owner asked for requests from the client in his own words. M4 is part of the delivery and not optional; it comes after M1 because the server step is the safer one to build first.

The request frame as a document of its own with its policy header, `app.request.browser`, `POST /api/v1/actions/request`, `from`, and `app.key.read`.
**Versions:** new `api.actions-request` 1.0.0; MINOR for `api.actions-run`.
**Tests:** the frame cannot read a cookie, storage or the page; the main document's `connect-src` is unchanged; a refused `GET` reaches the server only with `app.request.server` ticked; a refused `POST` without `from: 'server'` is not sent by the server; the frame ignores a message from another frame and from another origin; literal private addresses and `.local` names are refused in the browser; the route refuses a step sent by the browser, a revision that is not the approved one (409), a token and an Action as caller; a pinned step does not fall back; "Tick all" leaves `app.key.read` unticked; a key goes to the browser only with `app.key.read`; real browsers against a test server with and without CORS.
**Stop if:** the frame can reach anything of the signed-in session, or author content can ask the frame.

### M5. Data, paths and running, in the same prompt

The rows `app.data.*` and `app.actions.run`, enforced with the scope hooks of the run grants plan (section D there). `page-load` and `app-data` agreements are shown in the same sheet; their rows and meaning do not change.
**Default for an app the person made themselves:** its data rows are shown ticked, because it has that access today, and unticking narrows it. For another person's app everything starts unticked (question 1).
**Tests:** an unticked rule refuses that read or write at the API; rules do not widen each other; existing apps behave as before with no ticks changed.
**Stop if:** an existing app loses access without a press, or gains any.

### M6. Keys that an author shares with an app

Section F, last item. The author sets and sees a budget for the key, per visitor and in total, because the author pays for its use. **Tests:** a visitor cannot read the key by any path; the count is per visitor; a spent budget stops the next request and tells the author; removing the tick stops the next request; the author's other keys are out of reach.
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
| A request from the server to a private or local address | Public addresses only, checked after the name is resolved, and the checked address is the one connected to |
| A request from the browser to the person's own network | Literal private addresses and `.local` names are refused; the remaining limit is stated in the guide |
| Another frame asks the request frame | Messages only from the parent with the exact origin, over one port handed once |
| A redirect to another host | Refused |
| The person's Thingtime session leaves with a request | The server sends no cookie or token; the frame has an opaque origin and omits credentials |
| An app sends a key to another address | One key, one origin, in the grant row |
| Page code reads a key | The server adds it; reading is a separate tick with fresh verification, which "Tick all" never sets |
| An author, a collaborator, a token or an agent changes an Action after the tick | An outside step needs content last saved or approved from the person's own session |
| A caller names another app's page to borrow its ticks | The Action must be in that root's own computed list |
| The step calls Thingtime's own API | Thingtime's own hosts are refused |
| A header turns an allowed method into another | Method override headers are refused; header names are literal |
| A service echoes the key back | The exact value is removed from the answer before it enters the step scope; the prompt names where the key goes |
| An outside call under the name of an own-API call | A separate step name; lists that name `http.request` are pinned |
| A changing request sent twice | The server sends by itself only `GET` and `HEAD`; a run that reached an outside step is never retried by itself |
| A run kind nobody thought of | Refused unless listed, with a test |
| A changing request sent without a press | An Action used as a source or for activation sends only `GET` and `HEAD`, by how the saved Component uses it |
| An author adds an address | No row for it; the person is asked about that item only |
| A visitor's press carries the owner's data out | A delegated run never sends an outside request |
| An app for other people sends out what a visitor typed | Refused until M7; then the prompt says so, and the run grants plan's confinement applies |
| A token or connected app gains outside reach | The rows have no `token` or `app` column, and the run path refuses a credential |
| A program ticks its own boxes | Only a press of the signed-in person saves a tick; no Action can send that request |
| The server used as an open relay | A request is rebuilt from a saved, approved step; an address is never taken from a caller |
| A loop floods a provider | Rate limit per person and origin, `each.intervalMs`, the run's time and work guards |

## K. Questions for the owner

Each has a default that is built if there is no answer. Questions 1 to 7 do not block M1. Question 8 blocks C0.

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
8. **May I deploy one small Worker to your Cloudflare account to test where saved code runs?** The test needs the paid Workers plan ($5 a month) if the account is not on it already. *Yes:* the real limits are measured before anything is built on them. *No:* the same test runs in Vercel Sandbox, which needs a run on your Vercel project and no purchase; it starts slower.
   Recommendation: yes. **No default: C0 waits for your answer.**
9. **How long may a program run?** *5 minutes of CPU for one call and 1 hour in total:* a solver for thousands of stops fits; nothing runs for a day. *Less:* cheaper if a program goes wrong. *More:* only for a job that needs it, set on that Action.
   Recommendation: 5 minutes and 1 hour, and each Action may set less. **Default: that.**
10. **May a signed-out visitor's page run an app's program in their browser?** It uses only their device and reaches nothing. *Yes:* public calculators and games work without an account. *No:* only signed-in people, who can tick.
   Recommendation: no until question 6 is decided, then the same answer. **Default: no.**
11. **Should the counts go from every Action at once?** Today an Action may be limited by a number of steps, child runs and call depth. *All at once, in one pull request:* one rule everywhere. *Only when each is touched:* smaller changes, but two rules for a while.
   Recommendation: all at once (C4). **Default: that.**

## L. The code step

**Decision: a new step, `code.run`, that runs code saved in the Action in a runtime of its own.** The code gets one input and returns one value. It reaches nothing else.

```
{ op: 'code.run',
  code: 'export default function (input, run) { … return value }',
  input?: <a value from the step scope>,
  on?: 'browser' | 'server' }
```

- **The code** is an ECMAScript module whose default export is a function. It is text in the saved Action, like every other part of a step. The input and the answer are JSON values.
- **No host objects.** The code has the language and nothing more: no request, no Thing, no key, no file, no environment. An Action that needs data, an outside address or a key uses the existing steps before or after the code step, under the grants of sections B to G. So the code never sees a key, and it sends nothing out.
- **Reuse.** Another Action uses the program through `actions.invoke`. There is no second kind of saved Thing for code.

### Where it runs on the server

**Decision: in a V8 isolate that Cloudflare starts for the run, loaded from the saved text (Worker Loader), behind one small Worker of Thingtime's.** Evidence is in the note; in short:

| Place | Heavy plan, 30 / 120 / 300 stops | Isolation | What it needs |
| --- | --- | --- | --- |
| Node worker thread (today's built-in solver) | 0.9 / 1.2 / 1.4 s | None for author code | Nothing; not a place for saved code |
| **Cloudflare isolate, code from a string** | **0.7 / 1.0 / 1.3 s** | Its own isolate, no network, no bindings | Workers Paid and one deployed Worker; limits not yet measured on the platform |
| Vercel Sandbox (microVM) | Not measured; full V8 speed by design | Its own kernel; network off with `deny-all` | An SDK call; start time not confirmed; 10 at once on Hobby |
| QuickJS as WebAssembly inside the server | 21.6 / 26.3 / 31.4 s | WebAssembly memory inside the server process | An npm package that its author calls not audited |

- **Why this place.** It runs the real solver at today's speed with the same answers, starts in 10 to 27 ms in the local test, ends a run by CPU time in the platform, and costs about $0.00003 for a heavy 300-stop plan (1.5 CPU-seconds at $0.02 per million CPU-milliseconds). The project already deploys Workers.
- **Why not an engine inside the server.** QuickJS was 22 to 39 times slower on the real solver and gave worse plans when the solver's own clock stopped it. It also runs inside the server process, which the isolation rule below excludes as the only boundary.
- **Vercel Sandbox is the second place.** The server calls the runtime through one function, `runSavedCode({ code, input, state, limits })`, so the place can change without changing the step. If C0 fails on Cloudflare, the same test is made with the Sandbox.
- **The Worker** (`cloudflare/code`) has the loader binding and nothing else: no database, no key, no account data. For each call it loads the code with an empty `env`, `globalOutbound: null` and `limits: { cpuMs }`, under an id that is the hash of the code. It answers with the value, or a pause state, or an error with its line, and the CPU time used.
- **The call** from the server is HTTPS through the shared transport of M1, signed with a secret of its own from the vault and a time stamp, as the scheduler's calls are. The Worker refuses a call without a valid signature.
- **Local development and CI** run the same Worker under local `workerd`, which the Cloudflare packages of this repository already use. There is no second engine for tests.

### Isolation

- Author code never runs in the server process: no `node:vm`, no `eval` or `new Function`, no worker thread, no engine inside the process as the boundary.
- The loaded code has no network and no binding. A test loads code that calls `fetch`, reads `env` and imports a module, and expects each to fail.
- The Worker that loads it holds nothing worth taking. A fault in the isolate boundary therefore reaches the inputs of runs in flight at most, never a database or a key.
- One run's isolate is not reused for another person's run with different code, because the id is the hash of the code. Inputs are passed for each call and kept nowhere.

### Permissions

- **Running an app's program is the row `app.code.run`** of the permissions table, item Run `{ actionId }`, in the `prompt` column, with no `token` and no `app` column. Sentence in the prompt: "The app can run its own program for you. The program gets only what the app hands it. It cannot reach the internet or your account."
- **Content approval applies as for every step.** A program that somebody else changed does not run as you until you approve it.
- **Who may start it.**

| Run | C1 | Later |
| --- | --- | --- |
| The Action's owner, signed in, in an app they approved | Allowed with the tick | Same |
| A run that starts by itself, and a press | Allowed with the tick; the step sends nothing out | Same |
| A child run | Allowed where its parent is allowed | Same |
| In the browser, a signed-in person | From C2, with their tick | Same |
| A visitor's shared read-only run, an app data run | Refused | With M7, as the visitor and counted for the visitor |
| A delegated run, a token, a connected app, MCP, Lopu, a scheduled run, a signed-out visitor | Refused | Questions 5, 6 and 10 |

Refused unless listed, with a test that starts a run of an unlisted kind, as in section G.

### Limits

A program is limited by time, CPU and memory, and by the size of its answer where storage needs one. There is no count of steps, loops or complexity.

- **CPU for one call:** 5 minutes, the most the platform gives. An Action may set less (`limits.cpuMs`). The platform ends the call; the step then fails with "The program used its CPU time."
- **Memory:** 128 MB on the server, fixed by the platform and named as that. In the browser the device decides.
- **Answer size:** today's `maxResultBytes`. Input size: today's `maxInputBytes`. The 4.5 MB request limit of a Vercel Function does not apply to the step, because the server itself sends the input on to the Worker.
- **Total time for a run that pauses:** `limits.totalMs`, 1 hour by default (question 9).
- **The clock.** On the platform the clock stands still while code calculates, so a program cannot time itself. The Builder guide says: work in rounds by count, and pause (below) when a round is done.

**Ordinary Actions lose their counts (C4).** `maxOperations`, `maxChildActions`, the node budget of expressions and `maxDepth` stop limiting a run. A saved Action that sets one stays valid and the value is ignored; the tier fields `actionOperations`, `actionChildRuns` and `actionCallDepth` leave the tiers screen. What still bounds an ordinary run: its time (`timeoutMs`, and 285 seconds of the host), the memory guard, the hold that lets other requests have their turn, the refusal of an Action that calls itself, rate limits and storage allowances. If the builder finds that the refusal of recursion alone does not end every chain, `maxDepth` stays as a guard against a crash and the pull request says so.

### A run that needs longer

- The function gets a second argument, `run`. `run.state` is what an earlier call handed over, or nothing. `return run.pause(state)` ends this call and asks for another with that state.
- The host calls again in a new isolate until the function returns a value, or `limits.totalMs` is used up.
- Inside one Action run the calls follow each other. When the Action's own 285 seconds end first, the run is saved as "continuing", with the state in a protected Thing of the person, and the due-work scheduler starts the next part. The page shows the run as still working and reads its answer when it is done.
- The state is the program's own and is size-limited like an answer. It is deleted when the run ends.
- A program that never pauses and never returns is ended at its CPU limit. Nothing is saved for it.

### In the browser

- The same step runs in the browser when its Action runs there, or when it says `on: 'browser'`.
- A **code frame**: a document of its own, served with `sandbox allow-scripts` and a policy that allows no connection at all (`default-src 'none'`, its own script, `worker-src blob:`). It has an opaque origin: no cookie, no storage, no access to the page.
- The author's code runs only inside a Worker that the frame makes from the text. The frame's own script is Thingtime's. The frame accepts a message only from its parent with the site's exact origin, over one port handed once, as the request frame of M4 does.
- Time: the runtime ends the Worker with `terminate()` after the limit, measured as wall time, and says so. Memory: a browser gives no cap for one Worker; the plan says so and does not pretend.
- **The same code, not the same engine.** Both sides run the language as the standard defines it. A program that reads the clock, uses random numbers without a seed or depends on locale can answer differently; the guide says to pass a seed and dates as input.

### Editing in Builder

- The code is a field of the step in the Action editor: a monospace text area with line numbers, using the editor Builder already has for long text. No new editor package unless that one cannot show line numbers.
- **Errors by line.** The text is checked when it changes, inside the code frame, because the main page may not evaluate text. A syntax error shows its line and column beside the code. A run error carries `{ message, line, column }` in the author's own line numbers, on the server and in the browser.
- **Try it.** "Run with this input" runs the step alone with an input the author types, in the browser by default, and shows the answer, the time used and the line of an error.
- The run record keeps the hash of the code, where it ran, the CPU time and an error's line. It keeps no code and, as for every run, no more of the input and answer than today.

### What is removed

When Routes runs on the saved solver and that is verified on the live page (M3b):

- `api/utils/maps/routeOrder.ts`, `routeDays.ts`, `routeCalculation.ts`, `routePlanner.ts`, `routeWorker.ts`, `route.ts` and their tests; the `optimize` operation of `/api/v1/maps` with its documentation. The independent schedule fixtures become tests of the saved Action.
- Until then nothing is removed and `optimize` keeps working.

Later candidates, each its own decision and pull request, each only after its saved replacement is live: the Mapbox calls in `api/utils/maps/mapbox.ts` (address search, road tables and lines, the browser token), which become saved Actions with the request step and a key slot; `api/utils/actions/packs/astro` and `packs/pokeworld`; `lookup` (M8).

### Parts

Each is its own pull request with its own security review. Versions are today's plus one MINOR unless stated.

- **C0. The place, measured.** One Worker on the owner's Cloudflare account, with no data (question 8). It confirms: the loader is available on the account; `cpuMs` ends a run; how much memory one loaded Worker gets; the start time; that the clock stands still; the six test inputs give the answers of the note. **Stop if** the loader is not available or a limit is not enforced; then the same test with Vercel Sandbox. **Stop the step if** neither works.
- **C1. `code.run` on the server,** for the Action's owner in their own app: the Worker, `runSavedCode`, the step in the registry and the run path, `app.code.run` and its prompt sentence, the limits, errors by line, the run record. Needs M1 part B (grants and the prompt). New feature `api.actions-code` 1.0.0; MINOR for `api.actions-run`.
  **Tests:** the solver bundle gives the server solver's answers; code that calls `fetch`, reads `env` or imports is refused; a loop without end is ended at its limit and the step fails with its message; an answer over the size limit is refused; a run without the tick, of an unlisted kind, or of unapproved content is refused; an unsigned call to the Worker is refused; the run record holds the hash and no code.
- **C2. In the browser, and editing:** the code frame, the step in the browser runtime, the field with line numbers, errors by line, "Run with this input". MINOR for `api.webpages-resolve`.
  **Tests:** the frame has no connection and no access to the page; a message from another frame is ignored; a loop is ended; the same program gives the same answer on both sides for the six inputs.
- **C3. Pause and continue:** `run.pause`, `limits.totalMs`, the "continuing" run and the scheduler.
  **Tests:** a program that pauses three times returns its value; one that runs past the total is ended and its state deleted; a second person cannot read a state.
- **C4. No counts:** as under Limits. **Tests:** an Action with `maxOperations: 10` runs 1,000 steps; a run still ends by time and by the memory guard; an Action that calls itself is refused.

Order: M1 part B, C0, C1, then C2 and C4 in either order, then M3, C3 when a program needs it, M3b.

### Threats added by this section

| Threat | Answer |
| --- | --- |
| Saved code reads the server's memory, environment or keys | It never runs in the server process; its isolate has no binding and no network |
| Saved code sends data out | `globalOutbound: null`, tested; in the browser a policy that allows no connection |
| Saved code runs without end | CPU limit by the platform; `terminate()` in the browser; a total for runs that pause |
| Saved code uses a person's compute without their knowledge | `app.code.run` is ticked per Action; visitors' runs wait for M7 |
| Somebody else changes the program | Content approval, as for every step |
| The Worker is called by somebody else | A signed call with a time stamp; the Worker holds no data |
| A paused run's state is read or changed by another person | A protected Thing of the person, deleted at the end |
| The code frame is asked by another frame | Messages only from the parent with the exact origin, over one port |
| An answer differs between browser and server | The guide names the three causes; a test runs the six inputs on both sides |

## Index lines

`PLAN/README.md`: `[App permissions and outside requests](app-permissions-and-outside-requests.md) — one request step for outside addresses on client and server, a prompt with tick boxes per address, key, data rule and Action, providers as saved Actions instead of server code, and a code step that runs an Action's own program apart from the server (approved 2027-01-02; the code step proposed the same day).`
