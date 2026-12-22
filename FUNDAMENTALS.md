# 🏛️ Thingtime Fundamentals

Core engineering principles for this codebase. These are deliberately short and
non-negotiable — read before adding features. (Roadmap lives in
`TODO/claude-todo/`.)

## 0. Everything is a Thing: infinite, recursive and fully flexible ⭐

This is the main Thingtime principle. Every feature, every piece of code and
every product decision starts here, and every agent, chat and project-manager
answer must agree with it.

Original request (verbatim, dictated by the owner, 16 December 2026):

> Can you please make a 2-hourly scheduled run for this chat, which acts as the thing time project manager and sort of CEO but more project manager. So it checks chats, it answers any questions that the chat has, and then uses the thing time fundamentals guidance.md file which has a set of thing time principles, the main one being that thing time features and the code and decisions should be based around thing time being infinite and fully flexible for users with no limits or predefined boundaries for user actions. So for example, if you're making an editor, the base item that the user should be able to create should be an atomic thing, like in the case of a HTML page, you have nodes, and then those nodes can be a div, or so then that node is the name, and then that node can have properties. So you should never only be able to make a certain type of a node. Like, there shouldn't just be an option for making a column or a row. It should be an option for add a node or a thing, and then from that you can pick what type of thing it is. Like if it's a div, and then if you want that div to be a column, then that gives you the option of more zoomed in structures for that type of thing, but it's in a infinite hierarchical way where each next thing has new types of things that it could be limited or bounded to, but it can always be taken up levels and levels, so it ends up as just a node, or in thing time's case, a thing. But then, so this comes down to the fundamental universal schema of everything is a thing. And what is a thing? It's properties. And then what is a property? It's pretty much a name and a value. But the beautiful thing is that a value can be a thing itself. So it's a recursive, infinite structure. And a thing can, the way to end the recursive loop, because if you just had things properties, which are names and values, and then a value can be a thing, you wouldn't end. So a thing can be a fundamental atomic primitive value, like a string or a number or a boolean or other data types. So please, when chats and agents are working on things, please answer their questions in alignment with this thing time fundamental guidance and direction. And please publish pretty much all of what I said into this guidelines file on the repo, please. Thank you.

### The universal schema

- **Everything is a Thing.**
- **A Thing is its properties.**
- **A property is a name and a value.**
- **A value can itself be a Thing.** That makes the structure recursive and
  infinite: Things hold Things, to any depth and in any shape.
- **A Thing can also be an atomic primitive value**: a string, a number, a
  boolean or another data type. Primitives are what end the recursion. Without
  them a Thing would be properties of Things of properties forever.

### Infinite and fully flexible

Thingtime is infinite and fully flexible for its users. Features, code and
decisions must not add limits or predefined boundaries to what a user can do.
The user decides what exists and how it is structured. The product never
decides that for them by offering only a fixed set of shapes.

### Start from the atom, then specialise

The base item a user can create on any surface is the atomic, most general
one: a node or, in Thingtime, a Thing. Type is a choice the user makes about
that Thing. It is never the only door into creating one.

Worked example, an HTML page editor:

1. The page is made of nodes. A node has a name (for example `div`) and
   properties.
2. The editor offers **Add a node** (or **Add a Thing**). It never offers only
   **Add a column** or **Add a row**.
3. The user then picks what type of thing it is, for example a `div`.
4. Choosing a type opens more zoomed-in structures for that type. A `div` can
   become a column, and a column offers its own narrower choices.
5. This hierarchy is infinite. Each next level may limit or bound what the
   thing can be, and each level brings new types the thing could become.
6. Every thing can always be taken back up, level by level, until it is just a
   node again, which in Thingtime is a Thing. Specialising a thing never traps
   it or its data in the specialised form.

Presets, templates and shortcuts such as "Add column" are welcome. Each one is
a shortcut that produces a general Thing with some properties already set. The
user can still create the general Thing directly, and can still edit a preset's
result as the plain Thing that it is.

### Checks for every feature, review and answer

1. Can the user create the general Thing here, or only predefined kinds of it?
2. Is every preset the same as a general Thing plus properties, and can the
   user edit it as one?
3. Can a specialised thing be made general again without losing data?
4. Wherever a value is accepted, can that value be a Thing as well as a
   primitive?
5. Is there a closed list, a fixed depth, a cap or a fixed shape that the user
   did not ask for? If so, remove it or make it the user's choice.
6. Does the change replace something, or pick one option for everyone? If so,
   add it beside the existing one and give the user a switch ("Choice over
   replacement" below).

When two designs are both workable, choose the one that keeps the base item
atomic and general. When a feature needs a narrower structure, build it as a
type the user chooses on top of the general Thing, not as a separate kind of
object with its own creation path.

### Choice over replacement

Added 17 December 2026. The owner corrected a project-manager answer that
would have made a Builder navigation the default for everyone, and approved
this wording of the rule behind the correction. The owner's words:

> Let's not replace nav with builder nav just yet, instead let's add a Thingtime nav logo context menu option for toggling between builder based Thingtime and native react hardcode components Thingtime please

> And let's make nav types switchable with all variants

When a question is "which one?", the answer is rarely one of them. Ship every
option and let the user switch.

1. **Add, never replace.** The new thing sits beside the old one. The current
   default stays until the user changes it.
2. **Never decide what the user could decide.** A "which default", "which
   variant" or "which design" question becomes a switch, not a verdict.
3. **All variants, from one registry.** There is no fixed list. A new variant
   appears in the switch automatically.
4. **The switch lives where the thing lives**, and in Settings. One saved
   preference is behind both.
5. **Always a way back.** Every mode shows the switch.
6. **Decide for the user only** for security, privacy, a real external
   constraint, or options that cannot coexist. Then say why inline.

Test: after this change, can the user do everything they could before, plus
one more thing, and undo it?

Worked examples from that day:

- "Should a Builder navigation replace Classic?" became a toggle between
  Builder-based Thingtime and native Thingtime, with Classic still the default.
- "Which navigation?" became every navigation variant being switchable.
- "Which post card should be the default?" became a picker over any saved
  Component, with the current card still the default.

### What this principle does not remove

- Security boundaries are not product limits. Authorization, audiences,
  validation at trust boundaries, protected system kinds, capability bounds,
  storage accounting and integrity checks all stay. The rule is about what a
  user may build with their own data, not about who may read or change it.
- Recursion is the model, not the storage layout. Data that accumulates
  (comments, reactions, any growing list) is still stored as its own Things
  linked by `parentId` (§3), never as an unbounded embedded array.
- A real constraint of a protocol or external platform is named accurately and
  handled openly. It is never presented as a Thingtime limit. See "Power
  users: no arbitrary product limits" in `AI_ALL.md`.

### Answering questions from chats and agents

When a chat or an agent working on Thingtime asks a product, design or
architecture question, answer it in line with this section. That applies to
the owner, to any agent answering another agent, and to the Thingtime project
manager chat described in `AI_ALL.md`. An answer that would add a predefined
boundary to what users can do is wrong unless the owner asked for that
boundary on that feature.

## 1. The API is the only gateway to data

All data access — reads, writes, seeding, tests — goes through the Thingtime API
(`remix/app/routes/api/v1/...`) and the API utils layer
(`remix/app/api/utils/...`). UI components, scripts, and tests **never** touch
MongoDB directly.

## 2. Seed and test through the real API (functionality cohesion) ⭐

**Seeding and tests create data by calling the same API the live app calls — not
by writing to Mongo directly.**

Why: a seeded user and a user who signs up on the site must be **identical** —
same validation, same password hashing, same schema, same side effects. If
seeding writes straight to the DB, the two paths drift and "works when seeded /
breaks on real signup" bugs appear.

- ✅ Seed a user → `POST /api/v1/auth/register` (the real endpoint).
- ❌ Seed a user → `collection.insertOne({...})` in a script.

This makes **test, live, and direct-API behaviour one and the same code path.**
Applies to every entity (users, things, sessions): there is one creation path,
and everything uses it.

## 3. One database: `thingtime` — and (almost) one collection

Thing browser pins use two dedicated protected private kinds in the selected
content plane: `thing-browser-pin` is one relational row per source and path;
`thing-browser-pin-scope` retains a scalar revision for that exact origin,
account, data plane and complete page/parent path. Both kinds use canonical
logical-byte quota accounting on home storage and shared indexes. Empty scope
headers retain their revision to prevent stale-intent replay; they are billed,
not unbounded free control metadata. See [Thing browser pins](docs/thing-browser-pins.md).


Single Mongo database `thingtime`. **Everything that can be a thing IS a
thing**: users, themes, feed algorithms, waitlist entries, schemas, posts,
comments, reactions, shares, and free-form data all live in `things`, each
kind declared through the `thingtime` schema-id array (see
`app/schemas/registry.ts` and `TODO/claude-todo/22-everything-is-a-thing-collections.md`).

**Physical collections are versioned.** The names below are _logical_ — the
vocabulary of code, docs, and the admin query API. On the MongoDB server each
collection physically lives at `<name>_v<N>`, where `N` is that collection's
entry in `COLLECTION_SCHEMA_VERSIONS` (`app/schemas/registry.ts`): logical
`things` at version 2 is the physical collection `things_v2`. The mapping has
exactly one implementation (`api/utils/mongodb/collectionNames.ts`), every
handle flows through `getCollection()` in `api/utils/mongodb/collections.ts`,
and on first db contact an adoption pass renames any unversioned legacy
collection in place (instant, index-preserving). Bumping a collection's
version points the code at the next physical generation; the superseded one
stays behind as a frozen snapshot until the admin runs the destructive
`drop-stale-collection-generations` migration — run the migration, verify,
then everything below the current version can safely be deleted. Runbook and
edge cases live in `api/utils/migrations/migrations.ts`.

| Collection                                                                                                                                 | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `things`                                                                                                                                   | ALL Thingtime data. System kinds: `user` (public profile in `crystal`, all private state as a single BinData `secure` blob, uniqueness via BinData `uniqueKeys`), `theme`, `feed-algorithm`, `waitlist`, `schema`; content kinds: `post`, `comment`, `reaction`, `share`, `attachment`, `data`, `embed` (cross-site embedded things — see `docs/THINGTIME_EMBED.md`), `component` (a UI component: arg-templated render tree + arg descriptors, browsed on /components; the platform library is seeded system-owned from the repo `components-db/` via `POST /api/v1/admin/components/seed`, shareId `component-<slug>`, and user "Save version" instances ride the same kind), `action` (a declarative capability-bounded program: typed inputs, a closed step vocabulary — things.create/get/search/update, actions.invoke, return — author-declared capabilities that only NARROW the invoker's own access, and a limits envelope; inspected and run on /actions via `POST /api/v1/actions/run`), `webpage` (a block-based page from the /builder: a bounded ordered block tree — component references with per-block arg overrides, containers, text, and native app-screen slots — resolved with its referenced components via `GET /api/v1/webpages/resolve`; standalone pages publish at `/p/<shareId>`, and the seeded site docs `webpage-route-<key>`/`webpage-site-global` make every built-in route a block site that viewers personalise with an owned twin); messenger kinds (dedicated endpoints only, membership-gated, invisible to generic reads: see `api/utils/messenger/`): `chat`, `chat-member`, `chat-message`, `chat-section`, `community`, `community-member`, `community-invite`, `custom-emoji`, `follow`; subspace kinds (Reddit-style communities, dedicated endpoints only — see `api/utils/subspaces/`): `subspace` (slug via root `uniqueKeys` `subspaceSlug:`, branding/rules/flairs/access; acl `tt:all`), `subspace-member` (one relational doc per (subspace, user) with role/approval/ban state, `uniqueKeys` `subspaceMemberKey:`), `subspace-modlog` (append-only moderator audit rows), `subspace-tombstone` (a deleted subspace's slug hold), `subspace-report` (one viewer's report of a post to the mods — one row per (post, reporter), `uniqueKeys` `subspaceReportKey:`, grouped by post on read for the Reports queue); posts join a subspace through `crystal.subspaceId` (+ `title`, `flairId`) and carry the server-owned root `subspaceMod` state + `subspacePrivate` fence; `updown` (the up/down vote — a SEPARATE focused reaction kind beside `reaction`: one of up/down per (user, post-or-comment), `uniqueKeys` `updownKey:`, aggregated on read as `votes`); control-plane kinds: `app` (registered client identity, origin allowlist, and aggregate app-byte ledger), `subscription-tier` (immutable versioned catalog revisions with live/draft/archived lifecycle, pricing, inclusions, and quota defaults), `subscription` (an exact tier-revision/quota snapshot plus the authoritative account-byte ledger per user — app plans live atomically on app Things), `app-storage` (protected per-app-user usage + optional sub-tier), `service-quota` (protected operational admission state), `account-link` (owned accounts + app co-managers, many-to-many), `migration-diagnostic` (short-lived, private admin migration error reports), `moderationFlag` (system-owned NSFW/TOS review records keyed `modflag-<attachmentId>`, `targetId` = the flagged attachment; paired with the protected `moderation` root stamp on attachment things written only by `api/utils/moderation/`), the protected CI family (`ci-*` — see the `ciControl` satellite row below: those kinds are NOT stored in `things`), `action-run` (protected, executor-minted run records — `targetId` = the action, owner-private, `storageClass: "control"`, size-capped inputs/result echo + per-step trace, listed via `GET /api/v1/actions/runs`), `ai-model` (protected, system-owned Lopu model catalog: one `storageClass: "control"` doc per base model in `AI_WORKFLOW_BASE_MODELS`, `shareId` `ai-model-<modelId>`, root `uniqueKeys` `aiModel:<modelId>`, public `acl: ["tt:all"]`, seeded idempotently by `api/utils/ai/models.ts` on the first catalog read or `POST /api/v1/admin/ai/models { seed: true }` — catalog fields are code and re-stamped on every seed, `crystal.enabled` is the single admin-owned toggle, read through `GET /api/v1/ai/models`; the matching `Thingtime.LopuChatDefaults` singleton lives in `settings`), the protected third-party connections family (`api/utils/connections/`): `external-account` (public identities may be shared; authenticated identities are per Thingtime owner and provider identity with owner-bound AES-256-GCM tokens in the secure blob, home-pinned), `external-account-link` (user ↔ external account join, home-pinned), `external-post` (synced feed item, deterministic reserved `ext-` shareId, data-plane so comments/reactions/permalinks work natively; acl is CONSTANT — `tt:all` for public providers, `tt:extsourced` for personal ones), `external-post-source` (relational (post, sourcing account) membership row — canonical root `targetId` child of the post, `uniqueKeys`-deduped on `sourceKey`, `createdAt` denormalized from the post so the feed pages membership directly; it is BOTH the feed index and the live authorization behind `tt:extsourced`), `feed-filter` (AI feed-filter rule, home-pinned) and `feed-filter-verdict` (cached per-filter-revision classification), and the Lopu accounting family `lopu-account` / `lopu-usage` / `lopu-credit` (protected, owner-private `storageClass: "control"` rows written only by `api/utils/lopu/accounting.ts`, no new indexes: one `lopu-account` per user keyed by root `uniqueKeys` `lopuAccount:<userId>` carrying the credit balance plus lifetime and monthly counters — created lazily on the first gated turn or `GET /api/v1/lopu/account`, starter credits granted once; one `lopu-usage` row per Lopu turn (chat / voice / voice-session) with tokens, list price from `api/utils/ai/pricing.ts`, billing `thingtime` \| `byo` \| `free` and what was debited; and the `lopu-credit` ledger — `starter` / `grant` / `topup` / `debit` / `adjust` / `refund` rows with `balanceAfterMicros`, plus top-up `request` rows whose pending state is the `lopuTopupPending:<userId>` unique key, so an account has one open request at a time — read through `GET /api/v1/lopu/account` + `/history` and the admin `/api/v1/admin/lopu/accounts` + `/credits` routes; the gate `api/utils/lopu/access.ts` refuses unverified accounts (`meta.lopuVerified`, 403 `LOPU_UNVERIFIED`), exhausted balances (402 `LOPU_NO_CREDITS`) and more than `LOPU_MAX_CONCURRENT_TURNS` billed turns in flight for one account (429 `LOPU_TURN_IN_FLIGHT`, the `crystal.inflight` slot the reply route releases in a finally) before any provider call; every idempotency key is minted by the server, never taken from the client's `requestId`, and each `$inc` on a balance is guarded by that key in `crystal.appliedIds`; and the `Thingtime.LopuAccess` singleton lives in `settings`). Every thing also carries a schema-free `extended` property for arbitrary unvalidated JSON (≤512KB, replace-on-write, never structured-searchable) |
| `ciControl`                                                                                                                                | The CI control plane (`api/utils/ciControl/`): EVERY protected `ci-*` Thing — current-state projections (`ci-repository`, `ci-automation`, `ci-feature`, `ci-feature-stack`, `ci-feature-stack-entry`, `ci-branch`, `ci-pull-request`, `ci-workflow-run`, `ci-deployment`, `ci-preview`, `ci-preview-policy`, `ci-dispatch`) and the append-only `ci-event` history plus relational admin-only `ci-stack-chat-message` questions/replies (parentId binds a dispatch; bounded 2000-character question, 8000-character answer, 90-day expiresAt; no generic access). Same Thing envelope, same deterministic shareIds, but its own home-pinned physical collection (`ciControl_v1`) with a six-index plan and a TTL on root `expiresAt` (`ciControl/retentionCore.ts`: events 14d, `job:` workflow rows 30d, runs/deployments/previews 90d, entities never). Why a satellite: this is machine-written webhook telemetry at ~200k events + ~70k job rows per day (measured 2026-09-02, when it was 99.75% of `things_v2` and paid an entry in each of its 64 indexes — 3.1 GB of index for ~4.5k content docs). Written only by signed webhooks, admin reconcile/dispatch, and the relocation migration; never searched, never billable. Legacy rows still in `things` move via the `relocate-ci-control-telemetry` migration. |
| `sessions`                                                                                                                                 | server-side sessions / JWT records (revocation; `userId` = the user thing's `shareId`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `rosters`                                                                                                                                  | account-switcher rosters (TTL-reaped)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `emailVerifications`                                                                                                                       | pending email-verification tokens                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `passwordResets`                                                                                                                           | single-use password-reset tokens (1h TTL; consuming one revokes every live session)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `authOtps`                                                                                                                                 | email-2FA login challenges (gated by user `meta.twoFactorEmailEnabled`; sha256 code hashes only, 10-min TTL, attempt-capped)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `email_messages` + `email_events`/`email_suppression_list`/`email_unsubscribes`/`email_templates`/`email_subscriptions`/`email_identities` | the owned email layer — outbox rows for every send (`queued`, then `sent`/`logged`/`skipped`/`failed`; a definite provider refusal becomes `retrying`, resent by the due-work `email-outbox` kind, which marks interrupted sends `failed` with `interrupted: true` instead of resending them) plus deliverability satellites (see `api/utils/email/`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `lopuMusingRateLimits` / `rateLimits`                                                                                                      | rate-limit windows                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `settings`                                                                                                                                 | admin-editable app settings singletons (rate limits, the AI model waterfall, moderation settings, `marketing-publications` — which parts of the generated `/marketing` suite are published, see `docs/marketing-suite.md`; `due-work-wake` — the event-driven due-work engine's wake hint `{ nextDueAt?, revision, stalls, armedAt? }`, a cache recomputed from the work rows on every run, see `PLAN/event-driven-due-work.md`; `required-migration-hold` — `{ until, failures }`, set when automatic required-migration remediation reports `needs-repair`, so automatic runs wait 1 hour doubling to 24 hours while an operator repairs; administrator runs always run, and one that no longer needs repair clears it)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `users` / `themes` / `feedAlgorithms` / `waitlist`                                                                                         | LEGACY — new records are always written as things; a legacy doc is only ever _updated in place_ (dual-era fallback) until the admin migrations (`/api/v1/admin/migrations`) convert it into a thing and delete it. No NEW records land here.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

System-kind rules (never bypass):

- `acl-entry` Things are protected authorization relations linked to one
  owned target and ACL generation. Generic CRUD must never mint or alter
  them. The canonical Thing transaction writes grants/revocations and root
  revision changes together; exact access checks query matching subjects.
  Root ACLs retain finite audience primitives, while legacy wire/snapshot
  serialization preserves the complete audience. These control rows are
  reconstructed from logical content in backup/restore, not exported as
  independently writable grants. See `docs/relational-access.md`.

- `mongodb-connection-snapshot` is server-minted home control telemetry with
  `storageClass: "control"`, a system owner and no general read ACL. Only the
  dedicated current-admin inventory endpoint projects it. Generic CRUD rejects
  its kind and reserved ID prefix. It reuses the shared ephemeral TTL and
  kind/creation indexes; expiry never deletes account content or refunds bytes.

- `agent-reporting-binding` and `agent-reporting-operation` are protected,
  home-pinned `storageClass: "control"` Things. The reporting gateway alone
  writes their task bindings and relational retry receipts, using existing
  root `uniqueKeys` indexes. Generic CRUD, search and inherited reads refuse
  them; the gateway returns only its authorized task projection. The
  `agent-reporting-*` shareId namespace is reserved for this control state.

- **Protected** kinds — `user`, `theme`, `feed-algorithm`, `waitlist`, `app`,
  `subscription-tier`, `subscription`, `app-storage`, `service-quota`,
  `account-link`, `migration-diagnostic`, `attachment`, `ai-model`,
  `lopu-account`, `lopu-usage`, `lopu-credit`, every
  `ci-*` control-plane kind, and the connections family (`external-account`,
  `external-account-link`, `external-auth-connection`, `external-post`, `external-post-source`,
  `feed-filter`, `feed-filter-verdict` — a forged link would grant another
  user's personal feed and a forged account could carry attacker tokens) — are
  refused by the generic `/api/v1/things` CRUD; only their dedicated utils
  write them (register, profile, themes, algorithms, waitlist, apps, and the
  admin-gated tier/subscription/link endpoints — forging a client identity or
  origin allowlist, publishing a tier,
  self-assigning one, or creating an ownership link would be privilege
  escalation). The deterministic `subscription-*` shareId namespace is also
  reserved so ordinary Things cannot squat future tier revisions or assignment
  records. The deterministic `quota-*` namespace is reserved for protected
  service-quota records for the same reason. The
  `migration-diagnostic-*` namespace is likewise reserved; those records are
  written after a failed real migration releases its lease, expire after 30
  days, and are readable only through the exact-owner current-admin endpoint.
  A v2 diagnostic may advertise value-free references for a bounded set of
  MongoDB ObjectIds supplied through an explicitly authored server-side error
  context. Error prose alone never grants reveal access. Resolving one reference
  repeats current-password verification through the closed
  `/api/v1/things/reveal` codec; there is no generic `secure` field/path/blob
  decoder and no reusable confirmation token.
  CI current-state Things have deterministic shareIds; webhook/reconciliation
  updates replace the bounded current projection only when their provider
  timestamp is not older. Every status transition is a separate relational
  `ci-event` Thing attached by `parentId`, idempotent by provider delivery id.
  History is never an embedded array, and all CI Things carry
  `storageClass: "control"` so operational telemetry is not customer content.
  `scheduled-task-run` is quota-billed content, linked to its task by `targetId`
  and owner-private at creation. It is an editable run note, not a protected
  audit record. Task deletion cascades these notes, without deleting their
  destination conversations. Discussion uses the existing `comment` child kind:
  fetching by target ID never embeds comments in the target crystal.
  The `schema` kind is NOT protected: anyone may publish a schema thing. Builtin
  schemas are reserved system-owned seeds with root `storageClass: "control"`;
  community/user schemas remain ordinary billable content. The `component` kind
  follows the same posture: user "Save version" components are ordinary content,
  while the seeded platform library (`component-<slug>` shareIds — the prefix is
  reserved in `sanitizeShareId`) is system-owned `storageClass: "control"`. The
  `action` kind is likewise user-creatable through the unified things path
  (save-time validation requires every step to be covered by a declared
  capability), while `action-run` records are PROTECTED: only the executor
  (`api/utils/actions/execute.ts`) mints them, so the audit trail cannot be
  forged. The `action-` shareId prefix is reserved. The `webpage` kind follows
  the schema/component posture: user pages are ordinary billable content
  written through the unified things path (the crystal sanitizer bounds the
  embedded block tree — 120 blocks / depth 8 / 48KB, the component precedent
  for bounded replace-on-write documents, NOT an accumulating list), while the
  seeded site pages (`webpage-route-<key>` + `webpage-site-global`, prefix
  `webpage-` reserved in `sanitizeShareId`) are system-owned
  `storageClass: "control"` docs upserted by `POST /api/v1/admin/webpages/seed`.
  Blocks never carry raw markup: component blocks reference `component` things
  and draw client-side through the sanitising allowlist renderers with one
  render budget per block.
- `lopu-instruction-transfer` and `lopu-instruction-part` are protected,
  owner-private home records. Instruction text lives only in validated secure
  BinData, with its exact UTF-8 bytes charged to the canonical storage ledger.
  Reserved identifiers and root unique keys protect immutable attempts and row
  identities; generic search, copies and writes cannot access these kinds.
  Each part is bounded, while the live account holds a compact revision/ref.
  Pointer and committed generation change in one home transaction. Committed
  history is retained; abandoned staging is tombstoned and reclaimed in bounded,
  accounted batches. No physical collection or extra authentication is added.
- `lopu-background-task` is protected owner-private home control state, minted
  only around canonical AI handlers. Owner, origin/data-source scope and request
  ID derive the reserved `lopu-background-` shareId; an immutable body digest
  rejects changed replay. Existing root `uniqueKeys` serialize replies to a known
  conversation. Output is bounded secure BinData (2 MiB), never generic content
  or search data. Output access lasts seven days, with lazy byte removal and a
  retained small operation marker. Reads recheck chat access. The 260-second
  execution deadline exposes stale work without replay. A verified continuation
  may reuse up to eight completed tool results (64 KiB) from that exact private
  transcript after owner, conversation, deployment, retention and terminal-boundary
  checks. This restores historical evidence, never calls, grants or live authority.
  No new collection/index.

- First-party Lopu assistant messages may carry up to 16 read locators in
  root `secure` BinData (20 KiB decode bound, 24-hour restore window). They contain
  only Thing ID, crystal pointer, offset and revision, never results or grants.
  The protected messenger writer accounts for these bytes; ordinary message
  projections omit them. Restore requires current membership and fresh Thing
  authorization/revision checks. No new collection or index.

- Private state lives under root `secure` as a single **BinData blob** (the
  search wildcard text index tokenizes string _fields_ only, so a binary blob
  is entirely unsearchable — no field inside it can ever leak via `q=<value>`),
  never in `crystal`; the one queryable flag (`admin`) is a root boolean. BinData
  is an indexing/access boundary, not application-level encryption: dedicated
  readers must still authenticate, authorize, bound, and project every value.
  `uniqueKeys` elements are BinData for the same reason, PII keys additionally
  sha256-hashed. New writers use the shared builders/helpers in `auth/users.ts`
  so nothing hand-rolls the binary encoding.
  Migration diagnostics use the same binary root boundary for their bounded,
  redacted error detail; only safe run metadata and value-free reveal descriptors
  leave it. Credentials, tokens, authorization values, connection strings,
  private keys, URL query identifiers, and ambiguous 24-hex strings are always
  irreversibly redacted rather than retained for reveal.

### Appended/child data is relational — never an unbounded embedded array

Data that accumulates on a parent (post **reactions**, post **comments**, and
protected **attachments**) is stored as its OWN atomic `things` doc
(`thingtime: ['reaction']`, `thingtime: ['comment']`, …) and aggregated back on
read. The canonical v2 child relation is root `targetId`, containing the
parent's stable `shareId`; `parentId` is legacy compatibility only. NEVER append
accumulating data as an ever-growing array/map field on the parent doc.

Why: an embedded array/map has no natural bound — one actor can grow a single
doc toward Mongo's 16 MB cap (bricking it) and bloat every reader's
payload/DOM, and every write rewrites the whole parent. Relational children keep
the parent bounded, make each write per-item + concurrency-safe (a partial-unique
index enforces invariants like one-reaction-per-user), and give natural paging.

How (see `api/utils/things/things.ts`):

- Canonical child records are full Things with a stable `shareId`, `ownerId`,
  their `thingtime` discriminator, server-validated root `targetId`, and payload.
  Protected attachment binding sets `targetId` server-side. Post attachments
  carry server-owned purpose `post` and inherit the exact post ACL; comment and
  reply attachments carry purpose `comment` and walk the complete parent chain
  to that root ACL. Message/thread attachments carry purpose `message` and
  authorize against the exact live message plus current chat membership.
  Custom emoji images carry purpose `emoji` and bind to the exact owner/scope.
  Profile attachments carry server-owned purpose `profile` plus exact `avatar`
  or `banner` slot; the user root stores the current attachment id and content
  authorization rechecks that exact slot reference. Subspace branding attachments carry dedicated `subspace-icon` or
  `subspace-banner` purpose and bind to the exact current root slot; branding
  remains public directory identity even for private subspaces. Bytes are billed
  to the uploading moderator, with replacement expiry and deletion through the
  canonical attachment lifecycle. No purpose can be replayed
  into another surface. A child without a
  `shareId`, or any child using `kind`/`parentId` instead of
  `thingtime`/`targetId`, is legacy compatibility data, not the shape for new
  writers.
- Reads **batch-aggregate** children for the whole page in ONE query per kind
  (canonical filter: `{ thingtime: <kind>, targetId: { $in: postIds } }`) —
  never N+1 — while folding legacy `kind`/`parentId` rows through the explicit
  compatibility path. Project the same shape the client already consumes, so
  the UI is unchanged.
- Writes create/delete one child doc; per-parent/per-user caps become soft
  product limits, not structural safety rails.
- Legacy embedded data folds in on read and migrates to children on first write.
- Deleting a parent drains the complete transitive attachment graph
  (`targetId` plus legacy `parentId`) child-first in bounded transactions. Each
  protected attachment's exact S3 version is permanently deleted before its
  Mongo row and quota reservation can disappear; the parent remains a retry
  anchor until no comments/replies/reactions/saves/attachment bytes can survive
  it.

- Durable upload cancellation uses the same private attachment Thing identity.
  `attachmentCancellationRequested` fences the deleting claim; verified cleanup
  retains a closed `cancelled` receipt with zero object bytes, no target/upload
  fields and no expiry. Its small JSON payload remains quota-accounted. A receipt
  must never be expired or purged by normal attachment cleanup: an arbitrarily
  delayed original upload start would otherwise recreate the object. Full user
  authentication is required to reserve a receipt before start; finalized/bound
  uploads require reviewed deletion through their existing lifecycle.

### Stable file identities and retained byte versions

The protected `file` kind lives in `things` alongside its separately accounted
`attachment` Things. `api/utils/files/files.ts` is the canonical writer: a
revision-fenced transaction binds an owned durable `file` upload, updates the
current metadata and storage delta, and appends a `file-content` revision to
Timeline. Attachments retain immutable bytes; `targetId` and `parentId` identify
the owning file. No version array or alternate history collection is created.
The current attachment reference is bounded metadata in `file.crystal.content`.
Trash retains every version and its storage charge. Direct generic deletion of
file Things or deletion of their bound attachments is refused; retention/purge
must eventually use the canonical external-object cleanup before refunding.
Current access is owner-only on the home data plane. See
[mobile file sync](docs/mobile-file-sync.md) for remaining sharing/UI/workers.

### Account storage is one exact, transactional ledger

Timeline uses protected relational `timeline-event` Things in the owner's
private managed **Timeline** folder, with `targetId` pointing to the affected
Thing. `timeline-link` Things store each event-to-Thing, branch, operation,
parent and dependency-version relationship as its own atomic record. Many-to-many
relationships never accumulate in an embedded history/membership list. Event and
link secure envelopes contain the exact canonical JSON records stored locally
by the browser; bounded API aggregates join them on read. Root `timelineHeadId` is the live Thing's
server-maintained version fence; event `timelineNode`, `timelineEntryBytes` and `timelineLinkBytes`
are bounded derived read headers, and folder `timelinePosition` serializes the
server cursor. These fields cannot be written through ordinary Thing APIs.
No additional physical collection or accumulating embedded event list is used.
Link `targetId` identifies its event Thing; hashed `crystal.targetId` and
`crystal.linkKind` provide reverse lookup through existing shared indexes.
Event/link writes commit together. Link Things are bounded platform metadata
with protected `storageClass: 'control'`; arbitrary user content stays in the
metered event snapshot. Stored event counts are immutable completeness checks,
not arrays of relationships.

Large Timeline snapshots use independent protected `timeline-snapshot-part`
Things, with the shared canonical part record in secure BinData. Scalar event,
side and ordinal fields link each part; parentId/targetId reference the event.
The event's scalar reference retains count, byte size and integrity hash, never a
part-id list. Content, event and parts commit together. The event meters retained
customer bytes once; part envelopes use the platform control storage class.

Named `timeline-branch` Things carry one immutable branch record. Each
`timeline-branch-head` Thing joins that branch to one Thing and its current
event id, guarded by a scalar revision. A branch can contain many Things and a
Thing can belong to many branches without either collecting membership arrays.
IndexedDB uses the same branch/head JSON; pending commands occupy separate local
records. A transaction appends the branch-operation event and moves its head
together. Branch creation/push never silently changes the live Thing. Protected
branch kinds cannot be read or edited through generic Thing routes.

The reserved `main` / `Published` branch uses those same canonical records.
Trusted committed main revisions advance one per-Thing head in the content
transaction, including deletions. The pointer survives the Thing; browser drafts
and branch effects cannot advance it. Named-branch commands exclude `main`.
Recovery needs a trusted deletion and unoccupied ID, creates a new private version,
and preserves all prior events. It never restores credentials or external effects.

Every billable Thing has a server-owned `storageClass: "content"`, a versioned
`storageAccountingVersion`, and `sizeBytes` equal to the UTF-8 byte length of
exactly `JSON.stringify({ crystal, extended, tags })` after the API has
normalized those three stored payload fields. This is the stable logical
customer-content measure. It deliberately excludes platform envelope fields,
Mongo indexes, compression, replication, and other physical database overhead
that cannot be deterministically assigned to one account.

Timeline envelope v2/v3 meters retained ordinary revision content with the same
`{ crystal, extended, tags }` projection, once for each present before/after
snapshot. Authored client drafts and nonstandard adapters meter their entire
snapshot payload. Event ids, receipts and managed labels are platform overhead;
arbitrary client fields cannot opt data out of accounting. Legacy v1 envelopes
retain their original exact binary-byte definition. Deletion moves the removed
payload into history at the same logical size, so cleanup stays possible at or
above quota; it does not free retained history. Unknown pre-delete ledgers stay
fenced for reconciliation. This special retention credit is only used after the
canonical delete refund in the same transaction, with an equality assertion
against the removed payload size. See [Unified Timeline](docs/unified-timeline.md).

Protected `attachment` Things extend that same canonical measure by their
server-verified root `objectSizeBytes`. Pending, finalizing, ready, and deleting
attachments all remain billable; a malformed attachment envelope fails closed.
Uploads reserve the complete logical allocation transactionally before S3
accepts data, and deletion refunds it only after the private object is confirmed
inaccessible. Ordinary user-authored Things cannot supply the protected root
envelope or opt themselves into or out of object-byte accounting.

User Things remain non-billable identity/control-plane records. Managed avatar
and banner objects are still ordinary billable protected attachment Things:
their server-owned root references do not move object bytes into the user
crystal or hide them from the account ledger. An external profile image URL is
only bounded metadata and never causes Thingtime to fetch or store the remote
image bytes.

All user-owned product content is billable, regardless of which dedicated API
writes it. That includes posts, comments, reactions, shares, Messenger chats,
messages, communities, memberships, sections, invites, custom emoji, follows,
AI connection records, and every project/chat/message imported from a desktop
AI source. Relational plumbing is still content: each row is charged to its
root `ownerId`, so a membership or follow consumes the account that owns that
edge. Replaying an idempotent import updates the same stamped rows and must not
charge the bytes twice. A message or emoji row bills its bounded JSON payload;
any uploaded object remains separately and exactly billed by its protected
`attachment` Thing, so object bytes are neither omitted nor duplicated.

`currentContentStorageSizeBytes()` is the shared proof used by every
incremental writer: current schema + array `thingtime` + current content stamp

- a fresh canonical payload re-measurement. An old, missing, fractional,
  unsafe, or stale stamp is never used for delta arithmetic. Updates fail with a
  migration-required response; deletes remain available but fence affected
  ledgers for exact source reconciliation instead of guessing a refund.

The protected user `subscription` Thing is the authoritative account ledger:
its tier snapshot/override resolves `userStorageBytes`, while
`storageUsedBytes` is the one enforced and displayed total. Every customer
content create/update/delete changes that counter in the **same Mongo
transaction** as the content. Unknown future user-content kinds default to
billable. Only protected control-plane kinds or a server-written root
`storageClass: "control"` are excluded; user-authored `crystal` values can never
opt a Thing out.

App data contributes to the account ledger exactly once. The app aggregate and
per-(app,user) ledgers are overlapping sub-limits used for app-plan admission,
not extra bytes added to the account total. In one 100-byte app write, account,
app, and app-user counters each move by 100, while the account total remains 100. Public/admin UI and API projections read this canonical ledger; legacy
flat user fields are compatibility aliases derived from the same nested
`storage` value, never independent counters. Used/remaining compatibility
aliases are null while the ledger is not ready, so cached or malformed values
cannot masquerade as exact usage.

Growth fails closed until the versioned ledger is `ready`, and finite
allowances are checked atomically with the increment. A detected underflow
marks `needs-reconcile`; the next growth attempt repairs from canonical content
stamps inside its transaction before applying the new delta exactly once. The
idempotent admin migration stamps all legacy content, ignores the old
never-maintained usage values, preserves explicit legacy allowances as real
subscription overrides, reconciles the ledger, and only then marks it ready.
That migration first fences account, app, and app-user ledgers, runs every
storage-affecting prerequisite to convergence, stamps content with compare-and-
swap writes, and reconciles every overlapping ledger before publishing ready.
Running a source-changing prerequisite by itself is refused while ledgers are
live; the orchestrating storage migration is the safe entry point.
Any new content writer must use these shared storage/transaction primitives;
directly updating `things` is a quota bypass and violates §1.

Operational boundaries are explicit rather than silent. Reconciliation and
the whole-corpus migration fail closed: interruption leaves affected ledgers
fenced and the idempotent migration must be rerun before growth resumes. A
single very high-cardinality app may eventually need a batched, fenced
background reconciliation instead of the current one-transaction repair.
Admin account totals and app-data subtotals are separate read projections and
can briefly reflect adjacent committed snapshots during active writes; quota
admission itself remains transactional. The exact legacy compare-and-swap
uses the complete bounded source Thing, so a malformed historical document at
Mongo's BSON ceiling requires operator repair. These are logical content bytes,
not physical BSON/WiredTiger/index/replication billing bytes.

### App namespaces ("Login with Thingtime")

Things written through an app-scoped token carry a server-stamped scalar root
`appId` — the NAMESPACE marker. It is deliberately not the acl (users can
hand-write `tt:app/<x>` acl entries, so acl membership would be spoofable);
`acl` stays what it always was — the AUDIENCE: `tt:user` private, plus
`tt:app/<clientId>` for that app's user base. Every app-token read and write is
fenced to the namespace (`api/utils/apps/namespace.ts`), and storage is bounded
by TWO standing BYTE allowances — the app Thing's aggregate subscription
ceiling (Free 5 GiB, Plus 25 GiB, Pro 100 GiB, PAYG metered/unbounded) and one
effective per-(user, app) ceiling (the app-owner default, 50 MiB initially,
optionally replaced by a relational `app-storage` sub-tier and always clamped
to the aggregate). Root `sizeBytes` is charged against the account, app, and
app-user ledgers — never doc counts — in the same transaction as registered
app content, so partial commits cannot drift them. Plan + aggregate counter are
one app document, so entitlement and admission cannot drift; recoverable
underflow fences reconcile from stamped app content before admitting growth.
Sandboxes instead get a 5 MiB
ephemeral namespace plus the global windowed brake. The end user owns
every namespace doc and can browse (`GET /api/v1/things?appId=`,
`/api/v1/apps/data-summary`) and delete
(`POST /api/v1/apps/data/delete-all`) everything an app stores. Full model in
`TODO/claude-todo/16-full-power-app-namespaces.md`.

### Server error Things

`post-discovery` is a protected, non-billable authorization relationship in home
`things_v2`, one deterministic record per account/browser and visited secret post.
`targetId` links the post and `ownerId` identifies its collector. Its crystal holds
an author ID, one-way link-generation digest, optional one-way anonymous browser
ID and private visit IP. No bearer key is persisted. It has no generic read/write
or export surface, uses existing owner/target indexes, and cascades with its post.
Every grant is revalidated against the current hidden ACL and link generation.
IP metadata is never itself a grant. Full first-party reads may record discoveries;
scoped credentials and custom data planes cannot. Anonymous localStorage holds the
random browser credential, mirrored to a host-only SameSite cookie for media.

`error-log` is a server-minted, non-billable control kind in home `things_v2`. It uses the reserved `error-log-` ID namespace, no public ACL and no generic read/write path. Only the current-admin error-log endpoint projects bounded, irreversibly redacted detail from its binary envelope and safe searchable metadata. Seven-day TTL and bounded best-effort capture prevent indefinite retention; no account data or request payload is intentionally captured. `/things?logs=1` is its read-only admin browser.

### Private account drafts

`draft` is a protected home `things` kind. Each editor draft/template is an
atomic, owner-private, quota-accounted record; files are relational attachment
children. Only `/api/v1/drafts` may read/write its editing snapshot. Generic
Thing CRUD, exports, feeds and search must not expose or publish it. Revision
checks fence concurrent writes; discarded drafts retain empty tombstones to
reject late saves. Templates clone their media through the canonical storage
service, and only working drafts can donate media to a published target. See
[the draft feature map](docs/feature-map/account-drafts-and-templates.md).

### Private password entries

`password-manager-entry` records use the existing versioned home `things`
collection, one account-owned document per credential. The dedicated password
API uses canonical storage accounting and excludes this protected kind from
generic Things and Timeline. Only title/type metadata is plaintext; ordered
fields and secrets are authenticated ciphertext. The existing
thingtime/ownerId/createdAt/shareId index serves bounded vault pages; immutable
creation time and shareId form the cursor. No additional index is needed.
Password resets preserve the per-user data key through the approved recovery
wrapper. [Contract and limits](docs/password-manager.md).

## 4. One MongoDB connection source

The connection string comes from exactly one place:
`remix/app/api/utils/mongodb/config.ts` → `getMongoUri()`, fed by
`MONGODB_CONNECTION_STRING` (+ `MONGO_PASS` for the `<db_password>` placeholder).
No alternate env vars, no fallbacks. Every helper resolves through it.

For **local dev**: set `MONGODB_CONNECTION_STRING=mongodb://localhost:27017/thingtime`
(no placeholder → `MONGO_PASS` unused).

**Data-endpoint override (thin-frontend mode):** a browser session — logged in
or not — may point the open DATA PLANE at a custom MongoDB via
`/api/v1/mongodb/endpoint` (httpOnly `tt_mongo` session cookie; API clients
send `x-tt-mongo-url` per request). The API dispatcher establishes a
request-scoped context (`mongodb/endpoint.ts`, AsyncLocalStorage) and
`collections.ts` splits resolution: `getThingsCollection()` (posts, comments,
reactions, shares, data, schemas, app-data) follows the active endpoint, while
identity/auth and every control-plane collection (users, sessions, rosters,
the protected kinds user/theme/feed-algorithm/waitlist via
`getHomeThingsCollection()`, email/token satellites, settings, rate limits)
ALWAYS resolve the home deployment DB. Admin routes always run home. Logged-in
users can persist saved endpoints (inside their `secure` blob — URLs embed
credentials); raw endpoint URLs never reach a client — responses carry the
sanitised host + db name only, and activation probes the endpoint first.

## 5. Auth = httpOnly cookie + revocable JWT + Mongo session

One auth model used everywhere (see `claude-todo/03-auth-login-register.md`):

- On login/register: create a **session doc** in `sessions` (Mongo) → gives a
  `jti` (token id) we can revoke.
- Mint a **signed JWT** (`sub` = userId, `jti`, `exp`) via `userGenerateJWT`.
- **Browser:** store the JWT in a signed **httpOnly cookie** (the Remix
  `Session` cookie) — JS can't read it, sent automatically.
- **API clients:** send the same JWT as `Authorization: Bearer <jwt>`.
- Every authed request: verify signature + `exp`, then check the `jti` is still
  live in `sessions` (not revoked). Logout / revoke = flip the session in Mongo →
  the JWT stops working immediately, before `exp`.

So the JWT lives in the cookie for the website _and_ works as a Bearer token for
API clients — and either way Mongo is the source of truth for revocation.

Multi-account: a second httpOnly cookie, **`tt_accounts`**, holds an opaque id
naming this browser's account-switcher roster — a doc in the Mongo `rosters`
collection whose entries reference sessions by id (no account limit, no raw
JWTs stored anywhere). `tt_auth` stays the single ACTIVE credential; switching
mints a fresh JWT from the chosen live session. Every roster account is
independently revocable and validated by the same session→user path as
`tt_auth`, and raw tokens never reach the client (the switcher API returns
public users only). See `TODO/claude-todo/11-account-switcher.md`.

## 6. Never leak secrets

- Strip credentials from any connection string shown to a client
  (`sanitiseMongoHost`).
- Never return password hashes, session tokens, or raw JWTs in read responses;
  project them out.

## 7. One notification: Lopu 🦄

**All user-facing notifications go through the Lopu toast component**
(`remix/app/components/Lopu/useLopu.tsx`) — never raw Chakra `useToast`, browser
`alert()`, or ad-hoc banners. This keeps one consistent voice (messages read as
coming from "Lopu", the Thingtime AI) and one visual style (the rainbow-bordered
card below the nav, with a built-in ✕ close button).

Two hooks, same look:

- `useLopu()` → one-shot toast: `lopu({ title, description?, status?, duration?, link? })`.
  `status` is `'success' | 'error' | 'info'`; default `duration` is 15s.
- `useLopuStream()` → a streaming toast that pops instantly ("Lopu is thinking…")
  and types an NDJSON response in live (used by the DevKit musing). The read-timer
  starts when the stream _finishes_.

Don't pass Chakra-native toast props (e.g. `isClosable`, `render`) to `lopu()` —
the component owns presentation. `console.error`/logging is for developers and is
not a user notification; surface anything the user should see through Lopu.

Notification history is durable account-owned data, separate from delivery.
`emitNotification` always saves a record before checking push/email settings;
the shared Lopu hooks record signed-in messages through the authenticated,
idempotent `/api/v1/notifications/record` API. Completed streams save their
final text (cancellation saves the partial text), not one row per token.
`history=1` reads all retained records; ordinary bell reads still honor delivery
preferences and exclude quiet records. Never prune history by notification count
or suppress repeated events just to silence delivery. Client messages remain
`system-message`, never client-forged login/action audit records. Credential-like
content is redacted before storage; messages without an authenticated owner are
not attributed to an account. Password/passkey/SSO login, registration and logout
record their successful outcome server-side across the session boundary.


Passkey challenge replay protection uses the existing home `authOtps` satellite:
server-only `webauthn:<ceremony>:<challenge SHA-256>` spent markers, unique by
`challenge`, expire after ten minutes. They contain no private key, credential
response, account data or browser cookie. Only a cryptographically verified
ceremony can consume a marker, before any session is issued.

### Saved AI waterfall data

Personal waterfall library entries are owner-only `data` Things with `crystal.systemType: ai-waterfall-v1`; each config is its own bounded record, not an array embedded on the user. Generic Thing create/update supplies storage accounting and optimistic revision checks. No new physical collection is introduced.

### Account credential encryption

Third-party OAuth grants and personal Secure Vault values share one random
per-user data key (`auth/vaultKeys.ts`, envelope version 2). The home user
`secure.vaultKey` holds bounded password and server recovery wrappers; session
wrappers live separately as `sessions.secureVaultKey` BinData, never in an
unbounded user array. All public projections omit both. Browser decrypts require
a matching, verified, live session. Background server access and password-reset
recovery are intentionally supported; do not describe this as zero knowledge.
Password reset rewraps the stable key alongside the password hash in the same
secure CAS. Legacy migrations cannot overwrite newer edits or reconnects.

Incoming mail uses protected `mail-account`, `mail-folder`, `mail-message`, `mail-inbox` and `mail-operation` Things in the existing `things` collection. Message, folder and operation receipt rows are relational children of the account (`parentId`). Operation receipts fence duplicate provider mutations without storing message bodies or grants. Credentials/content use account-vault encryption; home-plane writes use the shared transactional storage ledger. See [incoming mail](docs/feature-map/incoming-mail.md).

### Credential-import control state

The dedicated credential-import API reuses the home `authOtps` satellite for
`credential-import-v1` expiring intents and one-use receipts (no credential
bytes). It reuses that satellite's challenge uniqueness and expiry indexes.
The value is sealed into the existing `adminIntegrationSecrets` vault, whose
label uniqueness and AES-GCM envelope remain canonical. Home transactions
commit the vault update and receipt together, fencing the approving session
and current administrator record against concurrent revocation/demotion.
General Things endpoints never read or write this control state. See
[agent credential workflows](docs/agent-credential-workflows.md).

### Agent token request control state

Agent token requests reuse the home `authOtps` satellite too. Each request is
one `agent-request-v1` row keyed by `challenge: agent-request-v1:<SHA-256 of
the agent's secret>`. The existing unique challenge index makes retries
idempotent, the `userId` index lists an owner's requests, and the `expiresAt`
TTL index removes a pending ask after 24 hours and a decided one 24 hours after
the decision. The row stores the agent's name, reason and ask, the decision and
the issued token's id. It never stores the token string; the status route
re-signs it from the live `sessions` row while that token is active. Token
grants for selected things are ordinary relational `acl-entry` rows
(`tt:token/<jti>`, family `token`). A password reset deletes these rows with
the account's other `authOtps` state. See [agent GET requests](docs/agent-get-requests.md).


Account configuration uses protected home-pinned `account-config-entry` rows
with owner-bound encrypted payloads; session selected-resource permissions use
protected `session-resource-grant` rows and the session expiry. Subspace
rules/flairs/removal reasons use billable `subspace-definition` child rows,
with atomic accounting, ownership transfer and deletion. None is an ordinary
user-writable kind. See `docs/relational-access.md` for migration boundaries.

## 8. Builder pages stay fast

Typing, selects, filters, sorting and scrolling on a Builder page paint on the
next frame on a phone, at any list size. Pages render through React, so build
them the way fast React and Vue apps are built: components redraw only for the
page-state keys they read, controls and long lists live in separate
components, filtering, search and sorting are derived in the template from the
loaded result, a source re-runs only when the server must answer (view-only
inputs listed in `retainOnInputChange`), and list rows and images stay light.
The runtime keeps typed text, selects and taps urgent and applies every
page-state change in a transition. List rows are keyed by item identity and
memoised, so an unchanged card is never redrawn; pages use `ttEach` windows
(`maxArg`, `offsetArg`, `pageArg`, `before`/`after`) rather than copying a
card per page, and very long lists may opt into `virtualize`. Canonical guide:
[`docs/builder-performance.md`](docs/builder-performance.md); short form at
`/docs/builder/fast-pages`. List, scrolling and state syntax:
[`docs/builder-lists-and-scrolling.md`](docs/builder-lists-and-scrolling.md)
(`/docs/builder/fast-lists`, `/docs/builder/scrolling`,
`/docs/builder/state-and-transitions`, `/docs/template-schema.json`). Every
Builder doc is readable without JavaScript at `/llms.txt` and
`/docs/builder/<section>.md`. React-style building blocks stay inside the same
rules: child templates (`ttTemplates`/`ttUse`/`ttSlot`) see only their props
and page context, derived values (`ttExpr`/`ttLet`) are memoised on what they
read, `tt-effect` runs `$ui` steps only (never an Action, and no gesture-only
step without a gesture), and remembered page state (`persist`) never outranks
the address. Map and remaining roadmap:
[`docs/builder-react-parity.md`](docs/builder-react-parity.md),
`/docs/builder/react-equivalents`.
