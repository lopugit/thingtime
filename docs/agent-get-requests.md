# Agent GET requests and access requests

Some agents can only open URLs. They cannot set headers, send a body or use
POST, PATCH or DELETE. Two features let them use Thingtime anyway:

1. **The `-get` layer** (`api.get-layer` 1.0.0). Every documented
   `/api/v1/<endpoint>` also answers `GET /api/v1/<endpoint>-get?payload=…`.
2. **Agent token requests** (`api.user-request-token`,
   `api.user-request-token-status`, `api.tokens-requests` 1.0.0). An agent asks
   a user for a token with one link. The user gets a notification on every
   device, chooses what the token may do, and the agent collects the token.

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
   → { status: "approved", token, tokenInfo, usage: { whoAmI, listThings, createThing } }

3. Use the token on any endpoint:
   GET /api/v1/tokens/self-get?payload={"token":"<token>"}
   GET /api/v1/things-get?payload={"token":"<token>","thingtime":"data"}
   GET /api/v1/things-get?payload={"token":"<token>","method":"POST","body":{"thingtime":["data"],"crystal":{"note":"hi"}}}
```

Optional ask fields: `secret` (at least 24 URL-safe characters; send your own
so a retry after a lost reply returns the same request instead of a second
one), `preset` (`create`, `read-write-all`, `read-write-new`,
`specific-things`), `things` (thing ids), `expiresInMs` and `maxUses`. The ask
only pre-fills the owner's popup; the owner decides. Keep `secret` private:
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

## For users: approving a request

The notification ("Agent request — please click here to approve or deny
request.") opens `/agent-requests?request=<id>`, which pops the approval dialog.
Choose one rule:

| Rule | Scopes | Read fence |
| --- | --- | --- |
| ✨ Can create new data | `things.create` | n/a (no read scope) |
| 🗝️ Can read and write all user data | `things` | none |
| 🧸 Can read and write only new data | `things` | `onlyCreatedThings` + `sandboxReads` |
| 🎯 Select specific things | `things.read`, `things.update` | `onlyCreatedThings` + `sandboxReads`, plus grants on the picked things |
| 🔑 Use an existing token | unchanged | unchanged; its GET links are turned on |

**Customise** (collapsed) sets expiry (default 30 days), maximum uses, audience
(all, public or private) and the read fence. The page and dialog are editable
Builder blocks (`components/AgentRequests/agentRequestBlocks.ts`). Revoke a token
at any time in Settings → Token minter; the status link then reports
`tokenStatus: 'revoked'` and returns no token.

Notification type `agent-request` (category system) is delivered urgently to
every device. Its email copy is off by default and can be muted per type.

## Read fence (`sandboxReads`)

`onlyCreatedThings` limits writes to things the token created or was granted.
`sandboxReads` (new in `api.tokens` 1.2.0) also limits reads: get, list and
search show only things the token created or was granted through a
`tt:token/<jti>` relational ACL row. The owner's other things are invisible,
even public ones. Proofs are prepared in batched queries in
`things/relationalAcl.ts` and the fence fails closed. The token minter offers
the same switch ("Reads only its granted things 🙈").

## Where the code lives

| Concern | Path |
| --- | --- |
| `-get` contract, parsing, request rebuild | `remix/app/api/utils/http/getLayer.ts`, `getLayerContract.ts`, `getLayerServe.ts` |
| Request presets and parsing (pure) | `remix/app/api/utils/agents/tokenRequestCore.ts` |
| Request storage, decisions, token issue | `remix/app/api/utils/agents/tokenRequests.ts` |
| Routes | `routes/api/v1/user-request-token/`, `user-request-token-status/`, `tokens/requests/` |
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
- `test:notifications`, `test:pat-scopes`, `test:things`.
- Manual and real-API checks: TESTING.md, "`-get` layer", "Token read fence"
  and "Agent token requests".
