# Run grants, per-item sharing and roles

Status: proposed, 2026-12-23. M1 is merged. M2 is built on `claude/run-grants-m2-reads` and waiting for review. M5 is built on `claude/app-data-folder-m5`, on top of M2, and waiting for review; M3, M4 and M6 are not built. Evidence: [app sharing](../NOTES/app-sharing-2026-12-22.md)
and [shared page viewer reads](../NOTES/shared-page-viewer-reads-2026-12-18.md). Checklist: [58](../TODO/claude-todo/58-run-grants-and-item-sharing.md).
Line numbers were read at `521700ea6e`; check them again before building. Paths are under `remix/app/`, and these short names are used:
`registry` = `schemas/registry.ts`, `relAcl` = `api/utils/things/relationalAcl.ts`, `things` = `api/utils/things/things.ts`,
`execute` = `api/utils/actions/execute.ts`, `comp` = `api/utils/actions/sharedComposition.ts`, `compCore` = `api/utils/actions/sharedCompositionCore.ts`.

**Outcome.** An owner ticks which people or roles may run one exact Action. The server runs it on the owner's Things, inside a scope the owner
approved, and records who ran it. Later, a visitor's own data goes to a private folder that the author cannot read.
**Non-goals.** No change to what existing audiences mean, no browser-runtime delegation, no signed-out delegated runs, no change to the owner's live board or Routes app.

## A. Grant model

**Decision: run is a third grant family, not a `/run` suffix.** Relational grants already have families: `GrantFamily = 'audience' | 'token'` (`relAcl:8`),
stored as protected `acl-entry` rows with `crystal.family`. Audience readers match only `audience` or a missing family (`relAcl:12`), so they never see a run row.

- Entry syntax in the `run` family: `tt:user/<username>` or `tt:group/<groupId>`. The family says "run"; the entry only names the subject. No suffix, no exclusions in M1.
- New root fields: `runAclGeneration`, `runAclRevision`, `runAclEntryCount`. Absent fields mean "nobody but the owner". There is no inline fallback value.
- Row id: `acl-entry:<len>:<thingId>:run:<generation>:<entry>`. `aclEntryPrefix` (`relAcl:59`) gets a family segment; audience and token ids stay the same.

Why not `tt:user/bob/run` in `acl`:

| | `/run` suffix in `acl` | `run` family (chosen) |
| --- | --- | --- |
| Old readers | Entry matches nobody (`registry:349`, `:370`), and saving is refused with 400 (`registry:284`) | Row is ignored |
| Old client saves a whole `acl` | Drops the run grant silently | `replaceRelationalAcl` deletes only its own family (`relAcl:159`) |
| Implies view | The base entry of a suffix grants view (`registry:188`) | Never touches view |
| Rank | Must be special-cased around `CAP_RANK` (`registry:338`) | Never enters the rank |
| Disclosure | `acl` is on the wire projection (`things:3091`) | Owner-only list |
| Post references | `combinedPostAudience` strips suffixes and grants read (`things:2624`) | Not involved |

**Functions that must stay unchanged** (a test pins each): `sanitizeAcl` (`registry:261`), `splitCapability` (`:349`), `CAP_RANK` (`:338`), `aclCapabilityFor` (`:420`),
`aclAllows` (`:440`), `candidateEntriesFor` (`relAcl:138`), `combinedPostAudience` (`things:2617`), `parseCustomAcl`/`composeCustomAcl` (`components/Feed/CustomAudienceModal.tsx:55`, `:93`), and the database rule in `api/utils/mongodb/aclWriteFence.ts:18`.

**Functions that must change.** Several use a two-way test, "token, otherwise audience", which would treat `run` as audience:

1. `GrantFamily`, `grantFields`, `grantFamilyMatch`, `aclEntryPrefix` (`relAcl:8-12`, `:59`): use one table keyed by family. An unknown family throws.
2. `replaceRelationalAcl` (`relAcl:155`): the run family writes no value field, no baseline, and no `aclWriteFenceAfter` (`:168-170`).
3. `mutateThingAclEntries` (`things:3170`): parse with a new `sanitizeRunEntries` (`:3172`); no content snapshot (`:3178`); start from an empty list, not `rootAcl` (`:3192`); skip `partitionAcl` (`:3197`).
   The `$set`/`$unset` at `:3229-3230` must not write `acl` or `aclWriteFenceAfter`, and must not unset `createdByTokenId`. That last mistake would change token access.
4. `listThingAclEntries` (`things:3251`): the baseline at `:3265` is empty for `run`.
5. Route `routes/api/v1/things/acl/_acl.ts:35` and `:46`: accept `run`, for a full account session only.
6. New `runGrantAllows(things, action, visitor, session?)`: point lookups on the unique row id for the username and each group, then a re-check of the root generation. Copy `tokenGrantAllows` (`relAcl:263`). No new index.

**Validation.** The Thing must be the owner's own Action. A group must exist and belong to the same owner, checked when granting and again at run time. Otherwise another account could add members to a group it owns and widen the grant.

**Existing Things.** No migration and no default rows. Deletion already removes every family's rows with the Thing (`things:5548`). Forks are created from an explicit field list with `acl: ['tt:user']`
(`api/utils/actions/forkComposition.ts:135`), so a copy carries no run grants. Exports already leave out `acl-entry` (`api/utils/backups/accountInventory.ts:83`).

## B. Roles

**Decision: a role is an existing group. No new kind.** A group is a protected Thing with an owner and a name, plus one `group-member` row per member (`api/utils/groups/groups.ts:10-27`). It is already addressed as `tt:group/<id>` (`registry:183`).
Changing members changes only member rows. The viewer's groups are resolved live and deleted groups lose authority at once (`api/utils/users/social.ts:238`).

- **Caps:** none on members or groups. The number 100 in `groups.ts:32` is a processing batch. The limits of 100 in `audienceSources` (`:294`, `:300`) only shorten suggestion lists. Nothing to remove.
- **Indexes:** none needed (`groups.ts:19`).
- **Done 23 December 2026: groups inside a role.** Before this, members could only be users, and M1 and M2 covered it by ticking several groups. M4 adds a member row whose target is another group of the same owner, expanded on read with a visited set so cycles end.
- **Missing: wording.** The picker says "Groups". It should say "Groups and roles", with an optional `crystal.description` on the group.
- **Rejected:** password vault grants have fixed Manager/Edit/View levels (`api/utils/passwords/vaults.ts`). Subspace `ROLE_RANK` is a fixed ranking (`api/utils/subspaces/subspaceCore.ts:547`). Neither is owner-defined, and both rank permissions.

## C. Per-item sharing of a parent

**Where the list comes from.** Three sources are needed. The composition traversal alone is not enough:

1. **Stored dependencies**, from `resolveCompositionFromRoot` (`comp:97`). It follows only literal ids in Components, Actions, schemas and data (`compCore:8`, `:18`).
2. **Folder children**, from `{ ownerId, folderId }`, already indexed (`api/utils/mongodb/collections.ts:1101`) and walked by `collectFolderTree` (`things:6539`). The new list pages direct children and opens subfolders on request.
3. **Things an Action finds by search**, such as the board's tasks. They are not literal references, so neither source shows them. They appear as a rule from the Action's scope ("All tasks in Board data"), with a count.

**An existing behaviour that the ticks cannot hide.** Sharing a page already exposes the same owner's private stored dependencies to everyone who can view the page (`comp:148-153`), including the Action's program (`comp:227`).
Those rows must say "Included because this page uses it", ticked and locked, and must not look private. Changing this would break shared pages, so an opt-in strict mode is question 3 in G.

**Read:** `GET /api/v1/things/share-items?root=<id>&cursor=` (owner session). Each item has: id, kind, name, source (`dependency`, `folder`, `scope`), the parent that uses it, `neededToRender`, `includedByRoot`, `canShare` with a reason (another owner's Thing is listed but cannot be ticked),
current grants per subject, and both grant revisions.
**Apply:** `POST` the same path with `{ root, requestId, changes: [{ id, audience: {add, remove, expectedRevision}, run: {add, remove, expectedRevision} }] }`.
All changes run in one `withMongoTransaction` through `mutateThingAclEntries`, which already accepts an outer transaction and an expected revision (`things:3151`, `:3182`, `:3241`).
One stale revision rejects everything with 409. MongoDB limits how long a transaction may run. If a very large selection exceeds that, nothing is applied and the screen offers to apply it in parts.

**Two rules the ticks must respect.**

- Write includes comment and read today (`registry:189`). Ticking write shows read and comment as ticked and locked, with that reason. Run is always its own tick.
- Comment and write grants count only when the Thing has `tt:custom`, and adding `tt:custom` makes everyone else read-only (`registry:178-182`). On a public Thing the row must say this before the owner applies it.

**Screen.** Extend `ShareDialog` (`components/Things/ThingsDialogs.tsx:259`), used by the Things page and the Builder menu (`components/Builder/BuilderThingMenu.tsx:143`). Add one collapsed row, "Choose what is included", which opens the list in the same panel.
Each item is one `QUIET.rowDivider` row (`theme/quiet.ts:108`) with checkboxes. No boxes inside the dialog and no per-person `Select` for these grants. The existing "Also apply to everything inside" tick stays as it is.

## D. Delegated run

**Scope data.** One protected row per Action, reusing kind `acl-entry` with family `run-scope`, id `acl-entry:<len>:<actionId>:run-scope`. Generic reads already refuse this kind (`things:3320`), exports skip it, and deleting the Action deletes it. Its `crystal`:

```
{ family: 'run-scope', revision, program: <sha256>,
  read:   [{ schemaId?, folderId?, ids?, fields: [..] | '*' }],
  create: [{ schemaId, folderId | null, fields: [..] | '*' }],
  update: [{ schemaId?, folderId?, ids?, fields: [..] | '*' }] }
```

Rules in a list are alternatives. Conditions inside a rule must all match, and each read or update rule needs at least one. A folder rule covers direct children only. Empty lists allow nothing. A missing row means no delegated run, even with a grant.
Only the owner's full session may write it. It cannot live on the Action's `crystal`, because a person with write access can edit that (`things:5924-5943`).

**Bound to the program.** `program` is a hash of the sanitized runtime, inputs, steps, capabilities and limits. If the Action changes in any way, including by a write collaborator or a History restore, delegated runs stop with "The owner needs to review this Action" until the owner approves again.

**Eligible in M1:** server runtime with only `return`, `compute`, `fail`, `things.get`, `things.search` (own scope), `things.create`, `things.update`. The private agent-reporting policy already uses this same list (`api/utils/agents/reporting.ts:358`).
**Refused in M1, when saving the scope and again when running:** browser runtime and `http.request` (would use the owner's authority on any API path); `lookup` (spends the owner's Vault credential, `execute:562-568`); `things.ensure` (already refused under a policy, `:575`);
`things.delete`; `actions.invoke` and `each`; `public` and `system` searches.

**Request.** `POST /api/v1/actions/run` with `delegated: true`. With `sharedRoot`, the reference is resolved through the page to one exact Action id. If the visitor holds a grant, the run is delegated. If not, today's shared run happens unchanged. Without `sharedRoot`, an exact id and a grant are required, otherwise 404.
Requests without the field behave exactly as today, including running another person's readable Action as yourself (`execute:231`).

**Enforcement path in `execute.ts`:**

1. New branch before `:1012`. Load the Action by exact id. Require: a signed-in ordinary account, visitor is not the owner, home data plane, no execution hold (`:267`), `runGrantAllows`, scope row present, program hash equal.
2. Keep two identities. Data operations use `{ id: ownerId, username }` with no friend, group, link or token context. `$viewer` (`:485`) gets the visitor's id and username through a new `budget.actor`, so an owner-written program can store who made a Thing.
3. `assertAuthorized` (already called before every step, `:533`) re-reads grant, group membership, scope revision and program hash.
4. `operationPolicy` enforces the scope. The hook type (`:101-107`) needs these additions:
   - `search` returns Mongo clauses that join the query before sort, skip and limit. Today it only sees schema and scope (`:698`), and results are checked after paging (`:777`).
   - `create` may return `folderId`; the create call has none today (`:646-666`).
   - A `project(doc, rule)` step cuts each result to allowed fields before it enters `scope.steps`. Fields used in `where`, `match` and `sort` must be readable too, or a visitor could guess hidden values from match counts.
   - `update` receives the loaded Thing, rejects fields outside the rule, and passes `expectedUpdatedAt` to `updateThing` (supported at `things:5944`, not passed at `execute:817`). A Thing moved out of scope mid-run then fails with 409.
   - `delete` becomes its own operation; it is checked as `update` today (`:825`).
5. Every target must be a Data Thing with `ownerId` equal to the Action's owner and no `appId`, sandbox marker, archive marker or hidden marker. The owner's write access to other people's Things is never used. Ids from inputs are allowed, because the loaded Thing is what gets checked.

**Attribution.** Timeline events already separate `actorId` from `ownerId` (`api/utils/timeline/recordMutation.ts:85-87`). Add an optional `attributedTo` to the mutation context (`mutationContext.ts:4`), so events on the owner's Things name the visitor as actor with source `action`. The event format does not change.
The run record belongs to the owner and gains `mode: 'delegated'` and `runBy: { id, username }`. The owner's History admits the run first, as today (`execute:1060`). Success is saved quietly; failures notify the owner.

**Limits and billing.** The owner's plan and storage apply, as they do for shared pages (`execute:1036-1038`). The existing `actions.run` rate limit applies per visitor and also per visitor and Action. No new product cap.

**What the visitor's page receives.** `runId`, `status`, `mode`, and the program's `return` value. Text from an authored `fail` step is shown. Any other error becomes "This Action could not finish". The trace, target ids and counts returned today (`execute:1144-1158`) are left out.
The control says "Runs for @owner. They can see what you send and that you ran it."

| Threat | Defence |
| --- | --- |
| Visitor steers the owner's authority (confused deputy) | Scope is checked on each loaded Thing; own Data Things only; no network, Vault or child steps |
| Author uses the visitor's authority | The visitor's session is never used for a data operation; the program gets only id and username |
| Escape through `actions.invoke` | Refused in M1. A child runs on its own declaration today (`execute:465-472`). M4 requires the child to fit the parent's scope |
| Loops | `each` refused; M1 programs are a finite list; time and work guards stay |
| Computed ids | The same "not available" answer for missing, foreign and out-of-scope ids |
| Changing schema, folder or audience | Schema stamps are server-set (`execute:811-816`); `folderId` and `acl` are never taken from step values |
| Input that names the owner's private file or Thing | Stored only as text. A test must show that no attachment is bound and no audience changes |
| Collaborator edits the program | Hash mismatch stops runs |
| Revoked mid-run | Checked before every step. One write already in progress may finish; earlier steps are not undone, as today |
| Tokens and apps | Refused in M1. Existing `actions.run` tokens were approved to act "as you" (`api/utils/auth/permissions.ts:127`), so extending them would widen old grants. M3 adds a separate permission |
| Signed-out visitors | 401. Today's read-only shared runs are unchanged |

## E. Viewer-data run

**Folder identity.** The server creates one private folder owned by the visitor, with root `uniqueKeys: [viewerAppData:<sha256(viewerId, appRootId)>]`. Copy `ensureOwnedDataThing` (`things:1925-1975`); the unique index exists (`api/utils/mongodb/collections.ts:968`). Do not copy the suite lookup, which uses an editable metadata field (`api/utils/webpages/suites.ts:77`).
**App root.** The top-level folder with `crystal.builderApp === true` that holds the page; such folders cannot be nested (`things:1723`). A page outside an app folder is its own root. The server derives it, and the page never supplies it.
**Confinement.** Data runs as the visitor. The section D hooks force `folderId` on create, add it to every search, and check it on every get and update. No other scope, network, Vault or token. `tt:inherit` is never used, so the author gets no access.

**The missing prerequisite is a viewer-result fence.** The author wrote both the program and the page. Results shown in the page could leave in an Action input, link, image address, CSS `url()`, page state or saved value (18 December note, lines 51-57). No such fence exists in the renderer.
Therefore M5 is **write-only**: the page receives nothing, not even success or failure, because one visible bit can choose an image address. Thingtime's own toast reports the outcome and links to the folder. Showing saved data inside the app waits for M6.

- **Quota:** storage is charged to the Thing's owner, here the visitor. No per-app cap. The first run asks for consent and names the app.
- **Visibility:** an ordinary folder in the visitor's library, labelled with the app name. The app may link to it, but it is not placed in the author's folder.
- **Export and delete:** the ordinary Things routes. If the visitor deletes the folder, the next run asks again and makes a new one. A Thing moved out of the folder leaves the app's reach.
- **Revoke or app deletion:** runs stop; the folder and its contents stay with the visitor.
- **Fork:** a new app root, so a new empty folder. Nothing is copied.
- **Page moved to another app:** a different root and a different folder. The old folder stays.

## F. Milestones

Every PR also updates `docs/apiDocs.ts`, pinned versions in `docs/apiCapabilities.test.ts`, `docs/feature-map/sharing-and-audiences.md`, `docs/relational-access.md` and `TESTING.md`. Versions below are today's plus one MINOR; take the next free number at merge.

### M1. Tick "may run this Action" for a person or role

**Server:** `relAcl`, `things` (section A), `_acl.ts`, new `api/utils/actions/runScope.ts` (grammar, hash, eligibility) and `api/utils/actions/delegatedRun.ts` (policy), `execute`, `routes/api/v1/actions/run/_run.tsx`, `timeline/mutationContext.ts`, `timeline/recordMutation.ts`.
New route `/api/v1/actions/run-scope` (GET, POST, owner session), with its import in `server/routes/api/[...].ts` and its docs entry. Scope and grants are separate calls; the screen saves scope first, and either one alone allows nothing.
**Permissions table:** add a `share` column to the rows for read, comment, write and run in `auth/permissions.ts`. `CAP_OPTIONS` (`CustomAudienceModal.tsx:36`) and the new ticks read it. `permissions.test.ts` checks that share screens offer exactly that column. No new token row in M1.
**Screen:** a "Who can run this" section on the Action page (`components/Actions/ActionDetailPage.tsx`) and in `ShareDialog` for one Action: people and role ticks, then operation, target and field ticks prefilled from the program but unticked.
**Page client:** `sharedRun` (`components/Builder/webpageRuntime.tsx:331`) sends `delegated: true` only for a click (`components/Actions/useTtActionClicks.tsx:326`). Automatic sources (`components/Builder/liveComponent.tsx:315`) do not, so opening a page never tells the owner who visited.
**Versions:** `api.actions-run` 1.49.0, `api.things-acl` 1.1.0, new `api.actions-run-scope` 1.0.0, next MINOR for `api.actions-runs`.

**Tests**

- *No change without grants:* a table of existing Things (public, custom, relational, hidden, inherited) gives identical view, capability, wire output, shared run and own run before and after. Audience and token row ids are pinned.
- *Grant then call the route:* the owner grants a role, a member runs create and update through `/api/v1/actions/run`, and exact-id reads confirm fields, owner and attribution.
- *Refusals:* no grant, revoked, removed from the role, deleted role, another owner's group, no scope, changed program, each refused operation, out-of-scope schema, folder, id and field, hidden field in `where`/`match`/`sort`, Thing moved mid-run, another owner's Thing the owner may edit, signed out, app token, personal access token, Character or temporary account, held content, custom database.
- *Independence:* write without run cannot run delegated. Run without read returns 404 from the Thing read. Replacing a whole `acl` keeps run grants, and changing run grants keeps `acl`, `tokenAcl` and `createdByTokenId`.
- *Manifest:* all four features and the new route appear in both manifests; older clients still negotiate. *Transactions:* run on the disposable replica set.

**Manual acceptance:** two synthetic accounts, one role, a synthetic board with "Create task" and "Change priority". Tick only the first; confirm the second is refused through the page and by a direct request. Remove the member; the next click fails. Check desktop, 390 px, light, dark and keyboard use.
**What this gives the board:** mutations only. Its rows load through a browser Action that only its owner may run (`execute:1048-1049`). The owner can later add a server search Action, which displays rows in M2.
**Stop if:** any audience result changes for a Thing without run fields; the database rule would need changing; the board's create or update Actions need a refused operation; or scope cannot be applied inside the search query.

### M2. Choose what is included, and granted reads on page load

Section C's route and list; "Groups and roles" wording. A page load may use a delegated read after the visitor agrees once per app ("@owner will see that you opened this"), with a way to withdraw. The page also learns which of its Actions this visitor may run, for display only.
Optional `requestId` with a receipt in root `uniqueKeys`, so a retry cannot create twice.
**Versions:** new `api.things-share-items` 1.0.0; MINOR for `api.actions-run`, `api.webpages-resolve`, `api.groups`.
**Tests:** all three sources; another owner's item cannot be ticked; one stale revision changes nothing; locked rows match real access; adding `tt:custom` is announced; no consent means no identity is recorded.
**Stop if:** the list says something is private when `getSharedCompositionThing` would return it.

### M3. Tokens, connected apps and the visitor's own record

New capability row `actions.run.shared` ("Run Actions other people shared with you"), exact and unticked, on token and app screens. Guards accept it for delegated runs. The one `thingtime` MCP gets `family: run` on its existing sharing tool. Visitors can list their own delegated runs without the owner's data.
**Tests:** a token with only `actions.run` is refused; a token with the new row succeeds; sandboxed and audience-fenced tokens are refused; the permissions-table test covers every screen.
**Stop if:** any token issued earlier gains reach.

### M4. Child Actions, loops, delete and groups inside roles

A child must belong to the same owner, be a literal id, be included in the hash, and stay inside the parent's scope. `each` follows the same rule. `things.delete` needs its own tick and rule. Nested groups as in section B (done 23 December 2026).
**Tests:** a child with a wider scope gains nothing; an edited child stops the parent; group cycles end; removing an inner member revokes access.
**Stop if:** a child's authority cannot be reduced to an intersection of both scopes.

### M5. Private app data folder, write-only

The folder, consent and confinement in section E. New exact permission row only if a token may use it; the default is account sessions only.
**Tests:** two simultaneous first runs make one folder; a page-supplied folder id is ignored; the author, `tt:inherit` and a moderator cannot read it; quota is charged to the visitor; export, delete, revoke, fork and app deletion behave as listed; the page state is identical on success and failure.
**Stop if:** any authored template can observe the outcome.

### M5b. Output confinement for pages run from another author

M5 keeps the author from *reading* the folder. It does not keep the author's page from *sending* what the visitor types on it, or a row it draws: a template can build an image address from those values. M5 says so in the agreement and in `docs/relational-access.md`. This milestone closes it, together with the rule that a row an app wrote is active only inside that app. Two options:

- **Restrict remote loads.** A page that another person authored loads images, media, styles and frames only from Thingtime and from addresses that are literal in the saved page. Simple to check and explain. It breaks pages that build an address from ordinary public data.
- **Taint addresses.** Values from page state, inputs and marked rows carry a label through templates, `ttExpr` and `ttLet`. A labelled value may not end up in `src`, `srcset`, `poster`, `data`, a CSS `url()` or a link that loads without a click. Text and clickable links stay. Precise, but every expression has to keep the label.

**Tests:** an attack suite with one case per loading attribute, for typed values, for own rows and for rows of another app; ordinary pages by the same author draw as before.
**Stop if:** one case makes a request with a visitor's value.

### M6. Show the visitor's data inside the app

**Prerequisite: the viewer-result fence** in the renderer and page runtime. Values read with the visitor's authority may be drawn as text for that visitor. They may not reach Action inputs, page state, URLs, CSS, downloads, native calls or saved values. It needs its own note, security review and browser attack suite first.
**Stop if:** one attack in the suite sends a marked value anywhere.

### Metrics

Zero access differences for Things without run fields. Every refusal test passes at the API, not only in the page. A revoked grant stops the next run every time. Report the added p95 time of the grant check from the M1 test run; set a target after measuring. No new index.

## G. Questions for the owner

Each has a default that will be built if there is no answer.

1. **When you edit a shared Action, should people keep their run access?** An edit can change what the Action does to your Things. *Keep:* nothing interrupts them, but a mistake takes effect at once. *Review:* runs pause until you press Approve on the Action's page.
   Recommendation: a switch per Action, off by default, that keeps access after your own edits when the new program still fits the approved scope. Edits by other people always need review. **Default: review every edit; the switch follows in M2.**
2. **May a page run a granted read as soon as it opens?** This is what makes your task board show its rows to someone else. It also tells you that they opened it. *Clicks only:* more private, but the board needs a "Load" button. *After agreeing once per app:* rows appear by themselves.
   Recommendation: ship both, chosen by the visitor. **Default: clicks only until the visitor agrees.**
3. **Should shared pages stop including your private parts automatically?** Today, anyone who can see a page can also read the Components, Actions and saved data it names, even if those are private. *Keep:* every shared page still works; the list shows them as included. *Strict:* only ticked items are included; an unticked part appears as missing.
   Recommendation: add strict as a switch on each shared page. **Default: keep today's behaviour and show it honestly.**
4. **Should signed-out people ever run an Action that changes your Things?** For example, a public suggestion form. *No:* every change has a name on it. *Yes:* open to spam that uses your storage.
   Recommendation: no for now. **Default: refused with "Sign in".** This can be added later without changing existing grants.
5. **May the visitor's private app data ever be shared back to you?** This affects the Routes app after M5. *Never:* simplest promise. *Visitor chooses:* they tick you on their own folder with the ordinary share screen.
   Recommendation: visitor chooses, never the app. **Default: private, with ordinary sharing available to the visitor.**
6. **Is a write-only first version of private app data useful for Routes?** People could save places but would open them in Things, not inside Routes, until M6. *Ship M5 alone:* earlier, but awkward. *Wait for M6:* one complete release, later.
   Recommendation: build M5, keep it off for Routes until M6. **Default: that.**
7. **How strict should pages by other people be about sending what you type?** Today the agreement warns you that the author's page could send it to them. *Restrict remote loads:* such a page shows only Thingtime's own and fixed images; easy to trust, but some pages lose pictures. *Taint addresses:* pages keep their pictures and only addresses built from your values are blocked; more work, and slower to finish. *Warning only:* nothing breaks.
   Recommendation: taint addresses, with restricted loads as a switch for the visitor. **Default: the warning until M5b ships.**
8. **May people see and leave the groups that hold them?** A member cannot see or leave a group that another account added them to. Letting them leave means showing people which private lists hold them. *No:* your lists stay private. *Yes:* people control which lists they are in.
   No recommendation. **Default: no change until you decide.**

## Index lines

`PLAN/README.md`: `[Run grants, per-item sharing and roles](run-grants-and-item-sharing.md) — a separate run tick per Action, owner-approved scope, groups as roles, per-item sharing, and private app data for visitors (proposed, 2026-12-23).`

`TODO/claude-todo/58-run-grants-and-item-sharing.md`: title `# 58 — Run grants, per-item sharing and roles`. Add the matching row to `TODO/claude-todo/README.md` and `TODO/TODO.md`.
