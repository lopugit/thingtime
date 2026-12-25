# Sharing and audiences

Who may read a Thing is decided by its `acl` (v2) — `tt:all`, `tt:user`
(owner only), `tt:userFriends`, `tt:userFamily`, `tt:hidden` (anyone with the
canonical link), `tt:custom` + `tt:user/<name>[/comment|/write]` and
`tt:group/<id>` grants, `tt:inherit` (children follow their target). Legacy
`visibility` maps onto `acl` at read time.

## Where the code lives

Growing ACL subject entries are protected relational `acl-entry` Things.
`things/relationalAcl.ts` owns selective authorization lookups, list candidate
joins and transactional generations; `aclBaseline` stores the finite logical
audience while `acl` protects older readers. Legacy API projections still return
complete ACL arrays. The
owner-only `/api/v1/things/acl` route pages and atomically adds/removes grants
under `api.things-acl` 1.1.0 (`run` family since 1.1.0). See [relational access](../relational-access.md)
for migration, concurrency, reporting recovery and verification.

| Concern | Path |
| --- | --- |
| ACL evaluation (`canView`, `canViewInherited`, `aclAllows`, inherit chains) | `app/api/utils/things/things.ts` |
| Database-enforced legacy writer fence and operational timestamp floor | `app/api/utils/mongodb/aclWriteFence.ts`, `thingMutationTimestamp.ts`, `collections.ts` |
| Viewer shape and enrichment (`viewerOf`, `withFriendIds`, `withLinkKeys`, `withThingLink`) | `app/api/utils/things/things.ts` |
| Hidden-post discovery receipts (anonymous browser identity) | `app/api/utils/things/foundPosts.ts`, `foundPostRequest.ts`, `app/hooks/foundPostIdentity.client.ts` |
| ACL grammar, constants, `visibilityFromAcl`, `aclFromVisibility` | `app/schemas/registry.ts` |
| Custom audiences UI (compose `tt:custom` ACLs) | `app/components/Feed/CustomAudienceModal.tsx` |
| Audience group membership (transactional add/remove batches, legacy replacement, owner session fence) | `app/routes/api/v1/groups/_groups.tsx`, `app/api/utils/groups/groups.ts`, `app/hooks/useApi.tsx` (`groups.createWithMembers` / `groups.updateMembers`), `app/hooks/groupMemberBatches.ts` |
| Audience labels, share paths (`sharePathForThing`, `thingPath`) | `app/components/Sharing/audienceCore.ts` |
| Run grants: who may run one Action (`runGrantAllows`, `sanitizeRunEntries`) | `app/api/utils/things/relationalAcl.ts` |
| Run scope: what those runs may touch (grammar, program hash, saved row) | `app/api/utils/actions/runScope.ts`, `app/routes/api/v1/actions/run-scope` |
| Delegated run policy, authorization and owner review | `app/api/utils/actions/delegatedRun.ts`, `app/routes/api/v1/actions/run` |
| Keep runs on after the owner's own edit | `app/api/utils/actions/ownProgramEdit.ts`, `keepRunsAfterOwnEdit` in `delegatedRun.ts` |
| Private app data folder of each visitor, and the confined run | `app/api/utils/things/appDataFolder.ts`, `app/api/utils/actions/appDataRun.ts`, `app/components/Builder/pageAppData.tsx` |
| Mark on what an app wrote, and `trustedOwnData()` for every reader that treats a data Thing as authority | `app/api/utils/things/appDataMembership.ts`, `trustAppWritten` in `things.ts` (bulk op `trust`) |
| Agreed once per app (visitor + app root + purpose) | `app/api/utils/things/appConsent.ts`, `app/routes/api/v1/things/app-consent` |
| Choose what is included: parts of a parent, all-or-nothing save | `app/api/utils/things/shareItems.ts`, `app/routes/api/v1/things/share-items`, `app/components/Sharing/ShareItems.tsx`, `shareItemsCore.ts` |
| People, groups and roles ticks shared by the quiet share screens | `app/components/Sharing/WhoTicks.tsx` |
| One write per request id | `app/api/utils/things/requestReceipt.ts` |
| What a visitor may run on an open page, the notice and its Stop control | `pageDelegation` in `delegatedRun.ts`, `app/components/Builder/pageDelegation.tsx` |
| Shared compositions (pages/components embedding media), collaborator writes | `app/api/utils/actions/sharedComposition.ts`, `compositionMediaCore.ts`, `forkCompositionCore.ts` |
| What a stored reference means: an id of the owner or of Thingtime, then a name, then any other id, also of the owner's Thing that gives way (`idComesFirst`: pass it the mark or `givesWay`); a name whose Thing the reader or token may not use is missing; a new place that follows a reference uses it too | `app/api/utils/webpages/componentResolutionCore.ts`; callers `webpages.ts`, `actions/execute.ts`, `actions/sharedComposition.ts`, `actions/forkAppCore.ts`, `lopu/chatTools.ts`, `components/Actions/actionInspect.ts` (tests: `webpages/nameLookups.integration.test.ts`) |
| Which of several Things with one name answers (`nameOrderStages`, `answersFirst`, `givesWay`) | `app/api/utils/things/nameOrder.ts`, used by every lookup in the row above, `webpages/suites.ts` and `actions/forkApp.ts` (tests: `things/nameOrder.test.ts`, `webpages/nameRanking.integration.test.ts`) |
| The id a new Action, Component, webpage or schema may take (`idIsHeldName`, `builtInNames`) | `app/api/utils/things/thingNames.ts`, called by `createThing` (same tests) |
| Who may use the id of a deleted Thing again (`chosenIdWasUsed`) | `app/api/utils/timeline/publishedHead.ts`, called by `createThing` (test: `things/chosenId.integration.test.ts`) |
| Fork / private copy of shared Things | `app/components/Sharing/forkThingCore.ts`, `ForkSharedThingButton.tsx`, `app/routes/api/v1/things/fork` |
| Copy a whole app without its rows ([guide](../copy-an-app.md)) | `app/api/utils/actions/forkApp.ts`, `forkAppCore.ts` (the definition and row rule), `app/components/Builder/copyApp.ts`, `CopyAppHost.tsx` |
| Shared-link context in the client (`key`, `sharedRoot`) | `app/components/Sharing/SharedMedia.tsx`, `sharedMediaCore.ts` |
| Canonical link copying (never leaks legacy keys) | `app/components/Thingtime/ContextMenu/thingEntityLink.ts` |

## Authorization helper

- Single Thing reads: `findViewableThing(id, viewer)` — enriches friends,
  applies `withThingLink` (knowing an unlisted Thing's canonical id is the read
  capability) and `canViewInherited`.
- Lists/pages: filter with `canViewInherited` per doc; never disclose a child
  because its target is viewable when the child carries its own ACL.
- Attachments: the target's ACL via `canViewHomeAttachmentTarget` (see
  [attachments-and-media.md](attachments-and-media.md)).
- Running another person's Action with their authority: `runDelegatedAction`
  only. The executor's viewer is then the owner, so every Thing must pass
  `delegatedPolicy`; never add an operation without a check there.
- What an owner approved: `app/api/utils/things/contentApproval.ts`. Every writer of
  a page, Component, Action, app folder or schema drawing goes through
  `keepApproval`, in the same transaction. A new writer says who saves with
  `approvalSaveOf` (`things.ts`); when that is not the owner on Thingtime, the content waits.
  `readApproval` answers for one document and `readApprovals` for many.
- A run from drawn content: `renderedRunRefusal` in `actions/renderedRun.ts`. In
  the client `components/Actions/drawn.tsx` is the only sender; a new surface that
  draws controls goes inside `DrawnContent`.
- Engagement on `tt:custom` Things needs the comment capability; shared editing
  needs write. Saves are private bookmarks and exempt.

## Decisions to respect

- Canonical URLs authorize unlisted Things (PR #860): share controls emit the
  plain permalink, never `?key=`. Legacy keyed URLs still work while the ACL
  says hidden. Removing `tt:hidden` revokes anonymous access immediately.
- Folder audience never leaks into folder contents; each child is judged on
  its own inherited ACL. Copying an app through its folder's link includes only
  the link-shared parts that the folder's entry point reaches.
- A shared read-only action or page cannot mint grants from visitor input,
  query values, labels or condition operands.
- Private copies (`fork`) need fresh owned identities and rewritten media
  bindings; copying a copy must work.

- A URL name is not a grant. Resolve it to an id with `thingIdForReference`
  (`app/api/utils/things/urlNames.ts`), which checks what the viewer can already
  see without a link grant. `sharePathForThing` gives `/p/<username>/<name>`, and
  the id for a hidden Thing. See [URL names](../url-names.md).

## UI entry points

- Post menu privacy submenu and hidden-link toast: `app/components/Feed/PostThingMenu.tsx`, `PostCard.tsx` (`handleVisibilityChange`).
- `/things` share dialog (folder audience, optional recursive apply): `app/components/Things/ThingsDialogs.tsx` `ShareDialog`.
- "Who can run this" on one owned Action (Action page and `ShareDialog`): `app/components/Actions/RunAccess.tsx`, `runAccessCore.ts`. Its label comes from the `share` column of the permissions table.
- The notice and its review: `app/components/Actions/ContentReview.tsx` and `ReviewLayer.tsx`. The review is in the browser's top layer.
- Audience chip text: `audienceDescription` in `audienceCore.ts`.

## Tests

- `contentApproval`, `contentReview` (`app/api/utils/things`), `renderedRun`
  (`app/api/utils/actions`) and `pressContext` (`app/api/utils/webpages`), all
  `.integration.test.ts`, check approvals and runs through the real API (setup as for
  `sharedReferencePositions` below). `test:content-review:browser` checks the notice
  and the review. The questions about runs and page data use the same `ReviewLayer`
  (`test:consent-layer:browser`); a new question of this kind does too.
- `test:run-grants:integration` runs grants, scopes, refusals and the
  no-change table through the real API on the disposable `timeline-rs` replica
  set (setup in TESTING.md, "Run grants").
- `test:app-data-folder:integration` — the private app data folder, activation runs and searches in one folder, on the same set-up.
- `test:copy-app:integration` — one person copies another's app, on the same set-up.
- `npm --prefix remix run test:acl` (inherit chains), `test:feed`
  (`hiddenLinkContract.test.ts`, audience stacking), `test:actions`
  (shared compositions), `test:things`.
- One traversal, `walkStoredTemplate` in `componentTemplate.ts`, finds the
  references of a stored template for save checks, copies and backups. When the
  renderer gains a position, add it there and to
  `app/api/utils/webpages/referencePositions.fixture.ts`. `test:webpages` draws,
  finds and copies every row of that table. `sharedReferencePositions` and
  `sharedComposition` (`.integration.test.ts`, same folder) check saves, runs and
  copies through the real API: set `TT_SHARED_TEST_URL` to a local dev stack on
  its own disposable replica set. A shared editor's save also compares the
  controls whose Action is chosen by a value, and those values
  (`computedActionKeys` in `sharedCompositionCore.ts`): only the owner adds or
  changes them.
- What a shared page includes is one rule, `compositionMembership` in
  `sharedComposition.ts`, for runs, page resolve, shared reads, media and
  copies. A public Thing is included. An author's own private Thing is included
  when everybody on the way from the page to the document that names it can read
  it. Anything else needs every owner of a page, Component or Action in the
  composition to be able to read it, as well as the visitor. Access is read again
  each time. A Thing that is left out answers like one that does not exist, and
  the rest of the page still draws. `sharedMembership.integration.test.ts` checks
  this (same setup as the two files above).
- A document that an access token with a read limit saved keeps a record of the
  parts it shares (`sharedPartIds`, protected; `things/sharedParts.ts`). Every
  place that lends a page's audience to a part asks `lendsAudience`, and every
  place that writes, copies or restores a whole Thing carries the record.
  `mayNamePart` in `things.ts` says what a person or token may name. For a
  limited token `createThing` always makes the record itself; a file or copy
  cannot supply it. A wider audience also checks `attachedDocuments`;
  removing an entry that starts with `-` widens it too. An export or copy for
  someone else keeps only the parts that it holds.
  `auth/tokenSavedReferences.integration.test.ts` checks this (same setup).
- The references of a shared page are followed in batches, so its database reads
  do not grow with each Component or Action. `referenceLookup` in
  `sharedComposition.ts` reads documents by id or name and decides nothing about
  access; `canViewInherited` then judges every document for each person. Both
  live for one request only. A proof of access is kept on the document object for
  the last person it was made for, so checks that run at once each judge a copy.
  `sharedPageReads.integration.test.ts` counts the reads of four kinds of page.
- A private copy and an import rewrite references by kind
  (`rewriteComposition`) and then the values in Action steps by exact id
  (`rewriteCopiedActionIds`), both in `actions/forkCompositionCore.ts`. An
  import file is untrusted, so `importTransfer` rewrites only a program that
  `sanitizeActionCrystal` accepts. A new step field that holds a value is
  covered by itself; a new field with a fixed vocabulary goes in
  `FIXED_STEP_FIELDS`. Rows and ids outside the copy stay as written.
- `npm --prefix remix run test:acl:relational` includes validator readiness,
  monotonic timestamps, generation races and protected metadata checks. The
  isolated mixed-runtime HTTP checks are in `scripts/agent-reporting-acceptance.mjs`.
- Group delta batches, uncertain outcomes and identity changes: `node --experimental-test-module-mocks --import tsx --test app/api/utils/groups/groups.test.mts` and `node --import tsx --test app/hooks/groupMemberBatches.test.mts` from `remix/`. Built HTTP acceptance is `node scripts/group-membership-acceptance.mjs`; `--browser-only` checks the real picker at desktop/mobile widths, interrupted responses and inline recovery. `--legacy-only` with `GROUP_MEMBERSHIP_LEGACY_BUILD` pointing to a built pre-change API creates an unstamped group through that prior API, verifies finite-quota edits fail closed, then runs `backfill-user-storage-accounting` through the admin API and verifies editing and exact ledger refund. These need local `mongod`, a Node-preset build, and Playwright for the browser variant. The disposable admin test setup raises registration throughput only inside its isolated replica set. Foreign owners receive 404.
- Rollout prerequisite for existing PR1497 groups: `backfill-user-storage-accounting` must run after deployment. The production storage monitor now runs it automatically through `/api/v1/admin/migrations/remediate` when health reports `migration-required` (see `docs/storage-recovery.md`); verify storage readiness before accepting group edits. Those older content rows have no storage stamps; finite-quota growth correctly returns `accounting_unavailable` until migration. Preserve the normal subscription quota and ledger. No group/member count ceiling or new index is introduced.
- `TESTING.md`: "Post interactions & inherit chains", "Things page" (share
  dialog), sharing sections under the attachments and webpages checklists.


Branch visual previews use `webpages/componentPreview.ts`: caller-authored
blocks never supply an inherited root audience. Resolution is batched under
the actual viewer in the selected data plane; guessed private components
return missing refs. Branch audience edits are version content, not a live
sharing operation. See the visual branch checks in `TESTING.md`.


Timeline page versions retain readable component definitions as owner-private
`component-binding` events. Capture uses the same batched page resolver and
inherited audience rules, then projects only id/crystal. It never borrows another
owner's private Timeline, credentials, grants or hidden-link keys. A retained
readable definition is a private point-in-time copy after source revocation;
subsequent captures reevaluate access. `test:timeline:components` checks both
retention and refused guessed private refs. Historical previews do not execute
Actions or live data; they do not grant access to linked media or nested sources.


Named-branch merge previews read only that owner's retained capture records,
validate exact linked event/Thing identities, and never resolve current components
as a historical fallback. Choosing a definition changes the private branch event's
links, not live sharing or the source component. Preview Actions and sources
stay inert. The ordinary owner/source fences apply to comparison and upload.

Canonical Builder content carries `builder-thing` provenance alongside its
content kind. `forkThingCore.ts` ignores only that passive marker when checking
standalone shared composition roots; the marker alone, unknown/control kinds
and target-attached records remain ineligible. This keeps sharedRoot media,
dependency reads, read-only Actions, copies and exports working for newly saved
Webpages/Components without changing their audiences. Run the fork-core and
capability suites, then verify original/thumbnail media on a real anonymous
saved page, including denial for private roots.

Group audience reads now include the group owner as an implicit member and
validate explicit membership rows against an existing group with the same owner.
This keeps private Character-authored platform logs readable by the administrator
who owns their audience group and rejects orphaned memberships after deletion.
Run `socialLimits.test.mts` and the built `platform-reporting-acceptance.mjs`
fixture for the owner/member/stranger and group-removal boundaries.

A group can be a member of another group of the same owner (`memberGroupIds`,
`addMemberGroupIds`, `removeMemberGroupIds` on `/api/v1/groups`). The row is an
ordinary `group-member` with the inner group's id in `targetId` and
`crystal.memberGroupId`. `groupIdsOf` in `app/api/utils/users/social.ts` walks
up from the groups a viewer joined with one `$graphLookup`, then checks the
owner and the live group at every step in memory, and stops at a group it has
already counted. Code that reads
`group-member` rows as people must exclude rows with `crystal.memberGroupId`.
Password vaults use their own resolver (`app/api/utils/passwords/access.ts`)
and count direct members only. The editor is **Groups inside a group** in the
custom audience picker (`app/components/Sharing/GroupsInGroup.tsx`). End to
end: `test:groups:nested:integration`.

## Password vault sharing

Password vaults and individual password items are shared through their own
protected `password-grant` records, not the generic Thing ACL or share links.
Grants target a person or an audience group (owned or joined, resolved on the
home data plane) with Manager, Can edit or Can view roles. See
[Vaults and sharing](../password-manager.md#vaults-and-sharing).
