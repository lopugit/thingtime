# App permissions and outside requests

Date: 2 January 2027. Status: evidence and questions. Nothing here is built. The plan is [App permissions and outside requests](../PLAN/app-permissions-and-outside-requests.md).

Code was read on `main` at `89aca78b5e`. Paths are under `remix/app/` unless they start with `remix/`. Check line numbers again before building.

## The request

The owner, 2 January 2027, after the review of pull request #2025 (free map providers added as server code), verbatim:

> why do server connectors need to be added to the codebase ? What kind of server connectors? 😮
>
> Thingtime builder blocks should be able to run arbitrary logic via a simple reusable builder action which runs on the server, which already exists, I'm not sure why new endpoint specific code needs to be added for this...?
>
> And Thingtime builder blocks should be allowed to make requests from the client, they should just have a permissions approval prompt the first time you load the app which makes the user tick options for read/write/execute permissions for all granular data and paths that an app will have access to on your thingtime account, and also granular permissions for the endpoint url's that an app will make requests to either from client side or from actions running on the server.. Can you please correct the route planner agent on this note and get it to implement this more generic system please with everything I mentioned implemented please?
>
> "A saved page cannot hold a secret key. Keys stay in the Vault and only the server reads them."
>
> A saved page should be able to access secret keys though which have been shared and permissions allowed from the user? 😮
>
> Basically the client and server actions should be able to run the same code logic builder blocks, but obviously client side will have CORS type things which may need actions to be run on the server if CORS is strict on some providers

Read as four requirements:

1. No provider-specific or endpoint-specific server code for an outside service. A provider is a saved Action that an app author composes.
2. One request step that reaches an outside address. The same step runs in the browser and on the server. The server is the way out when a provider's CORS rules refuse the browser.
3. A permission prompt the first time a person loads an app. It has tick boxes for read, write and execute on each piece of data and each path of their account that the app uses, and for each endpoint URL the app calls, from the browser or from a server Action.
4. An app can use a Vault key that its owner shared and allowed in that prompt.

## What led here

Pull request #2025 added `provider` as an input of `/api/v1/maps` and a folder `api/utils/maps/providers/` with one module each for Photon, Geoapify and openrouteservice. Each new provider would have been another code change and another release. That is the pattern the owner rejected. #2025 is on hold.

## What exists today

### Action steps

- The step kinds are `http.request`, `lookup`, `things.create`, `things.ensure`, `things.get`, `things.search`, `things.update`, `things.delete`, `actions.invoke`, `compute`, `each`, `fail` and `return` (`schemas/registry.ts:1630-1644`).
- A browser Action may use `http.request`, `compute`, `fail`, `return`, `actions.invoke` and `each` (`schemas/browserActions.ts:11`). The browser refuses `lookup` and `things.*` (`components/Actions/browserActionRuntime.ts:264`).
- The browser runs steps in `executeBrowserAction` (`components/Actions/browserActionRuntime.ts:91`). The server runs them from `routes/api/v1/actions/run/_run.tsx:28` in `api/utils/actions/execute.ts:649`.
- Expressions (`ttExpr`, `compute`) use a closed list of functions with a work budget and no `eval` (`schemas/actionExpressions.ts:1-22`). There is no step that runs author code.
- A server run has 285 seconds in all and 5 seconds for one uninterrupted calculation (`utils/workGuard.ts:18`, `:9`). An Action also carries its author's own limits for time, operations, depth, child Actions, input bytes and result bytes (`schemas/registry.ts:1685-1697`).

### `http.request` reaches only Thingtime's own API

- The path must match `/api/v1/…` (`schemas/browserActions.ts:13-16`). The literal method and path must be in the endpoint list of the named capability, and the step names a `feature` and a `minimumVersion` (`schemas/registry.ts:6742-6745`, `:6885-6889`).
- The browser host sends it to the same origin, with the person's session, and refuses a redirect (`components/Actions/browserActionHost.ts:27`, `:38-46`). A step cannot set a header (`schemas/browserActions.ts:21-23`).
- It runs only in the browser. On the server the step does not exist.

### `lookup` is the one outside call, and its providers are a code list

- `ACTION_LOOKUP_PROVIDERS` holds one provider, `google-geocoding` (`schemas/actionLookups.ts:3-5`). The rule in that file is "Authored actions select a provider, never a URL".
- The step carries a literal `credentialId` (`schemas/registry.ts:6899-6905`). The server requires that the runner owns the Action and then reads the key with `revealUserVaultValue` (`api/utils/actions/execute.ts:687-693`).
- The host is fixed in code, with its own time and size limits (`api/utils/actions/lookup.ts:3-22`).
- Neither `http.request` nor `lookup` has a permission behind it (`api/utils/actions/actionPermissions.ts:5-13`).

### Who an Action runs as

- **Ordinary run.** The person who runs it (`api/utils/actions/execute.ts:75-78`). A control in a page resolves only Actions that the runner owns (`:268-276`).
- **Shared read-only run.** The viewer is an empty identity (`:1199`). Only `return`, `compute`, `fail`, `things.get`, `things.search`, `actions.invoke` and `each` are allowed (`api/utils/actions/sharedCompositionCore.ts:92-93`). Browser Actions are refused (`execute.ts:1245`).
- **Delegated run.** The owner's authority, inside a run grant, an approved scope and a hash of the program (`api/utils/actions/delegatedRun.ts:108-125`). The scope is `{read, create, update}` by schema, folder, ids and fields (`api/utils/actions/runScope.ts:27-30`).
- **App data run.** The visitor's authority, confined to one private folder, after the visitor agrees (`api/utils/actions/appDataRun.ts:18-25`, `:163`).
- **Approval of content.** One protected row per person and document, compared by a hash of the content (`api/utils/things/contentApproval.ts:12-28`, `:208`). It covers webpages, Components, Actions, Builder app folders and schemas with a render (`:54-60`). The run path checks it for the Action, its children and what the page drew (`execute.ts:353-356`, `:1150`, `:1270`; `api/utils/actions/renderedRun.ts:74`). A refusal is 409 `review_needed`.

The three run kinds for other people are planned in [Run grants, per-item sharing and roles](../PLAN/run-grants-and-item-sharing.md). This note builds on that plan and does not change it.

### Grants and agreements that already exist

- **Per person and per app.** `api/utils/things/appConsent.ts` stores an agreement as a protected `acl-entry` row that the visitor owns, with `family: 'consent'`, and the app root as its target (`:35-67`). The purposes are `page-load` and `app-data` (`:15`). `appRootOf` derives the app from the page: the top-level folder when it is a Builder app, otherwise the page itself (`:36-39`). The page never supplies it. The route is `/api/v1/things/app-consent`.
- **Other families of `acl-entry`.** `run-scope` (`api/utils/actions/runScope.ts:147`) and `approval` (`api/utils/things/contentApproval.ts:113`). The kind is protected (`schemas/registry.ts:4459`).
- **Login with Thingtime.** `/api/v1/oauth/scopes` returns `APP_SCOPE_CATALOG`; a grant is a live session with `purpose: 'app'` (`api/utils/apps/grants.ts:24-38`). This is for outside apps that hold a token. It is not the prompt of a saved Builder app.
- **Prompts today.** No dialog opens the first time a person opens a saved app, and nothing asks about an endpoint. `page-load` is an inline notice with a button (`components/Builder/pageDelegation.tsx:85-116`). `app-data` asks at the first press (`components/Builder/pageAppData.tsx:103-105`). Demos and posts confirm the first press of each Action (`components/Actions/ActionRunConfirm.tsx:9-20`).

### The permissions table

- One row is `{key, emoji?, title, description, token?, app?, share?}` (`api/utils/auth/permissions.ts:29-57`). `PAT_SCOPE_CATALOG` comes from the `token` column and `APP_SCOPE_CATALOG` from the `app` column.
- `permissions.test.ts` asserts that each screen offers exactly its column, that every id a guard checks is in the table, and that every capability row gates a route.
- A token's limits are `onlyCreatedThings`, `sandboxReads` and `visibility` (`api/utils/auth/patTokens.ts:294-311`). There is no limit by folder or path.

### Keys

- **Personal Vault.** Private `data` Things, encrypted and bound to owner and id (`api/utils/lopu/userVault.ts:73-87`). `revealUserVaultValue(ownerId, id)` filters by owner (`:117-134`). Lists never return a value.
- **Use by a route.** `/api/v1/maps` takes a `vaultId` from the caller and reads that key for the signed-in person (`api/utils/maps/mapbox.ts:41-46`).
- **Sharing.** A personal Vault entry cannot be shared with another account or with an app. Two narrow cases exist: members of a service workspace use the workspace owner's map keys by fixed names (`api/utils/serviceWorkspaces/maps.ts:11-46`), and the Password manager shares vaults and items through `password-grant` Things (`api/utils/passwords/access.ts:10-29`), which no Action uses.
- **Reveal.** `/api/v1/vault/reveal` needs the same origin, a fresh password or passkey and one named entry (`routes/api/v1/vault/reveal/_reveal.tsx:31-106`).

### Requests that the server already sends to outside addresses

`lopuNetworkRequest` (`api/utils/lopu/network.server.ts:8`) is the helper to build on. It accepts HTTPS on port 443 only, resolves the name, requires every answer to be a public address, connects to the address it checked, follows no redirect and sends no Thingtime cookie. Its parser (`api/utils/lopu/networkCore.ts:7-43`) and its size and type limits were chosen for Lopu's own tool, so the shared part has to be separated from those choices. Its route needs `lopu.chat` (`routes/api/v1/lopu/network/_network.tsx:10`).

Other helpers fetch outside addresses for link previews, connections, deployments, model providers and website icons. They each carry their own rules and are not general.

### What the browser may connect to

- The site's Content-Security-Policy is built in `remix/scripts/csp.mjs:57-90`. Its `connect-src` is a fixed list.
- A saved page holds no script (`schemas/registry.ts:1567-1569`). The only code that can send a request for a page is Thingtime's own runtime.
- A separate frame already runs generic compiled code with an opaque origin and no network (`platformRuntimeCsp`, `remix/scripts/csp.mjs:165-174`). It shows that a frame with its own policy is an established pattern here.

### Route solving

The solver already takes a table of costs: `RouteCosts {seconds, meters}` (`api/utils/maps/routeCalculation.ts:9-12`). The API does not. `optimize` reads only `costSource: 'road' | 'straight'` (`api/utils/maps/mapbox.ts:496`) and fetches road costs from Mapbox itself (`:193-231`). Up to 12 stops without rules go to Mapbox's own optimiser (`:595-601`).

### Rate limits

`enforceRateLimit(request, name, identity, options)` (`api/utils/rateLimit/enforce.ts:109`) with names `family.operation` in `RATE_LIMIT_DEFAULTS` (`api/utils/rateLimit/config.ts:13`). Identities in use are `user:<id>`, `user:<id>:action:<actionId>` and `user:<id>:app:<clientId>`.

## What is missing

| Requirement | Missing primitive |
| --- | --- |
| Outside request from an Action | `http.request` cannot name an outside address, and it does not run on the server |
| Same step on both sides | The server has no shared, general request function; the browser has no place that may connect to an arbitrary host |
| Permission per endpoint URL | No grant names an endpoint, and no step is checked against one |
| Prompt on first load | No prompt reads what an app asks for; agreements are two fixed purposes |
| Read, write and execute per data and path | Approved scopes exist for delegated runs only; a person cannot limit an app they run themselves |
| Shared, allowed keys | A key can be used only by its owner, through `lookup` and one provider; there is no link from a key to an app or an address |
| Providers as saved Things | The solver's cost table is not an input of the API |

## Questions the design must settle

These are settled in the plan. They are listed here so a reviewer can check each one.

1. **Who grants.** The person whose account, data and keys are used grants, for each app. A grant names exact addresses. Nothing implies a wider one. An app that asks for more asks again.
2. **What a grant is bound to.** To the app root and the person, as agreements are today. Changed content is already caught by the approval of content, which is bound to a hash.
3. **Server requests.** Public addresses only, checked after the name is resolved and used for the connection; no redirect to another host; no Thingtime cookie or token.
4. **Browser requests.** The main document keeps its fixed `connect-src`. A request frame with an opaque origin and its own policy sends the request. Thingtime's runtime is the only caller.
5. **Keys.** The server puts an allowed key into the request, so page code uses it without reading it. Reading a key in the page is its own tick box, off by default.
6. **Other people's apps.** A visitor's grants are used, never the author's. An author's key reaches a visitor's request only when the author shared it with that app on purpose.
7. **What leaves.** An endpoint grant lets the app send what it can read to that address. The prompt says so in those words. This meets the output confinement question of the run grants plan (its M5b), and the two must agree.
8. **Tokens and connected apps.** Existing tokens were approved to act as the person inside Thingtime. None of them may gain the reach to send data out.
9. **One table.** The prompt's tick boxes come from `api/utils/auth/permissions.ts`, with the tests that the table's section in `AI_ALL.md` requires.

## Not verified

- Nothing was run. Every fact above comes from reading code.
- Whether `compute` has every general function needed to turn a provider's answer into rows. A missing one is added as a general function, never as a provider adapter.
- Whether the map Component can draw a line from data that an Action returns without `/api/v1/maps`.
- The behaviour of an opaque-origin frame against each provider's CORS rules. The plan tests it before it promises it.
