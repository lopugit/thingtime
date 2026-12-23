# Relational access entries

Growing authorization collections are relations. They do not belong in an
ever-growing array on a Thing, user or session. Processing page sizes limit
work per query; they are not limits on saved grants or memberships.

## Why private reporting reached 64

The original ACL implementation stored all entries in a Thing's `acl` array.
Its validator initially allowed 16 entries; custom audiences raised that to
64 on 27 August 2026 to keep the document bounded. Private agent reporting
later appended a separate task Character grant to each shared saved workspace
reference. The owner and custom-audience markers consumed two entries, so
62 distinct grants filled the array. The next preparation failed even though
the owning account had the correct reporting permission.

Raising that number would retain the growing-document problem. Concurrent
read/append/write preparation could also lose a different task's grant.

## ACL storage and authorization

`things/relationalAcl.ts` retains the finite audience vocabulary on the root.
Individual subject grants and exclusions are protected `acl-entry` Things
linked to their target, owner and immutable ACL generation. They cannot be
created, altered or disclosed through generic Things CRUD. Authorization
queries matching subjects through the existing unique identity index; it
does not load the complete audience to decide whether one viewer has access.
List candidates join current grants before pagination, then apply the normal
exact evaluator, exclusion precedence and other permission boundaries.

Full replacements atomically change the root generation and its child rows.
Incremental grant/revoke changes preserve unrelated entries. The public ACL
revision changes after every mutation, independently of the storage generation,
so paged reads and optional optimistic concurrency checks detect intervening
changes. Reporting retains exact generation intents and refuses explicitly
revoked grants when resuming an incomplete preparation. Concurrent preparation
can change a workspace reference between its root and grant reads; bounded
read-only retries distinguish that transient snapshot conflict from an actual
revocation. Stable denial remains denied, and retries never replay a grant or
saved Action write.

Legacy inline ACLs remain readable and migrate through the canonical writer.
Existing full-ACL response fields remain complete for old clients. That
compatibility projection may enumerate entries during serialization; it is
separate from the selective authorization query. Timeline, copies and backups
materialize the complete audience within their existing transaction/snapshot
boundary. Raw relational roots must not be mistaken for complete snapshots.

## Paged management contract

Negotiate `api.things-acl` 1.0.0 at the selected origin, or 1.1.0 for the `run` family.

- `GET /api/v1/things/acl?id=…&family=audience&cursor=…&limit=…` returns `entries`,
  `nextCursor` and `revision`. Follow every cursor needed for an edit; a
  conflicting revision requires a fresh read.
- `POST /api/v1/things/acl` accepts `id`, `operation` (`add` or `remove`),
  `entries`, optional `family` (`audience`, `token` or `run`), and optional
  `expectedAclRevision`. It changes only those entries in the selected family.
  Applications may submit successive batches without any total grant cap.
- The owner must have the appropriate `things.read` or `things.update`
  permission. Personal-token audience/creation fences remain in force;
  app tokens cannot administer an account Thing's ACL. Responses are private
  and non-cacheable. No raw protected child record is returned.

Ordinary content edits omit ACL fields when not changing access. A deliberate
whole-audience replacement can include `expectedAclRevision`. The client's
`readCompleteThingAcl` helper refuses mixed revisions, repeating cursors and
cancelled loads before an editor can submit a partial replacement.

Token-specific sharing uses the same protected ACL entry storage with a separate
family, generation, revision and count. Token grants never become audience
grants. Exact sandbox authorization queries only that token's entry and fences
revocation against the current root; owner-facing compatibility reads stay
complete. Snapshots, transfers and copies keep their existing token-grant
stripping policy. The owner ACL API manages both families without exposing
secret token values or allowing app credentials to administer grants. Token
entries use `tt:token/<id>` subjects. Whole-token-ACL replacement accepts
`expectedTokenAclRevision` (or its compatible `tokenAclRevision` alias); the
audience and token revisions are independent.

## Run grants

A run grant lets a person, or everyone in one of the owner's groups, run one
exact Action with the owner's authority. It is a third family of the same
protected `acl-entry` rows, with its own `runAclGeneration`, `runAclRevision`
and `runAclEntryCount` on the root. It never grants or needs view, comment or
write access, audience readers never match its rows, and replacing a whole
`acl` leaves it alone. Entries are `tt:user/<username>` or `tt:group/<id>`
only; the group must belong to the Action's owner. People in a group nested in it
are included. Only a full account session
of the owner manages this family: tokens, apps and custom databases get 403.

A grant alone runs nothing. The owner also approves a **run scope** through
`/api/v1/actions/run-scope` (`api.actions-run-scope` 1.1.0): lists of `read`,
`create` and `update` rules naming schema, folder or exact ids, and fields. An
empty list allows nothing. The scope is saved with a hash of the reviewed
steps, inputs, capabilities, limits and runtime, so any program edit pauses
other people's runs with 409 until the owner approves again. Renaming does not.

`POST /api/v1/actions/run` with `delegated: true` then runs it. The visitor
needs an ordinary signed-in account. The server checks the grant, group, scope
and program before the run and again before every step
(`actions/delegatedRun.ts`), and applies these limits to every Thing:

- It must be an ordinary data Thing that the Action's owner **owns**. A Thing
  the owner may merely edit through someone else's grant is refused.
- It must match one approved rule. Missing, foreign and out-of-scope Things
  give the same answer. Search applies the rules inside the query.
- Reads return only the id and approved fields, never the owner id or dates.
  Hidden fields cannot be used to filter or sort. Creates and updates refuse an
  unapproved field by name.
- New Things are private to the owner, whatever folder they are saved in.
- `things.ensure`, `things.delete`, child Actions, loops, external requests,
  public or system searches and browser-runtime programs are refused.

The visitor receives `runId`, `status`, `mode`, the program's `return` value
and its own `fail` message. Any other error is reported to them as "This Action
could not finish"; the owner's run record keeps the detail and names the
visitor in `runBy`. Timeline names the visitor as the actor on the owner's
Things. Page loads, refreshes and activations never send `delegated`.

### Keeping access after the owner's own edits

The owner can tick "Keep access after my own edits when the new program still
fits the approved scope" (`keep` on the run scope, off by default). It is a
convenience, not a wider permission: every run is still held to the scope.

`updateThing` calls `keepRunsAfterOwnEdit` only when `ownProgramEdit` says the
request is the owner's own full session on Thingtime itself. The approval then
moves to the new program if all of these hold:

- the program before the edit was exactly the approved one;
- it has no step that other people may not run; and
- each step names a schema and fields that one approved rule covers. A step
  whose schema or fields only the run decides does not fit.

Otherwise the approval stays on the old program, which pauses runs. So does
every edit through a token, an app, Lopu, a Character, a collaborator, `PUT`,
an import or History. The approved rules never change, only the program hash
and the revision, and the write is compare-and-set on the revision that was
read.

### One run per request id

`requestId` beside `delegated` (`api.actions-run` 1.50.0) makes a retry safe.
The server claims a receipt for this visitor, Action and id before the first
step and stores what the visitor was shown afterwards. The same id again
returns that answer and runs nothing, after checking access again. Other
inputs, a run still going, an end nobody recorded and a scope approved since
then each answer 409 with a `reason`: `request-id-reused`, `result-unknown` or
`already-ran`. The page sends one id per press. It keeps the id while the
result is not known, until the inputs change or the visitor says they want to
send it again.

A receipt is the visitor's own protected row, with the Action as its target.
It stores the answer only up to 4 KB; a retry of a larger one is told that it
already ran. Kept answers are dropped when a run grant is removed or the scope
is saved again. After each run the visitor's receipts older than 30 days go,
and all but their newest 50 finished ones for that Action. Deleting the Action
deletes its receipts.

### Reads when a shared page opens

A delegated run normally needs a press. One kind may start by itself: a run
whose approved scope only reads. Three yeses are needed, and each is checked
before the run and again before every step.

1. The owner ticks "May load when the page opens" for that Action. It is saved
   as `load` on the run scope, is off by default, and the server refuses it
   when the scope creates or updates anything.
2. The page and the Action have the same owner.
3. The visitor agreed once for the app, through
   `POST /api/v1/things/app-consent` (`api.things-app-consent` 1.0.0).

If one is missing, the request is the ordinary read-only shared run. No run
record is written and the owner is not told who visited.

The agreement is a protected `acl-entry` row **owned by the visitor**, with
`crystal { family: 'consent', purpose, appOwnerId, pageId? }` and `targetId` set to the
app root (`app/api/utils/things/appConsent.ts`). It grants nothing: no audience,
token or run reader matches its family. The app root is the page's top-level
Builder app folder, or the page itself. The server works it out; a page never
sends it. Other features add their own entry to `APP_CONSENT_PURPOSES`.
Deleting the app root deletes its agreements.

A page can move to another app, and a folder can stop being one. Withdrawing
therefore also removes the agreements for the page itself, for its folders and
for every page now in the same app, so none comes back after a later move.
Agreeing for an app replaces the agreement for the page alone.

### Private app data folder

A saved Action with `appData: true` works only in one private folder of the
person who runs it (`api.actions-run` 1.51.0,
`app/api/utils/actions/appDataRun.ts`). This is the visitor's own authority,
not the owner's: the program belongs to the app's author, and the Things belong
to the visitor.

- **Folder.** `app/api/utils/things/appDataFolder.ts` makes it when the visitor
  agrees, with acl `['tt:user']` and the root key
  `viewerAppData:<sha256(viewerId, appRootId, appOwnerId)>`, so two first runs
  share one folder, and another account that takes over a deleted app's public
  id gets another folder. The app root is found as described above. `crystal.metadata.appData`
  is a label for the library; nothing trusts it. A person who runs the app they
  own gets their folder without being asked.
- **Confinement.** The executor's policy forces the folder on create, adds it
  to every search and checks it on every get and update. Request, Vault, child
  and loop steps cannot be saved on such an Action. A Thing that is moved out
  leaves the app's reach.
- **Plain values.** The author wrote the program, so a template it saved could
  put the person's values into an address that the browser loads. A confined
  write refuses `renderComponent`, an object `render` and a schema that has a
  template, for the author's own runs too. Whatever is already in the folder,
  at any depth, is returned with `appData: true`, and Thingtime's own views of a
  Thing (its page, card, preview and list row) draw it with `ThingView plain`:
  labelled text, with no template, media or link.
- **Rows in a template.** A page's own template that lists such Things through a
  source, a collection or an Action draws them as that template says, including
  in an image address. The server only labels each row: `appData: true`, and for
  its owner `appWritten: { rootId }` with the app that wrote it. The rule is that
  a marked row is active only inside that app. Nothing enforces it in templates
  yet: a value loses its label once a template, `ttExpr` or `ttLet` builds a
  string from it. That is milestone M5b of the plan. Until then, do not list a
  schema that another person's app also writes in a template that puts its values
  in addresses.
- **The author's page can send what is typed on it.** The folder is private, but
  the page is the author's program. What a visitor types there is page state, and
  the author's template can put page state in an address of the author's
  choosing, such as an image URL. The same holds for any row that such a page
  draws; today a page of another person gets no rows back from the folder. The
  agreement says so in plain words before the first save: "This app is made by
  @author. What you enter in it is shown by their app and could be sent to them."
  Confining the output of such pages is M5b.
- **Mark.** Every Thing that a confined run creates or changes gets the root
  field `appWritten: { rootId, rootOwnerId }`. The server writes it; no input
  can set or remove it, and database queries cannot read it. It stays when the
  Thing is moved, edited, copied, forked, exported and imported (as
  `appWritten: true`, without the app's id), backed up and restored, recovered
  from History or pulled from a linked deployment. A linked deployment gets no
  marked Thing, because an ordinary write cannot carry the mark. For the same
  reason the undo of a delete through MCP leaves a marked Thing out and points to
  its History, which recovers it with the mark. A marked Thing
  has `appData: true` wherever it is, so a Thing that leaves the folder still
  draws as plain text, also when its schema gets a template later.
- **Trust.** Only the owner's own signed-in, same-origin session clears the
  mark, with
  `POST /api/v1/things/bulk { op: 'trust', ids }` (`api.things-bulk` 1.13.0),
  and only after the Thing left the folder. The route refuses tokens, service
  accounts and other sites. A browser Action sends its requests from that same
  session, so its runtime, in the browser and on the server, refuses this one
  request (`refusedActionRequest` in `app/schemas/browserActions.ts`). Script
  that already runs as Thingtime in the owner's browser is outside this limit.
  Trusting a Thing also covers its older versions, so a restore from History
  can bring back content that the app wrote, without the mark.
- **No authority.** A person's own `data` Things are also settings,
  memberships and credential entries in some parts of Thingtime. Every query
  that reads them so spreads `trustedOwnData()` from
  `app/api/utils/things/appDataMembership.ts`: service workspaces, Vault
  entries, model waterfalls, voice settings, the match of `things.ensure`,
  webpage activation and run grants. A Capability that an app wrote does not
  start. Add it to each new reader of that sort; `appDataMembership.test.ts`
  lists them.
- **Plain data only.** A confined write creates `data` Things in the folder and
  nothing else: not a data Thing that acts as a folder, and not a change to a
  Builder block. Identity fields in the values are only values.
- **Shared data.** A confined write needs the folder, and the Thing it changes,
  to be readable by their owner only, counting inherited and relational access.
  Otherwise a program could copy private rows into a Thing its author can read.
- **Agreement.** Purpose `app-data` of `api.things-app-consent` 1.1.0. It is
  checked before the run and before every step, with the person's groups read
  again each time. A step that already started when access ends still finishes,
  inside the person's own folder. Taking it back keeps the
  folder. Deleting the folder makes the next press ask again.
- **Export.** Records in the folder can name definitions the visitor cannot
  read, such as the author's private schema. Exporting the person's own folder,
  or a Thing in it, leaves those out with the `schemaId` that names them, still includes the readable ones, and
  says so (`definitionsSkipped`, `api.things-export` 1.19.0). The folder is
  recognised by its root key, never by its label. Every other export still
  stops at an unavailable dependency.
- **Nothing is reported to the page.** For another person's page the answer is
  the same on success and failure, there is no busy state, message or refresh,
  and no unread notification. The outcome is in the visitor's own run record;
  only Thingtime's toast shows it. Do not add a field, event or state that
  depends on the outcome until the viewer-result fence of milestone 6 exists.
- **Run records.** Each person keeps at most 50 run records per Action. They
  are control rows, outside storage accounting, so nobody's quota pays for them
  and nothing is refunded. They do not count towards the size limit of a
  delete. After the delete of the Action is saved, everyone's records for it
  are deleted in batches of 1,000, so a delete that fails keeps them.
- **Relative reference.** `$app.dataFolderId` in an Action the runner owns is
  the same folder, in both runtimes. It is resolved from the `page` the caller
  has open and cannot be sent as an input. An activation run
  (`api.actions-run` 1.52.0) gets the folder of its own saved page, the same one
  that a control pressed on that page gets; a `page` in that request is not
  used. An `appData` Action is still refused there, so nothing confined runs
  without a press.
- **Search in one folder.** `folderId` on a `things.search` step keeps only the
  rows directly in that folder. The executor adds it to the conditions that the
  run already has: the owner or public scope, a shared run's empty account, an
  approved run scope, or the folder of a confined run. It can therefore only
  leave rows out. `searchFolder.test.mts` compares the query with and without it
  for each kind of run.

### Choosing what is included

`GET` and `POST /api/v1/things/share-items` (`api.things-share-items` 1.0.0,
`app/api/utils/things/shareItems.ts`) list the parts of a parent Thing and
change several of them together. Only the owner's own session may use it. The
parts come from three places:

- **Stored references** of a page or Component, from the same traversal that
  serves shared pages. `includedByRoot` means that everyone who can open the
  parent already gets the part, whatever its own audience says. The screen
  shows it ticked and locked.
- **Folder children**, in pages of 25. A folder never lends its audience to
  what is inside, but a shared page in the same app does. `includedBy` names
  each shared Thing of the app that hands the part out, with who can open it.
  `mayBeIncluded` says that not everything could be checked (at most 40 shared
  Things and three seconds), or that shared rows bring in their kind.
- **Approved scopes** of the owner's Actions: one line per rule with a count,
  because Things found by a search are named nowhere in the page.

Read is ticked for what a person or group can really open, by the same rule the
server uses. A row says when everyone, link holders or a circle can open it,
and names exclusions as "Blocked on the Thing itself"; those are changed on the
Thing.

Something another person owns is listed and cannot be ticked. A save sends the
revision of each part it changes. All changes run in one transaction: one stale
revision answers 409 and nothing is saved. Things whose audience was never
stored as rows have no revision, so the list derives one from the stored
audience. Comment and Edit need `tt:custom`, which makes everyone else
read-only; the save is refused unless it adds that entry by name, and the
screen says so first. A save too large for one transaction changes nothing and
the owner may send it 20 parts at a time. If a later part fails, the screen says
how many were saved and offers the rest.

The `requestId` of a save is stored in a protected row owned by the sender
(`crystal.family: 'receipt'`, `app/api/utils/things/requestReceipt.ts`), so a
retry returns the first answer. It is pruned like the receipt of a run and goes
with the parent Thing.

## Other growing authorization collections

Groups already store members as relational Things. A member can also be another
group of the same owner: everyone in the inner group then counts as a member of
the outer one for `tt:group/<id>` audiences and run grants, through any number
of levels. This is resolved on every read, so removing a person or a nested
group, or deleting either group, ends access on the next request, and groups
that contain each other do not loop. The whole chain is read in one aggregation,
so its depth, which another account may choose, adds no round trip per level;
the group roots are then checked 100 at a time. If that lookup fails, for
example because one chain exceeds MongoDB's memory limit, each owner's groups
are looked up alone: an owner whose lookup fails gives its direct groups only,
and every other owner's nested groups still count. Older code
on the same database does not know nested rows: a `memberIds` replacement there
deletes them, its `memberCount` counts them as people, and they grant nothing.
Group/member admission
ceilings and the truncated group-membership read are removed; validation,
writes and profile projection operate in batches. Social follow/friend edges, reactions
and subspace memberships likewise remain relational without count ceilings.
Subspace role reads preserve late memberships and bans, while authoritative
write gates still recheck the exact current membership.

App access to selected Things uses protected session-linked grants rather
than `session.meta.sharedThings`. A version marker distinguishes authoritative
relational state (including an empty set) from unmigrated inline sessions.
Issuance is transactional, exact-item checks reauthorize current ownership,
and shared-Thing lists are cursor-paged. Session revocation and expiry still
control access. This is independent from account-wide app Things permissions.

## Growing settings and definitions

Saved database endpoints, linked deployments and each ordered link path rule
are separate protected `account-config-entry` Things on the home database.
Values use the existing owner- and record-bound AES-256-GCM vault cipher.
The old `secure` BinData wrapper was JSON encoding, not encryption; migration
removes those legacy arrays only when encrypted child writes and the
account marker commit together. The authoritative marker also represents an
empty collection, so deleted entries cannot return from an old array.
Exact endpoint/link selection reads only the selected record. Legacy reads
remain available if migration cannot commit; new writes require the existing
vault key and never downgrade to plaintext. Duplicate URL checks, origin and
SSRF checks, remote authentication and rate controls are preserved.

Subspace rules, post flairs, user flairs and removal reasons are ordered
`subspace-definition` child Things. A generation selects the current set;
updates preserve omitted families and account for their bytes transactionally.
Ownership transfer and deletion include the child rows. Existing clients still
receive complete arrays. Custom flair choices and owned subspaces no longer
have arbitrary count ceilings. Pinned posts remain relational; a cursor pages
all pins before ordinary posts rather than silently truncating after five.

Registered web origins and native callback URLs are protected app-linked
allowlist records. Exact matching and wildcard semantics remain unchanged;
ordinary authorization uses indexed relevant candidates. Owner-facing lists
remain complete. Revoking a co-manager conflicts with an in-flight allowlist
mutation through the same home transaction.

Learned algorithm weights are billable `feed-algorithm-weight` children with
per-bucket counts and an authoritative generation. Create, training, metadata
migration and deletion share their root's storage transaction. Ranking, decay
and numeric signal semantics remain unchanged. There is no total algorithm
or imported-weight count cap. Legacy `feedAlgorithms` collection rows retain
the existing administrative migration prerequisite before accounted Thing-era
updates; no new legacy collection data is introduced. Canonical algorithm
transfer supports complete private export/import and consented branch copies;
ordinary account backups still do not support this protected family.

Messenger community invitations already use relational records. Their total
retained-invite and full-list truncation limits are removed; administrator
checks, expiry, exact revocation and issuance rate controls remain in effect.

Owner ACL-management changes record Timeline snapshots. Agent reporting's
bounded workspace-grant maintenance deliberately uses the control-write path
without creating a full audience snapshot for every task preparation.

## Authored schema and Component declarations

Saved schemas no longer stop at 80 fields, including nested definitions.
Components no longer stop at 16 argument descriptors or 24 saved arguments.
These are authored portable definitions and retain their existing document
representation; the admission and editor count ceilings are removed.
Author-selected array constraints can exceed 1,000 while remaining exact safe
nonnegative integers. Explicit constraints and existing depth, prototype and
identifier validation remain in force. This change does not add blanket new
server validation of every schema-annotated Data write; the existing authoring
validator and provenance behavior remain compatible.

No claim is made that database/protocol size limits disappear or that every
Thingtime feature has been exhaustively audited. The growing collections and
arbitrary count ceilings addressed by this change are listed here explicitly.

## Verification and rollout

Run the focused ACL, group, social, membership, reporting, backup/Timeline and
capability suites. Real acceptance must exercise the built handlers against a
disposable replica set, including more than 64 concurrent reporting Characters,
old/new ACL reads, grant/revoke races, exclusions, private attachment access,
pagination, wrong-owner refusal and unchanged unrelated grants.

`agent-reporting-acceptance.mjs --scoped-reconnect --acl-scale` exercises the
actual API/OAuth/MCP path with synthetic workspace Things. It is separate from
production acceptance. After deployment, resume the same previously failed
external task identity, verify its existing Character, write a saved lifecycle
Action, and independently read that record back. Never create a replacement
task to conceal an incomplete preparation or bypass a revoked grant.

Before production ACL writes, verify the compatibility fence against an older
runtime and verify the selected database principal can install and read back
the collection validator. Moving a public alias and checking the new capability
manifest do not stop immutable older deployments from holding direct database
connections.
The migrated root carries a legacy-reader deny-all audience for nonowners;
new readers authorize from its separate finite baseline and relational rows.
`mongodb/aclWriteFence.ts` installs a strict, error-enforcing MongoDB validator
before the first relational write. It preserves existing validators in a
conjunction and independently verifies the installed rule. A migrated root
must retain its exact legacy audience fence and empty inline token grants.
Old explicit ACL writes and stale sandbox writes that violate it are rejected
by MongoDB, even when they come from another deployment.
An exact earlier platform-owned strict-floor expression is replaced during
provisioning so it cannot defeat the legacy-format upgrade. This recognition
is structural and limited to that known expression; unrelated or modified
constraints remain enforced, including inside existing conjunctions.

Migration advances `updatedAt` strictly beyond the captured version and saves
a protected `aclWriteFenceAfter` floor. The validator prevents an older writer
from restoring that captured timestamp and reopening an old full-document
conversion's compare-and-swap. Canonical Things operator updates preserve
monotonic operational timestamps; user-authored crystal dates are unchanged.
The floor is omitted from public content, backups, copies and Timeline content.
Ordinary old content edits that preserve the fence and timestamp floor remain
valid. A legacy client receiving a storage refusal must use the current server
to change its ACL; never retry by weakening the validator.

Earlier relational preview builds wrote generations and the exact negative
fence without a timestamp floor. That explicit legacy form remains writable:
only an absent floor is accepted, never a null or malformed floor, and the full
audience/token fence is still enforced. A current ordinary content edit or ACL
mutation upgrades the root atomically with a strictly advanced timestamp and
floor. Dedicated touches can retain the legacy form until that upgrade, so no
collection scan, background backfill or extra per-write query is needed. Legacy
roots do not have the timestamp floor guarantee until upgraded; the old runtime
replacement restrictions below remain part of the compatibility proof.

The validator does not compare a replacement document with its previous value.
The audited older runtime's three full-document replacement paths operate only
on protected kinds, which ACL management cannot migrate. Keep that boundary:
any future replacement of an ACL-manageable root must retain its authorization
generation, baseline and floor through the canonical write path. A new general
replacement writer requires another compatibility review.

Administrators can inspect and provision through the registered
`provision-relational-acl-validator` migration in `/migrations` (status capability
1.5.0; run capability 1.7.0). Dry run uses a separate uncached metadata read
without adoption, indexes, collection creation or validator changes. Real runs
use the canonical installer and its independent strict/error readback under the
existing migration lease. No business documents, grants or privileges change.
Custom-plane requests are refused before acquiring a lease. A failed real run
may have installed protection before verification failed; inspect with Dry run
before retrying. Closed stage/category diagnostics distinguish connection,
adoption, inspection, creation, modification and verification without exposing
raw database messages or command bodies. Run capability 1.6.1 retains a bounded
numeric MongoDB error code, a closed driver label and an enumerated code-name
label. Arbitrary exception names/code names become `unknown`/`other`; absent or
malformed numeric codes become `none`. No original message, cause or command is
retained. A generic Atlas error code alone does not prove a privilege or tier
restriction; diagnose the observed code and stage before changing anything.
Run capability 1.7.0 also reports `collModAuthority` as `granted`, `absent` or
`unknown` on this migration's Dry run. It reads effective privileges from the
same authenticated home database connection, without DDL, and exposes no
principal, role, resource, action or raw error. Missing authentication, denied
or incomplete privilege metadata yields `unknown`; `absent` requires a complete
authenticated response. This is informational: an already installed guard
remains ready regardless of current authority, and `granted` does not prove a
future provisioning command will succeed.
For a server code 8000 at the modification stage, only the exact documented
Atlas `collMod` refusal template maps to `reason=command-policy-or-syntax`.
This deliberately keeps policy versus syntax ambiguous. Changed, extended or
unrecognized messages map to `reason=unclassified`; no raw message fragments
are returned. See [Atlas command restrictions](https://www.mongodb.com/docs/atlas/unsupported-commands/). Unverifiable protection remains pending in the census so the recovery UI stays accessible. Existing DB authority is still needed;
this API does not expand it.

Provisioning needs `listCollections` and `collMod` on the selected home or data
plane, plus `createCollection` only if the physical Things collection does not
yet exist. Do not assume a generic read/write role includes these actions.
Missing privileges or an unverifiable validator produce a sanitized 503 before
ACL migration; there is no unguarded inline fallback. Provision outside content
transactions. A caller composing an ACL write inside an outer transaction must
use `withMongoTransaction(..., { requiresAclWriteFence: true })` (or the home
variant); nested writes verify readiness without running DDL in the transaction.
Fork setup is documented in the README's MongoDB section.
The compatibility promise for complete ACL responses applies to old clients
calling the new server. Older server deployments deliberately lose nonowner
access to migrated public/custom Things; an owner-scoped personal token on an
older server can be less precise about public/private classification for that
owner's already-public content. Use the current server for exact visibility
semantics. The fence does not grant a new private audience.
Ordinary PR previews currently advertise the development data authority;
verify the exact preview's identity before using synthetic data and do not
infer physical database isolation from the public identity alone. Preserve
existing deployments and in-flight work while assessing this boundary; do not
delete older deployments as a blanket rollout shortcut.

The integrated isolated acceptance command is:

```sh
node scripts/agent-reporting-acceptance.mjs --scoped-reconnect --acl-scale \
  --config-scale --relational-collections --algorithm-scale --token-reaction-scale
```

It requires a built server/client, MongoDB replica-set binary and an explicitly
selected isolated Playwright module/Chrome executable. Retain its evidence
outside the source tree. The deployment-link test uses a synthetic local remote
fixture, not a real external account; it honors normal issuance rate windows.

For the old/new write regression, prepare a separate fixture with
`node scripts/prepare-legacy-acl-fixture.mjs <external-new-directory>` from
`remix/`, then run the printed legacy build command. The helper archives the
audited old revision, verifies the dependency lock, copies no environment files
and records the timing-only instrumentation hashes. Set
`AGENT_REPORTING_LEGACY_SERVER` to that fixture's built server and run the current
`agent-reporting-acceptance.mjs --scoped-reconnect --mixed-legacy-acl` harness.
It starts both servers against one disposable replica with generated test auth,
uses HTTP for all business writes and reads physical metadata only to verify
the fence. `node --import tsx scripts/relational-acl-validator-acceptance.mts`
separately verifies real authenticated `collMod`/`listCollections` refusals,
idempotent provisioning and existing-validator preservation in an empty DDL
fixture. Both commands require an external `AGENT_REPORTING_EVIDENCE_DIR` and
remove their disposable database state at completion.
