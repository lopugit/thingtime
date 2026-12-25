# Private task reporting through MCP

The reporting gateway connects an authorized account to its existing saved
Agent overview workspace. It creates a distinct, switch-only Character for a
stable external task identity. It never issues a general Character session or
returns credentials. Dashboard pages, Components, schemas and write Actions
remain ordinary private saved Things; the gateway does not ship replacements.

## Authorization and setup

Negotiate the selected origin's `api.agent-reporting` 1.0.0,
`api.auth-characters` 1.0.0 and `api.agent-overview` 2.0.0. The MCP client checks
these contracts afresh on each reporting call and refuses a wrong-origin or
incompatible manifest. A failed check can be retried after the origin is fixed.

Reporting requires the independent `agents.report` PAT permission. Existing
`things` or `things.read` grants do not include it and are never upgraded
silently. Since 12 December 2026 the standard consent page ticks it by default
next to Full things access, so a new connection from any MCP app (Claude,
Claude Code, Codex, ChatGPT) gets both from one sign-in; either can be unticked
before connecting. A connection made before then lacks it: reconnect once from
the host's MCP controls. In the current host, list accounts and verify the
connected profile.
Call `login_thingtime` with the exact `accountId` and
`requiredScopes: ["agents.report"]`, or call a reporting tool with the exact
account ID. For the same Thingtime origin, an account missing the permission
returns an `insufficient_scope` tool challenge. The host opens its registered
OAuth flow; authorize **Private agent reporting** for the verified signed-in
Thingtime account. The page opens its access rules with Full things access
ticked so the replacement connection keeps Things access; untick it for a
reporting-only grant. Cancel
leaves the existing grant unchanged and creates no reporting credential.
Reopening the same scoped OAuth attempt after approval or cancellation is
refused during its replay retention window; start a fresh host authorization.

OAuth approval can return a new named account ID in the host. Previous grants
are not changed or copied to that connection. After approval, list accounts and
verify the owner, origin and live `agents.report` scope with
`get_thingtime_profile`. Use that exact account ID before resuming any reporting
write. The stable reporting identity stays bound to its owner, origin and
`externalTaskId`; a new named account ID for the same owner and origin does not
require a new task. Keep credentials within the host's connection. Existing
grants that already explicitly included the reporting PAT permission still work.

The upgrade contract requires `api.chatgpt-mcp` 2.2.0,
`api.chatgpt-oauth-authorize` 1.3.0 and `api.chatgpt-oauth-token` 1.1.0, or
compatible versions at the exact host origin. For a host that does not act on
the challenge, use its supported OAuth connection controls and the existing
Advanced connection settings permission selector; verify the resulting profile
before doing any reporting.

The permission delegates only the closed private reporting workflow. Public-only
and creation-only sandbox tokens cannot use it. The account must own the exact
saved workspace references and administer the existing private coordination
subspace. The feature refuses a custom data plane. Character disablement,
membership removal, credential revocation and removal of a saved reference's
access are checked again on later work.

## Discover and select accounts before preparing a task

Use one canonical `thingtime` MCP for the independently connected `@thingtime`
and `@lopu` accounts. Its multi-account support does not mean both accounts are
currently authenticated in this host. Connections, live scopes and access must
be verified in each requesting chat/host; another agent's successful connection
is evidence only for that agent's host.

1. Call `list_thingtime_accounts` and inspect every task-authorized candidate on
   the selected origin. Pass each exact `accountId` to `get_thingtime_profile`;
   verify the live owning user, origin and independent `agents.report` scope.
   Do not stop at the first unavailable account, rely on the default account,
   or infer reporting access from `things` or `things.read`.
2. For candidates with the required scope, call `get_thingtime_agent_task` with
   the existing stable `externalTaskId` before any preparation. Prefer its
   existing owner/origin binding. A replacement connector account ID for the
   same verified owner and origin can resume it. A different owning user cannot
   silently take it over. Multiple existing bindings require reconciliation;
   do not write to both or create a third.
3. Check the exact saved workspace and private Thingtime Agents subspace for
   the selected account. The gateway's workspace ownership, ACL, administration
   and Character membership checks remain authoritative. Subspace membership
   by itself does not make another owner's saved workspace eligible. If no
   binding exists, prepare it once under a verified eligible owner; retain that
   owner, origin, external task identity and safe binding IDs across restarts.
4. Record unavailable scopes, authentication, workspace access and membership
   separately for each candidate. Continue discovery of other authorized
   candidates, while keeping any existing task bound to its owner. Do not use a
   different owner to evade an unresolved operation, revoked access or refusal.
   Preserve request IDs and immutable inputs during recovery.

When an authorized account is absent, add its connection through this host's
registered OAuth controls within the same canonical MCP; do not replace a
working account or create another MCP. For a missing reporting scope, use the
exact-account upgrade above. Enumerate again after either flow and verify live
profiles, then an actual saved Action write and exact-record readback. Report
which accounts are connected and eligible, and which dependency remains; never
claim both work from support for multiple accounts alone. Keep private records,
scopes, audiences and credentials isolated. Do not silently migrate tasks across
owners, duplicate workspace schemas, publish a replacement subspace, or fall
back to owner/public posting when a candidate fails.

## MCP workflow

1. Call `prepare_thingtime_agent_task` with the connected account, a stable
   `externalTaskId`, display name, and `workspace`. The workspace identifies its
   `pages.overview` and `pages.taskDetail`, six schema roles (`project`, `task`,
   `agent`, `todo`, `progress`, `question`), and named saved Actions. Supply the
   existing subspace ID or slug when known. Discovery without one requires a
   unique authorized private **Thingtime Agents** result.
   For a delegate, pass the parent's stable `parentExternalTaskId`. The server
   verifies the same owner, origin and workspace, reuses its project, and derives
   the actual parent and shared root task links. It grants the child's distinct
   Character read access only to those parent roots; the child cannot mutate
   them. Prepare the parent's project and task before preparing a child.
2. Reuse the returned binding and Character. Preparation adds only the required
   private Character read grants to the supplied saved references and membership
   in the selected private subspace. It preserves the saved definitions and does
   not restore revoked membership.
3. Use `report_thingtime_agent_task` for the configured lifecycle Actions. Create
   the project, task and agent records before their related progress, todo and
   question records. Use actual parent/task IDs and measured values only.
   A question saved with `askQuestion` also notifies the workspace owner; see
   [Questions notify the owner](#questions-notify-the-owner).
4. Call `get_thingtime_agent_task` for independent record readback. Use exact
   `recordIds` to read relational progress, todo or question records. Repeated
   preparation with the same identity and references reuses the binding.
5. Use `coordinate_thingtime_agent_task` with a stable request ID, title, text
   and explicit saved or embedded `renderComponent`. It creates one post as the
   task Character in the bound private subspace, then updates that same post.
   Read it back through `coordinationPost` and `binding.coordinationPostId`.
6. Use `upload_thingtime_agent_file` and `publish_thingtime_agent_post` for any
   number of further posts with files. See
   [Posts with files](#posts-with-files).

Coordination uses the existing private-subspace audience rules. The gateway
never changes subspace visibility and refuses further work if it is no longer
private. An owner deliberately changing visibility later retains the normal
product behavior; reporting does not add a separate visibility lock.
The private-subspace stamp and the membership check keep these posts private; if
the owner later opens the subspace, the posts and their files open with it. A
private-only reporting token can read this exact bound post through reporting
even though its base audience is `tt:all` within the private subspace. This
does not grant access through the general Things API.

Each report requires a UUID-v4 `requestId`. Retrying an uncertain response must
reuse both that ID and the immutable inputs. A different payload with the same
ID is rejected. Completed receipts return their existing result; pending or
ambiguous effects are never blindly replayed. Task operations are serialized.

Saved Actions run through the canonical executor with a trusted operation
policy. Their resolved writes are limited to the bound Character's private
workspace records and configured schema roles. The policy refuses arbitrary
HTTP, credential lookups, nested Action escalation, deletion, foreign targets
and reparenting. The existing HTTP-based `readOverview` Action is not executed
by this write gateway; use the reporting readback tool or the independently
authorized overview read adapter.

## Questions notify the owner

With `api.agent-reporting` 1.4.0, a question that `report` saves with an open
status and no answer gives the workspace owner one `question` notification, in
the bell and as a push. The sender is the task Character with its display name.
The title is the title of the task, and the text is the title and body of the
question; a phone shows about the first 140 characters. A click opens the saved
task page (`pages.taskDetail`) with `?taskId=<the task record>`.

- One question notifies once. A retry of the same `requestId`, a later edit and
  a question that opens again do not notify again. Ask a new question for that.
- An answer, or any report that ends the open status, marks the notification
  read.
- The notification is sent after the report has answered. A slow or failed
  notification never delays or fails the report.
- The owner can turn questions off, or only those of one task, with "Don't show
  again" or in Settings. The question record stays.

The rule is general: `emitQuestionNotification` in
`remix/app/api/utils/notifications/questions.ts` takes the recipient, the
asker, the question Thing and the link, so any feature with questions can use
it.

A chat without a reporting binding can notify the account that it is connected
to with `send_thingtime_notification` (`POST /api/v1/notifications/send`,
`api.notifications-send` 1.0.0). It needs the exact permission
**Send notifications to your own account** (`notifications.send`), which starts
unticked and which no other permission includes. The notification names the
connection, for example Connection “Build server”. The request has no field for
a recipient or a sender.

## Posts with files

With `api.agent-reporting` 1.3.0 and the `agents.publish` permission, a prepared task can publish further ordinary
posts as its own Character in the bound private subspace. Each post has a title,
plain or Editor.js rich text, tags and files of any type. A feed is only a tag:
progress screenshots are posts tagged `agent-screenshots`.

File bytes, bearer tokens and base64 never pass through a tool. The host sends
the file itself to a short-lived signed URL.

1. Measure the file: `wc -c < after.png` and
   `openssl dgst -sha256 -binary after.png | base64`.
2. Call `upload_thingtime_agent_file` with a new UUID-v4 `requestId`,
   `filename`, `contentType`, `sizeBytes` and
   `parts: [{ partNumber: 1, checksumSha256 }]`.
3. Send the bytes with the returned URL and header:

   ```sh
   curl -fsS -T after.png -H "x-amz-checksum-sha256: <header value>" "<url>"
   ```

4. Call `publish_thingtime_agent_post` with a new `requestId`, `title`,
   `richText` or `text`, `tags`, and
   `attachments: [{ uploadId, title, description }]` in display order. It verifies
   the stored files, creates the post and returns it read back.

A file up to 8 MiB is one part. For a larger file, call without `parts` to read
`partSizeBytes` and `partCount`, split the file (`split -b <partSizeBytes>`), and
request up to 20 signed parts per call.

Rules the gateway enforces:

- `upload` and `publish` need two permissions: `agents.report` and
  `agents.publish` (**Publish agent posts and files**). A connection or token
  that already has `agents.report` never gains the second one, and it starts
  unticked on every screen. Without it both operations answer 403. Call
  `login_thingtime` with the exact `accountId` and
  `requiredScopes: ["agents.report", "agents.publish"]`, and use the new account
  ID after the owner approves. `get` with `postIds` needs `agents.report` only.
- The subspace, author and audience come from the binding; a caller cannot name
  others.
- The private-subspace stamp and the membership check are what keep these posts
  private: their own audience is `tt:all` inside that subspace. If the owner
  later opens the subspace, the posts and their files open with it.
- Files are stored under the task Character's own storage account, which has the
  owning account's full allowance. Every task has its own Character, so this
  permission can add to the storage that the owner pays for.
- A Character has no upload approval of its own. The gateway follows the approval
  an administrator gave to the owning account, and returns 403 without it. Files
  count towards storage and pass type detection and moderation as usual.
- A signed URL accepts only the declared length and checksum of one part of one
  file, and expires after about ten minutes. Repeat the same upload call for a
  fresh URL. An unused upload is removed after 24 hours.
- A file belongs to the Character that uploaded it and to one post. Another task
  gets 404, and a second post gets 409.
- The post ID derives from the binding and `requestId`. A retry returns the same
  post, changed inputs return 409, and a removed post is not recreated. These
  posts take no task lock.
- `moderation: "pending"` means the post is saved but others may not see it yet.
  `get_thingtime_agent_task` with `postIds` reads it again.

Treat the signed URL as private until it expires. Never put secrets, tokens,
verification codes or another person's data in a post or picture.

## Failure and recovery

With `api.agent-reporting` 1.2.0, preparation uses atomic relational ACL grants
instead of appending every task Character to a bounded workspace array.
An incomplete preparation returns a distinct resumable state rather than
misreporting all missing initial grants as revoked access. Retry `prepare`
with the same external task identity and unchanged workspace references.
Already completed grants, immutable generation intents and explicit revocations
remain checked; resuming must not re-enable revoked access or create a new
Character. See [relational access](relational-access.md).

Before interpreting a subspace permission failure, read back the exact private
subspace ID and stored slug through supported controls. A display name does not
establish its slug: punctuation such as underscores and hyphens is significant.
Correct a verified target mismatch before diagnosing account access or server
behavior; do not infer a runtime defect from a guessed target.

Missing capability, permission, private reference, membership and Character
liveness are distinct failures. Do not substitute owner posting, public records,
new schemas or a different origin. Complete independent task work while the
specific dependency is unavailable.

Readback exposes safe operation state when a request was interrupted. A failure
proved to precede any data mutation releases its task lock; an ambiguous write
retains its receipt and lock. Do not change its request ID to retry or directly
delete protected records.

With compatible `api.agent-reporting` 1.1.0 or later, a coordination receipt can
reconcile a saved post after text moderation releases it. Inspect `activeOperation`
and retry the original `coordinate_thingtime_agent_task` arguments, including the
same request ID, title, text and renderer. The server does not create or update
the post on this retry. It checks the saved post's exact Character, normalized
content and private subspace projection, confirms authorized reads and anonymous
refusal, and releases the task lock only when the binding and receipt are complete.
A still-pending, blocked, changed, or unverifiable post leaves the operation
unresolved. Readback still reports the active operation even if moderation
temporarily makes a previously bound post unreadable. An interrupted update
without a saved write confirmation stays pending even if the previous post
has the same content. Older initial creates lack that confirmation; only the
deterministic first post created at or after the receipt can qualify, while
the task still holds that request's lock and has no bound post. Saved Action
mutations do not use this coordination recovery path.

## Verification

Run `test:chatgpt`, `test:agent-reporting`, `test:characters`, `test:pat-scopes`
and `test:api-capabilities` from `remix`. The HTTP acceptance runner is
`node remix/scripts/agent-reporting-acceptance.mjs --scoped-reconnect` after a
Node-server build. It verifies actual reporting through the upgraded MCP grant
using synthetic workspace Things created through the API. To test the broader
reporting lifecycle, omit `--scoped-reconnect` and supply
`AGENT_REPORTING_AUTHORED_THINGS` as an external synthetic saved-workspace
fixture. It uses a disposable replica set, synthetic accounts, normal API
fixture writes and a real OAuth/MCP exchange; no production credential or
personal browser profile belongs in this test.

Local acceptance is separate from the actual connected ChatGPT/Codex path.
After deployment and host tool discovery refresh, verify the selected origin,
the existing private saved workspace, distinct Character, lifecycle record
readback and reuse on a subsequent MCP call. A missing authorization upgrade or
host tool refresh is a remaining acceptance dependency, not a successful run.
