# PR 1598: `-get` API layer and notification-approved agent token requests

Branch `claude/cool-johnson-oojc6n` → `main`.
[PR #1598](https://github.com/lopugit/thingtime/pull/1598).
Runbook: [agent GET requests](../docs/agent-get-requests.md).

## Request

Add an API layer where every action has a `-get` suffix and can be called with
a `payload` query parameter carrying a `token` from the user's token minter.
Agents ask for a token with
`GET /api/v<n>/user-request-token-get?payload={"user":"<username>"}`. The user
gets a notification on all devices ("Please click here to approve or deny
request."), which opens a popup where they mint a token with one of these rules
or choose an existing token:

- can create new data
- can read and write all user data
- can read and write only new data
- select specific things

The goal is easy agent use from environments with only GET requests, and easy
authentication for the user.

## Decisions

| Decision | Why |
| --- | --- |
| A generic `-get` twin for every documented endpoint, served by the same Nitro dispatcher | One transport adapter instead of a per-feature bridge. Scopes, use accounting, rate limits and data-plane selection stay identical. The older `/api/v1/get` bridge keeps working. |
| Twins derive from the docs registry (`apiV1GetRouteKeys`) | Documenting an endpoint already registers it; a capability test asserts every action has a twin. |
| The token is forwarded only as Bearer; cookies are never forwarded; `Set-Cookie` is stripped | A link embedded in a web page must not act with a visitor's session (CSRF), and a link must never sign a browser in. |
| Only allowGet tokens work on `-get` | The URL carries the credential and lands in logs and history, so it remains a per-token opt-in. Agent-approved tokens always have it on. |
| Raw-credential families are refused (auth, login, OAuth, FedCM, credentials, passwords, vault, mongodb, deployment-links, integrations, crypto) | Passwords, OAuth codes, vault secrets and connection strings must not travel in URLs. |
| Without `method`, bare arguments stay a read when the route has a GET form | A typo can never turn a list into a create. |
| Requests are stored in the home `authOtps` satellite (`agent-request-v1`) | Reuses the existing unique challenge, `userId` and TTL indexes. No new collection or index (FUNDAMENTALS §3). |
| An optional agent-chosen secret; the challenge is its SHA-256 | Retries after a lost reply return the same request and send no second notification. The secret is the only way to collect the token. |
| The token string is never stored; the status route re-signs it from the live session | A database read never discloses a usable credential, and a revoke stops every copy. |
| The owner's decision response never contains the token | Only the agent that asked can collect it. |
| A claim state machine: pending → approving (CAS) → approved/denied, with stale-claim recovery after 2 minutes | Competing devices cannot double-mint, and a crash mid-approval does not wedge the request. A failure after minting revokes the new token. |
| Presets map onto existing PAT scopes plus the new `sandboxReads` read fence | "Only new data" and "specific things" really hide the owner's other things on reads, not just on writes. |
| `sandboxReads` uses relational `tt:token/<jti>` ACL rows with batched proofs, failing closed | Follows the relational-ACL model and works for get, list and search. |
| An existing-token approval turns its GET links on | The agent can only use GET, so a token without them would be useless to it. |
| Notification type `agent-request` (category system, urgent, email off by default) | Push and in-app on every device. Email is opt-in because asks are anonymous. |
| Per-IP and per-target rate limits on asks | Anonymous asks must not become a notification-spam vector. Owners can also mute the type. |
| The page and dialog are editable Builder blocks (`SettingsDocumentHost`), with Customise collapsed | Repo rules on individually editable blocks and collapsed multi-section interfaces. |

## Debugging rounds

1. TypeScript narrowing for `number | Fail` in request parsing: fixed with an
   `isFail` type guard.
2. Status and usage links used the internal Nitro origin. They now use
   `resolvePublicOrigin(request)`; TESTING.md covers this bug class.
3. The Playwright check timed out because repeated end-to-end runs exhausted
   the per-IP ask limit. That was the limit working as intended; the scripts
   now use a distinct forwarded IP per run.
4. The page heading sat under the fixed nav. The route now uses the canonical
   `PageShell` clearance; TESTING.md covers this.

## Evidence

- Unit: `test:agent-requests` (24), `test:api-capabilities` (223),
  `test:notifications`, `test:pat-scopes`; typecheck, `typecheck:ratchet` (0)
  and full lint (0 errors). All re-run after merging `main`.
- Real-API flow against a disposable Mongo 7.0 replica set and the dev stack:
  ask, idempotent retry, notification, a token refused as decider, approve,
  collect, `-get` reads and writes, read fence, cookie ignored, refused family,
  specific things, deny, existing token, revoke, and unknown user or secret.
- Browser at 1280px and 390px: deep-link popup, presets, thing search,
  Customise, approve and cancel, no overflow, no page errors, and Builder edit
  mode selecting nested blocks.

## Remaining acceptance

- Native push display on physical iOS and macOS devices was not exercised. The
  in-app notification was verified through the real API; the APNs deep link to
  `/agent-requests` was not tested on a device.
- Run the deployed preview flow once the Vercel preview is ready.
- `aclMutationTimeline.test.mts` fails identically without this change; it was
  not caused by this PR.
