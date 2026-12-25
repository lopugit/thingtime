# Agent GET requests and access requests

Some agents can only open URLs. They cannot set headers, send a body or use
POST, PATCH or DELETE. Two features let them use Thingtime anyway:

1. **The `-get` layer** (`api.get-layer` 1.0.0). Every documented
   `/api/v1/<endpoint>` also answers `GET /api/v1/<endpoint>-get?payload=…`.
2. **Agent token requests** (`api.user-request-token` 1.2.0,
   `api.user-request-token-status` 1.1.0, `api.tokens-requests` 1.2.0). An
   agent asks a user for a token with one link. The user gets a notification
   on every device, ticks what the token may do, and the agent collects the
   token.

Both sit on the existing personal access token (PAT) system, scopes,
`onlyCreatedThings` sandbox, visibility fence, use accounting and rate limits.
No separate credential type or authorization path exists.

## For agents: ask, wait, use

```text
1. Ask (anonymous):
   GET /api/v1/user-request-token-get?payload={"user":"ada","name":"Research agent","reason":"Save my reading notes"}
   → 201 { requestId, secret, statusUrl, pollAfterMs, expiresAt, message }

2. Poll statusUrl every pollAfterMs (5 s) until it is no longer pending:
   GET /api/v1/user-request-token-status-get?payload={"secret":"<secret>"}
   → { status: "pending" }
   → { status: "denied" }
   → { status: "approved", token, tokenInfo, usage: { whoAmI, listThings, createThing, uploadFile } }

3. Use the token on any endpoint:
   GET /api/v1/tokens/self-get?payload={"token":"<token>"}
   GET /api/v1/things-get?payload={"token":"<token>","thingtime":"data"}
   GET /api/v1/things-get?payload={"token":"<token>","method":"POST","body":{"thingtime":["data"],"crystal":{"note":"hi"}}}
   GET /api/v1/lopu/network-get?payload={"token":"<token>","method":"POST","body":{…}}   (needs lopu.chat)
```

Optional ask fields: `secret` (at least 24 URL-safe characters; send your own
so a retry after a lost reply returns the same request instead of a second
one), `presets` (any of `create`, `read-write-all`, `read-write-new`,
`specific-things`; the 1.0.0 single `preset` still works), `scopes` (exact
permissions from the token scope catalog, for example
`["things.read","lopu.chat"]`; unknown ids are refused), `things` (thing ids),
`expiresInMs` and `maxUses`. Ask for every permission the job needs: an agent
that will call Lopu should include `lopu.chat`. The ask only pre-fills the
owner's popup; the owner decides. Keep `secret` private:
anyone holding it can collect the token once it is approved. A pending ask
expires after 24 hours, and a decided one is removed 24 hours after the
decision.

Normal POST forms also exist: `POST /api/v1/user-request-token` and
`GET|POST /api/v1/user-request-token-status`.

## The `-get` payload

`payload` is a JSON object, URL-encoded or base64url-encoded. Reserved keys:

| Key | Meaning |
| --- | --- |
| `token` | A PAT with GET links on (`allowGet`). Forwarded only as `Authorization: Bearer`. Optional for endpoints that answer anonymously. |
| `method` | The underlying verb: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`. |
| `body` | The JSON body of the underlying call. |
| `query` | Extra query parameters of the underlying call. |

Every other key is an argument: query parameters for a GET, body fields for any
other verb. Without `method`, a `body` means POST; bare arguments stay a read
when the route has a GET form, so a typo cannot turn a list into a create.

Safety rules in `remix/app/api/utils/http/getLayer.ts`:

- Cookies and other ambient credentials are never forwarded, and `Set-Cookie`
  is stripped. A link embedded in a page cannot act as the visitor, and a link
  can never sign a browser in.
- Only allowGet tokens are accepted, because the URL carries the credential.
  Agent-approved tokens always have it on.
- Families that handle raw credentials or sign-in ceremonies are refused with
  403 `get_layer_refused`: auth, login, OAuth, FedCM, credentials, passwords,
  vault, mongodb, deployment-links, integrations and crypto.
- Replies are `private, no-store`, `Referrer-Policy: no-referrer`,
  `X-Robots-Tag: noindex` and readable from any origin. They carry
  `X-Thingtime-Get-Method` and `X-Thingtime-Get-Target`.
- The rebuilt request runs through the same Nitro dispatcher as a direct call,
  including scopes, use accounting, rate limits, data-plane selection and
  error logging.

Twin registration: `apiV1GetRouteKeys` in `remix/app/docs/apiDocs.ts` feeds
Nitro's explicit route table, and `remix/server/routes/api/[...].ts` serves
`-get` paths through `serveGetLayer`. Documenting an endpoint registers its
twin.

## Uploading a file with links

`GET /api/v1/files/upload-get?payload=…` (`api.files-upload` 1.0.0) saves a file
whose bytes travel in the link. The token needs `things.create` (Create), and
the account must be approved for private uploads. The file appears as a private
file at the top level of the owner's My Things.

```text
Text file, one link:
  {"token":"<token>","requestId":"notes-1","filename":"notes.md","text":"# Hello"}
  → { done: true, file: { id, name, size }, sha256, url }

Binary file, one link (base64 or base64url):
  {"token":"<token>","requestId":"dot-1","filename":"dot.png","data":"iVBORw0KGgo…"}

Larger file, numbered parts in any order:
  {"token":"<token>","requestId":"photo-1","filename":"photo.jpg","part":1,"parts":3,"data":"…"}
  → { done: false, received: 1, parts: 3, missing: [2, 3], missingCount: 2, expiresAt }
  … the link that completes the set returns done: true with the file.
```

- Choose one new `requestId` per file. Keep `requestId`, `filename`, `parts` and
  `sha256` the same on every part. Parts can be different sizes.
- Every link is safe to open again. The same content returns the same file;
  different content under a used `requestId` is refused with 409. When a reply
  says `retryable: true`, or never arrives, open the same link again.
- Optional `sha256` (hex, whole file) makes the server check the content. A
  mismatch saves nothing and returns 422 with the hash it received.
- Percent-encode the JSON, or base64url-encode the whole payload. In `text`, an
  unescaped `+` arrives as a space, so it must be `%2B`. `data` tolerates it.
- File size is limited only by account storage. Link length is limited by the
  network: on 22 December 2026 thingtime.com accepted links of 32,000
  characters and its host refused 48,000 with 414. Many agent tools accept
  less, so parts of about 20,000 characters or fewer are safe. The same
  endpoint accepts a normal JSON POST with about 4 MB per part.
- Each link spends one token use and counts toward the account's upload parts
  per minute. An agent sending a large file needs a token without a small
  `maxUses`.
- Links are recorded in logs and browser history. Do not upload secrets this way.

The reply is the token's record of the file. Files are a protected kind that
takes no token grants, so a token fenced to its own things cannot look the file
up again later. Public-only and hidden-only tokens are refused, because
the file starts private; app grants are refused too. The bytes themselves are
downloaded by the owner's session, not by a token.

How it works: `api/utils/files/linkUpload.ts` keeps parts of a multi-part file
as `file-upload-staging` control Things for up to 24 hours. The part that
completes the set runs the normal attachment lifecycle (quota, checksums, type
detection, moderation) and the normal file commit, then removes the parts.

## For users: approving a request

The notification ("Agent request — please click here to approve or deny
request.") opens `/agent-requests?request=<id>`, which pops the approval dialog.
Every option is a tick box. Tick as many rules as the agent needs; the token
gets the union of their scopes:

| Rule | Scopes | Read fence |
| --- | --- | --- |
| ✨ Can create new data | `things.create` | n/a (no read scope) |
| 🗝️ Can read and write all user data | `things` | none |
| 🧸 Can read and write only new data | `things` | `onlyCreatedThings` + `sandboxReads` |
| 🎯 Select specific things | `things.read`, `things.update` | `onlyCreatedThings` + `sandboxReads`, plus grants on the picked things |
| 🔑 Use an existing token | unchanged | unchanged; its GET links are turned on |

A broader rule shows a narrower one as "Included by …" (✨ under 🗝️ or 🧸).
🗝️ and 🧸 contradict on the fence, so ticking one unticks the other. 🔑 is
exclusive: it reuses a token instead of minting one.

**Permissions** (collapsed, "Permissions · …") lists every scope in the shared
catalog as a tick box, with Tick all and Untick all. Ticking a rule ticks its
scopes; ticking or unticking a scope adjusts the result directly, so the owner
can add `lopu.chat` to 🧸 or narrow 🗝️ to `things.read`. Explicit ticks are
what the token gets.

**Customise** (collapsed) sets expiry (default 30 days), maximum uses, audience
tick boxes (public, private, or private-only/hidden; at least one stays ticked)
and the write and read fences as tick boxes. The page and dialog are editable
Builder blocks (`components/AgentRequests/agentRequestBlocks.ts`). Revoke a token
at any time in Settings → Token minter; the status link then reports
`tokenStatus: 'revoked'` and returns no token.

Notification type `agent-request` (category system) is delivered urgently to
every device. Its email copy is off by default and can be muted per type.

## Feature capability scopes

Every grantable permission is one row of the permissions table
(`remix/app/api/utils/auth/permissions.ts`): the account Things family
(`things`, `things.read`, …), `agents.report`, and the feature capabilities
`agents.publish` (`api.tokens` 1.4.0), `actions.run`, `lopu.chat`, `lopu.voice`
and `lopu.recordings` (`api.tokens` 1.3.0), and `notifications.send` (`api.tokens` 1.5.0), which
lets a token notify its own account through `/api/v1/notifications/send`. Capabilities are exact: only the literal id grants them, never `things`
or a parent.

A PAT with a capability is accepted by the routes that check it through
`getScopedActor` (`auth/scopedUser.ts`): Lopu chats, chat reply, update,
delete and network (`lopu.chat`), voice session, capture and reply
(`lopu.voice`), recordings (`lopu.recordings`) and Action runs
(`actions.run`). Bearer or `-get` only; each request consumes one use. Action
runs keep the token's Things fences and never prepare browser Actions.

`agents.publish` is checked by `/api/v1/agents/reporting` through
`resolveThingsActor`, together with `agents.report`: the `upload` and `publish`
operations need both, and every other operation needs `agents.report` only. A
token that exists already never gains it. See
[Posts with files](agent-reporting.md#posts-with-files).

A run of an Action follows the token's permissions (`api.actions-run` 1.52.4),
for an access token and a connected app alike:

| The Action | Needs |
| --- | --- |
| one of the owner's own | `actions.run` |
| anyone else's, Thingtime's included | `actions.run` and every permission it declares |
| called by another Action | the same check, for that Action |

Each of these Actions must also be approved by the owner
(`api.actions-run` 1.55.0). What the owner or a token with `actions.run` and no
limit saves counts as approved, until somebody or something else changes it. A
token with a limit may also run, directly, an Action that it wrote itself, while
the Action holds exactly what that token wrote. A run that waits answers 409
with `reason: "review_needed"`, a `path` for the owner and the document ids. Tell
the owner to open that path; do not repeat the run by yourself.

The declared capabilities `things.read`, `things.create`, `things.update` and
`things.delete` need the permission of the same name, and `actions.invoke` needs
`actions.run`. A token also needs all of them to save or change an Action
(`api.things` 1.86.4). A rename needs `things.update` only. A missing permission
answers 403 and names it.

Lopu follows the token's scopes (`api.lopu-chats-reply` 1.29.1). `lopu.chat`
carries the conversation and the network tools. Things need their own
permissions, and Lopu then answers as the direct route does, with the token's
read limits, audience and name rules:

| Ask Lopu to | Also needs |
| --- | --- |
| read, search or list Things, or use attached Things | `things.read` |
| create a Thing, page, Component, Action, schema or data | `things.create` (`things.read` too for a saved schema) |
| change a Thing | `things.update` (`things.read` too for a page or Component) |
| delete a Thing | `things.delete` |
| comment | `things.comment` |
| run an Action, install an app, use reminders, notifications or files | the owner's full session |

A token confirms its own changes with the grant in the reply. The token is
checked again before every tool. A turn reads the messages of the owner and
those of the credential that asks: a token by its id, an app by its client id.
Messages of other credentials stay out, with their files and tool receipts. The
owner's own turn reads only the owner's messages, also when a tool looks for them. A reply is continued by the one that asked for it (409 for anyone else). Personal instructions are used only for the
owner's own session. Chats and recordings keep to the read and change limits
of the credential, and voice writes into a chat that the credential started. Sending a recording to Lopu
(`send-to-lopu`) needs the owner's own session.

Each row has a column per screen. The `token` column feeds Settings → Token
minter, the agent-request popup, the MCP connection page and token request
validation (`PAT_SCOPE_CATALOG` in `patScopes.ts`). The `app` column feeds
"Login with Thingtime" consent and `/api/v1/oauth/scopes` (`APP_SCOPE_CATALOG`
in `apps/scopes.ts`, where account permissions appear as `account.<id>`). Route
guards accept only ids from the table. To add a permission, add a row and the
route's guard; every screen shows it, and `permissions.test.ts` checks the
screens and guards (AI_ALL.md, "One permissions table for every token-creation
screen").

## Read fence (`sandboxReads`)

`onlyCreatedThings` limits writes to things the token created or was granted.
`sandboxReads` (new in `api.tokens` 1.2.0) also limits reads: get, list and
search show only things the token created or was granted through a
`tt:token/<jti>` relational ACL row. The owner's other things are invisible,
even public ones. Proofs are prepared in batched queries in
`things/relationalAcl.ts` and the fence fails closed. The token minter offers
the same switch ("Reads only its granted things 🙈").

The read limits (`sandboxReads` and the audience) also hold inside an Action
run. A token runs only the Actions it can read. A search in a run covers the
Things the token can read, and `things.ensure` keeps a row of the token's own
when it cannot read the shared one. To let a limited token run an Action, share
the Action and the schemas it uses with the token.

Writes by id follow the same limits (`api.things` 1.86.5), on every route that
changes, deletes or shares a Thing and for the folder of a new or moved Thing:

| The token | Answer |
| --- | --- |
| has a read limit, and the Thing is outside it | 404, as for an id that does not exist |
| has no `things.read`, and changes content | 200 with `id`, `thingtime`, `timelineHeadId` and dates |
| has no `things.read`, and changes who can see the Thing | 403 |
| made the Thing, or was granted it | the whole Thing |

A connected app without the read permission follows the same rows. In a run, a
`things.update` step gives the short answer too, unless the Action declares
`things.read` (`api.actions-run` 1.52.5).

## Names a limited token may save

Some Things answer to a name: an Action, Component or page to its key, a schema
to its name, a page to its route, and an app folder to `metadata.suiteKey`. A
token with `onlyCreatedThings`, `sandboxReads` or one audience, or without
`things.update`, may save such a
name, or choose it as the id of a new Thing, only when no other Thing of the
owner carries it, or when the token may change every Thing that does. A token
that may only create (no `things.update`) cannot reuse a name, also not one of
its own Things and not one of a Thing you granted to it, so it cannot save a
second version. The names of built-in apps, `siteRoute` and the `site-global` page are not available to
it. Anything else answers 403 with one text, whether or not the token can read
the other Thing.

The check runs on every save (`things`, `things/update`, `things/acl` and the
GET bridge), so it also refuses an update that keeps a name the owner has used
since. A Thing that already carries a built-in name keeps it, so the owner can
let a token change a part of an installed app. Tokens without a limit and
the owner's sessions are not checked (`api.things` 1.86.2).

An app connected through Login with Thingtime follows the same rule when it may
only create, or when it holds only its own data (`app-data`), so it may be
refused a name that its owner uses. An app that holds only its own data can
still save its own existing schema under the same name. No limited token or app
can add a name that is the id of somebody else's Thing of that kind. An app or
an MCP connection that may change all account Things counts as a token without
a limit. A person who may edit a Thing of somebody else cannot add,
change or remove its name, and can raise its `version` only when the owner has
no other Thing with that name, or shares that one for editing too. Code:
`remix/app/api/utils/things/tokenNames.ts`.

## Which Thing answers to a name

When several Things of one owner hold the same name, one order says which of them
answers (`api.things` 1.87.0). A Thing made by a token that cannot read or change
everything its owner can, or made as an app's own data, gives way to any other
holder. It answers only when nobody else holds the name, also when it has a higher
version. The owner reads `givesWay: true` on it. To use such a Thing in place of
the older one, the owner renames or deletes the older one, or saves the new
content in it. Then come the highest version, the newest one and the smallest id.

A reference that is the id of such a Thing means it only when its owner has
nothing with that name. When only such Things hold the name, the first of them in
this order answers, not the one with the id.

A limited token cannot change the key or name of an Action, Component, schema or
page that it did not make: the answer is 403 (`api.things-update` 1.46.5 too). It
can still change the content, and it can rename what it made. Code:
`remix/app/api/utils/things/nameOrder.ts`.

## Choosing the id of a new Thing

A create may name the id of the new Thing. The id of a deleted Thing stays with
its account (`api.things` 1.87.1). Another account gets the answer of an id that
is in use: POST 409, PUT 404. The owner, and a token without a limit, can create
it again or recover it from History. A limited token, or an app that holds only
its own data, can use the id again for a Thing that it made, or deleted and may
also change. Leave the id out to get a new one. Code: `chosenIdWasUsed` in
`remix/app/api/utils/timeline/publishedHead.ts`.

## What a limited token may reference

A page, Component or Action shares its owner's parts with its readers. A token
with `sandboxReads` or one audience, or without `things.read`, may therefore only
add a reference to a Thing or file that it can read itself, or that everybody can
read. This covers controls, sources, embedded parts, schemas, steps, capabilities,
arguments and files, on every route that saves (`api.things` 1.86.3). A missing
Thing answers the same 403. When the token changes the audience, the rule holds
for every reference in the document, and in the owner's documents attached to it
that share its audience. A control whose Action is chosen by a value
is for the owner's full session. A schema that a capability only names as a label
may be saved, and is not shared.

After such a save the document records which parts it shares: those it had, what
that token created itself, and what any later save adds. A name that finds
another Thing later does not share that Thing; add it again in a full session, or
make it public. The API does not return the record. Copies, exported files and
recovered Things keep it. Documents saved before `api.things` 1.86.3, and
documents that no such token saved, have no record and share every part of their
owner. Code: `remix/app/api/utils/things/sharedParts.ts` and `recordSharedParts`
in `remix/app/api/utils/actions/sharedComposition.ts`.

## Where the code lives

| Concern | Path |
| --- | --- |
| `-get` contract, parsing, request rebuild | `remix/app/api/utils/http/getLayer.ts`, `getLayerContract.ts`, `getLayerServe.ts` |
| Permissions table (single source) | `remix/app/api/utils/auth/permissions.ts` |
| Token scope catalog and tick-box helpers | `remix/app/api/utils/auth/patScopes.ts` |
| Capability admission for PATs | `remix/app/api/utils/auth/scopedUser.ts`, `patTokens.ts` (`resolvePatCapabilityActor`) |
| File upload by link | `remix/app/api/utils/files/linkUpload.ts`, `routes/api/v1/files/upload/` |
| Request presets and parsing (pure) | `remix/app/api/utils/agents/tokenRequestCore.ts` |
| Request storage, decisions, token issue | `remix/app/api/utils/agents/tokenRequests.ts` |
| Routes | `routes/api/v1/user-request-token/`, `user-request-token-status/`, `tokens/requests/` |
| Names a limited token may save | `remix/app/api/utils/things/tokenNames.ts` |
| References a limited token may save | `remix/app/api/utils/things/sharedParts.ts`, `actions/sharedComposition.ts` |
| Read fence | `remix/app/api/utils/things/relationalAcl.ts`, `things.ts`, `auth/patTokens.ts` |
| Page and dialog | `remix/app/components/AgentRequests/*`, `remix/app/routes/agent-requests.tsx` |
| Rate limits | `agent-requests.*` in `remix/app/api/utils/rateLimit/config.ts` |

Storage is the home `authOtps` satellite; see FUNDAMENTALS §3 "Agent token
request control state".

## Tests

- `npm --prefix remix run test:agent-requests`: `-get` parsing and safety,
  presets and parsing, the popup view model, and the read fence.
- `test:api-capabilities`: every documented action has a `-get` twin except the
  refused families, and the new contracts publish independently.
- `test:pat-scopes`: the permissions table against every screen and guard,
  capability exactness and the tick-box helpers.
- `test:desktop-oauth`: PAT capability admission (`scopedUser.test.mjs`).
- `test:agent-requests` also covers file upload parsing, parts, retries, refusals
  and the link route.
- `test:notifications`, `test:things`.
- Manual and real-API checks: TESTING.md, "`-get` layer", "Token read fence"
  and "Agent token requests".
