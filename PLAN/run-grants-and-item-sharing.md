# Run grants, per-item sharing and roles

Status: proposed, 2026-12-23. M1, M2 and M5 are merged. M3 is planned in detail below and not built; M4, M5b and M6 are not built. Evidence: [app sharing](../NOTES/app-sharing-2026-12-22.md),
[shared page viewer reads](../NOTES/shared-page-viewer-reads-2026-12-18.md) and [tokens and connected apps](../NOTES/run-grants-tokens-code-reading-2026-12-24.md). Checklist: [58](../TODO/claude-todo/58-run-grants-and-item-sharing.md).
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

A visitor may let their own token or connected app press a button that an owner shared with them. It needs a new tick, so nothing that exists today can do it. Every visitor also gets a list of what they ran for other people, without the owner's data.
Code reading, with line numbers at `a9a1d60fd8`: [tokens and connected apps](../NOTES/run-grants-tokens-code-reading-2026-12-24.md). Choices marked **(assumption)** are defaults that the owner has not confirmed; see G.

**Permission row.** One new row in `api/utils/auth/permissions.ts`, directly after `actions.run`:

| Column | Value |
| --- | --- |
| `key`, title | `actions.run.shared`, "Run Actions other people shared with you" |
| Description | "Run Actions that other people let you run. They use the owner's data, inside what the owner approved. The owner sees that you ran it and what was sent. Does not work with a token limited to its own things or to one audience." |
| `token` | `{ id: 'actions.run.shared', capability: true }` |
| `app` | `{ id: 'actions.run.shared', kind: 'capability', exact: true }` |
| `share` | none; the share screens already have "Run", which chooses who may run |
| `startsOff` | `true`, a new optional field of the table |

- The row is exact. `actions.run`, `things` and every `account.*` permission do not include it, and it includes none of them. The dot in the id does not make it a child.
- `startsOff` means: never ticked for the person, also when an app or agent asked for it **(assumption, question 10)**. The screens mark it "asked for" and leave it unticked. One exception stays as it is: a permission that an app *requires* is shown ticked and locked, and the person can cancel. The screens read the field from the table; no screen names the id.
- The token minter, agent-request popup, MCP connection page, app consent and `/api/v1/oauth/scopes` get the row from the table. On the MCP connection page the tick does nothing until an MCP tool can run Actions, as with `actions.run` today.

**Guards and routes**

1. `api/utils/auth/scopedUser.ts`: new `getScopedActorOfAny(request, ['actions.run', 'actions.run.shared'])`. It returns the same actor plus which of the ids it holds, and spends one use of a use-limited token. An account session holds both. Sandbox app tokens stay refused, and the `Origin` check for apps stays. Two calls to `getScopedActor` would spend two uses.
2. `api/utils/auth/patTokens.ts`: the resolver behind it accepts "any of these" for typed `CapabilityPermissionId` values. A second function checks an admitted capability token again without spending a use. It reuses the no-spend mode that `revalidateThingsActor` has.
3. `routes/api/v1/actions/run/_run.tsx` replaces the single check at line 53, in this order:
   - not delegated, and the credential lacks `actions.run`: treated as signed out, as today. A token that holds only the new id does spend a use on such a request;
   - delegated, and the credential lacks `actions.run.shared`: 403 that names the missing permission;
   - delegated, and the token has `onlyCreatedThings`, `sandboxReads` or a `visibility` other than `all`: 403, because those limits cannot apply to another person's data;
   - delegated by a credential, with `sharedRoot` or `load`: 400. A credential names one exact Action id. It never falls back to a shared run and never runs because a page opened.
4. `api/utils/actions/delegatedRun.ts`: `runDelegatedAction` takes an optional credential check and calls it inside `assertAuthorized`, so revoking the token or the app stops the run before its next step. Steps already done stay done, as with a revoked grant.
5. `api/utils/http/getLayerServe.ts`: a delegated run is refused through a GET link **(assumption, question 12)**. The run route cannot see that a request came from a link, so the layer must refuse it.
6. `api/utils/apps/scopes.ts`, `sanitizeGrantedScopes`: when an older login window sends no choice, optional `startsOff` rows are left out. If the app *requires* one, the call gets 400 instead of a silent grant.

**Run access given before M3 gains nothing.** An owner who allowed a person before M3 allowed a press from a signed-in session only, because the route refused every token and app. That grant keeps that meaning.

- The approved scope gains one field, `credentials: true`, written only when the owner saves "Who can run this" on a screen that shows the sentence about apps and tokens. It is part of the approval, so it is covered by the program hash check like the rest of the scope.
- A delegated run by a credential needs that field: without it the route answers 403 that tells the visitor to ask the owner to save run access again. A signed-in press never needs it.
- No migration sets the field, and no default does. An approval from before M3, a grant added by a path that does not show the sentence, and an Action copied from another person all lack it.
- Saving again without changing the list of people is enough, and the screen says what the save adds. Unticking it later removes the field, and the next run by a credential gets 403.

The grant, the program hash, the rate limits per person and the refused operations stay as they are; the approved scope changes only by that one field. So does everything M5 added: an Action with `appData: true` never runs for others, a credential never gets an app data run, `trustedOwnData()` stays in the policy, and `POST /api/v1/things/bulk { op: 'trust' }` stays closed to tokens. M3 adds no second marker or helper for any of these.

**Screens.** `components/OAuth/AuthorizePage.tsx` and `components/AgentRequests/agentRequestView.ts` read `startsOff`. In the minter and the popup, this permission and the three limits above cannot be on together. Ticking a limit unticks the permission. While a limit is on, the permission stays off and says why.
The screen never switches a limit off by itself, because that would widen the rest of the token. "Who can run this" gets one tick box, off by default, "People may also use their own apps and tokens", with one line on what that means **(assumption, question 11)**. It writes `credentials: true` into the approved scope and appears only after the owner has answered question 11 with yes.

**The visitor's own record**

- After a delegated run that started from a press or a credential, `delegatedRun.ts` writes a second record owned by the visitor, with `writeRunRecord` and `newActionRunId`. Runs because a page opened are left out; the agreement already says that the owner sees them.
- It has `mode: 'shared'`. `delegated` keeps meaning "someone else ran mine", and `app-data` keeps meaning "my own folder". The built-in schema lists all three and `folderId`; today it lists only `delegated`.
- Kept: Action id and name, the owner's username, status, start time, duration, the visitor's own inputs (today's size cap) and the error text the visitor was shown. Not kept: return value, trace, target ids, operation counts, scope, program and the owner's full error **(assumption, question 13)**.
- `GET /api/v1/actions/runs` gains an optional `mode` filter. It stays for account sessions only; no token or app may read the list.
- It shows as one collapsed section, "Actions you ran for other people", on `components/Actions/ActionsPage.tsx`, with the disclosure and row recipes from `theme/quiet.ts`.
- A failed write never changes the visitor's answer. A repeated `requestId` adds no second record. The newest 50 per Action stay, and the records go when the owner deletes the Action, as for every run record. Timeline does not replace them, because it keeps the run under the owner.

**The MCP sharing tool: a conflict, and how M3 resolves it.** This plan promised `family: run` on `share_thingtime_thing`. The code says the opposite in two places: the ACL route refuses the run family for every token, for changes and for reading (`_acl.ts:42`, `:55`), and `mutateThingAclEntries` refuses it again (`things:3226`). An MCP connection is a token, so the tool could only ever get 403.
The tool also calls `/api/v1/things/share`, which makes a repost, not the ACL route.

- **Resolution: keep the rule. M3 does not add `family: run` to MCP (assumption, question 9).** Choosing who may use the owner's authority stays a press by the signed-in owner. The trade-off: an assistant can explain how to share an Action, but the owner has to do it on the Action page.
- If the owner says yes, it is a separate last pull request with its own security review. It adds an exact row, `actions.share-run` ("Choose who can run your Actions"), with a `token` column, `startsOff`, and no `app` column, because the ACL route refuses every app. Both refusals above then accept a token without limits that holds the literal id, plus `things.update` to change or `things.read` to list.
  Approving the scope stays closed to tokens. The tool would pass the ACL route's general payload (`id`, `family`, `operation`, `entries`, `expectedAclRevision`), not a switch for this one feature, and keep its confirmation setting. No new tool and no second MCP server.
  `permissions.test.ts` says every token capability is also an app capability; that line would become "exact wherever it is offered", and the guard scan must find the new check.

**Pull requests.** A: the visitor's record and the optional credential check in `delegatedRun.ts`. B, after A and only after the owner has answered question 11 in their own words: the row, guards, route rules and screens together, because the table test fails for a row that gates no route. The default written in G is not that answer, and neither is a review. C only after a yes to question 9.

**Versions:** MINOR for `api.actions-run` (1.52.0), `api.actions-runs` (1.3.0), `api.tokens` (1.4.0), `api.tokens-requests`, `api.user-request-token` and `api.user-request-token-status` (1.2.0), `api.oauth-scopes` and `api.oauth-authorize` (1.2.0), `api.oauth-desktop-authorize` (1.4.0), `api.oauth-sandbox` (its first own number, 1.1.0) and `api.get-layer` (1.1.0).
`hooks/useApi.tsx` asks for `api.tokens` 1.4.0 before it mints a token with the new row, and for `api.actions-runs` 1.3.0 before it sends `mode`. C would add MINOR for `api.things-acl`, `api.chatgpt-mcp` and `chatgpt.things.write`. `api.things`, `api.things-update` and `api.webpages-resolve` do not change.
Also update `docs/agent-get-requests.md` and `docs/feature-map/auth-accounts-and-admin.md`.

**Tests**

- *The permissions table covers every screen:* minter, popup, MCP page and app list offer exactly their column; the guard scan knows `getScopedActorOfAny` and finds both ids; a `startsOff` row is unticked on every screen, also when asked for. The comment at `permissions.test.ts:62` is corrected: the share id `run` is never a token or app id, and running for others has its own exact row.
- *No token issued earlier gains reach:* a fixed list of every id that existed before M3, each preset, and the default and legacy lists do not cover the new id, for tokens and for apps. Through the real API, a token with every other permission gets 403 for a delegated run.
- *Run access given earlier gains nothing:* a grant and approval made before M3, plus a token that holds the new row, gives 403 and changes nothing; the same after the owner adds a person without ticking the box. After the owner saves with the box ticked the same token succeeds, and after unticking it gets 403 again. A signed-in press works in all four states.
- *A token with only `actions.run` is refused* with 403, and the owner's Things and run records do not change.
- *A token with the new row succeeds:* one Thing, owned by the owner; the owner's record names the visitor and no token or app. The same token on the visitor's own Action gets 401.
- *Sandboxed and audience-fenced tokens are refused:* `onlyCreatedThings`, `sandboxReads` and each narrower `visibility` get 403. A sandbox app token is refused.
- *Exact id only:* `sharedRoot` or `load` from a credential gets 400 and writes no record. A GET link is refused before it reaches the route.
- *Uses and retries:* a token with one use completes one run, and the next gets 401. One `requestId` through two tokens of one person makes one Thing and one record in each list.
- *Revoking:* the grant (404), a program edit (409) and the token (401) each stop the next run. A unit test revokes the token between two steps; the second step does not happen.
- *The visitor's record:* its keys are compared exactly, and the whole answer is searched for a private marker value and for ids of the owner's Things. A token with every permission gets 401 on the list. The record goes when the Action is deleted.
- *M5 still holds:* an `appData` Action, an app data run and `op: 'trust'` are refused for a token with every permission.
- *Run access stays with the owner's session:* the existing refusals in `scripts/run-grants.integration.mts:271-273` stay unchanged. The one at line 269 keeps its 403 and gets the new wording.

**Manual acceptance:** the minter, popup, consent, MCP page and the new section on the Actions page at desktop and 360 px, light and dark. The row starts unticked everywhere, also when asked for.

**Deliberately left out:** `family: run` on the MCP tool; an MCP tool that runs Actions; tokens that read the run list; runs through a shared page or on page load by a credential; the name of the token or app in the owner's record; a list of "Actions I may run"; cross-origin headers on the run route.

**Stop if:** any token or app consent issued earlier gains reach; any run grant or approval given before M3 lets a token or app run without the owner saving "Who can run this" again; the permissions-table test has to be loosened for `actions.run.shared`; a delegated request from a credential can end as an ordinary shared run; a revoked credential can take another step; or the visitor's record holds anything that is not on the list above.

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

Questions 9 to 13 belong to M3. Question 11 widens access, so the part of M3 that depends on it (pull request B) is not built until the owner has answered it; its default is only what the plan assumes meanwhile.

9. **May an assistant or token choose who can run your Actions?** This plan first said yes for the Thingtime MCP. The code says never. *No:* only you, signed in, add or remove people. *Yes:* an assistant can do it for you with its own separate tick. If it misunderstands, or is misled by something it read, it could add the wrong person to an Action you already approved.
   Recommendation: no for now; you can add it later without changing existing tokens. **Default: no.**
10. **May an app or agent have "Run Actions other people shared with you" ticked in advance because it asked for it?** Other permissions that it asks for are ticked today. *No:* it is shown as asked for, and you tick it. *Yes:* one press less, but easy to miss that it reaches other people's data. An app may still say that it cannot work without the permission; then it is shown locked, and you can cancel.
    Recommendation: no. **Default: no.**
11. **When you let someone run your Action, may they use their own apps and tokens for it?** Today only a press by the signed-in person works. *No:* it stays that way, and pull request B of M3 is not built. *Yes, with a tick per Action:* each Action gets a tick box that is off, "People may also use their own apps and tokens". The same limits apply to an app as to the person pressing the button, and you see who ran it, not which app. Actions you shared before stay as they are until you tick the box.
    Recommendation: yes, with the tick per Action. **Default: no. This question widens access, so nothing is built on an assumed answer.**
12. **May a token run another person's Action through a plain link?** Agents that can only open links use this for your own Actions. *No:* a link can be opened twice or by a preview, and here it would change someone else's Things. *Yes:* those agents can press shared buttons too.
    Recommendation: no. **Default: refused, with a message that names the ordinary route.**
13. **What should your own list of "Actions you ran for other people" keep?** *What you sent:* you can look back at it, and it goes when the owner deletes the Action. *Only name, time and result:* less is stored, but you cannot see what you sent.
    Recommendation: keep what you sent, never what the Action returned. **Default: that.**

## Index lines

`PLAN/README.md`: `[Run grants, per-item sharing and roles](run-grants-and-item-sharing.md) — a separate run tick per Action, owner-approved scope, groups as roles, per-item sharing, and private app data for visitors (proposed, 2026-12-23).`

`TODO/claude-todo/58-run-grants-and-item-sharing.md`: title `# 58 — Run grants, per-item sharing and roles`. Add the matching row to `TODO/claude-todo/README.md` and `TODO/TODO.md`.
