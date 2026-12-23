# Run grants for tokens and connected apps: what the code does today (2026-12-24)

Evidence for milestone M3 of [the run grants plan](../PLAN/run-grants-and-item-sharing.md#m3-tokens-connected-apps-and-the-visitors-own-record).
Read from `main` at `a9a1d60fd8`, after the private app data folder (M5, `3022c5bb3e`) was merged.
No test, type check or server was run. Every statement comes from reading the code. Paths are under `remix/app/`.

**Read this again before building** if `_run.tsx`, `permissions.ts`, `patTokens.ts` or `_acl.ts` changed since that commit.

Words used here: the *owner* owns the Action. The *visitor* is a person the owner allowed to run it. A *delegated run* uses the owner's authority inside the scope the owner approved.
A *credential* is a personal access token (PAT) or a connected app's token. An MCP connection holds a PAT.

## How a run is admitted

| Step | Where | What it does |
| --- | --- | --- |
| Admit the caller | `routes/api/v1/actions/run/_run.tsx:24` | `getScopedActor(request, 'actions.run')`. A credential without that permission counts as signed out. |
| Refuse a delegated run without a full session | `_run.tsx:52-53` | 401 when signed out, 403 for a token or app. |
| Check the account | `_run.tsx:125-126` | Ordinary accounts only. No temporary account, Character or custom database. |
| Limit per visitor and Action | `_run.tsx:128` | Counted per person, not per token. |
| Run | `_run.tsx:130` | `runDelegatedAction` in `api/utils/actions/delegatedRun.ts:125`. |
| Check again before every step | `delegatedRun.ts:155-158` | Grant, group, scope revision and program. |

- Without a grant, a delegated request that names a `sharedRoot` continues as today's read-only shared run (`_run.tsx:131-133`).
- An app data run needs a full session and Thingtime's own origin (`_run.tsx:138`). A delegated run of an `appData: true` Action is refused with 409, both by `runScopeRefusal` (`runScope.ts`) and by the executor (`execute.ts:1105`). M3 changes neither.
- `delegatedPolicy` already leaves out Things that an app wrote, through `trustedOwnData()` (`delegatedRun.ts:85`, `:149`).
- `page` has no effect on a delegated run, so `$app.dataFolderId` is not available in one.
- `runDelegatedAction` in `delegatedRun.ts` has one server caller, the run route. Lopu's `run_action` tool uses `runAction` and never asks for a delegated run.

## How a permission is matched

- `patScopeCovers` (`api/utils/auth/patScopes.ts:103`) and `scopeCovers` (`api/utils/apps/scopes.ts`) need the literal id for a capability. `actions.run` does not cover `actions.run.shared`, and the reverse is also true.
- A token's permissions are the list saved when it was made (`patTokens.ts:85`). A new row in the table changes no saved list.
- The legacy and default app lists are `profile` and `app-data`. The default MCP list is `things` and `agents.report` (`api/utils/chatgpt/pluginCore.ts`). Agent presets hold only `things` permissions (`api/utils/agents/tokenRequestCore.ts`).
- A list of permissions passed to the PAT resolver means "all of these" (`patTokens.ts:328`). There is no "any of these" today.
- Admission spends one use of a use-limited token. The resolver already has a mode that checks a token again without spending a use (`patTokens.ts:320-337`). `revalidateThingsActor` uses it for Things routes. Capability routes have no such function.

## What the permissions test holds

`api/utils/auth/permissions.test.ts` is the check behind "one permissions table":

- Lines 32-37: each token capability is also an app capability, with the same id and marked exact.
- Lines 39-50: each token screen and the app list offer exactly their column.
- Lines 62-63: a comment says that running with someone else's authority is never a token or app grant. The assertion below it only checks that no token or app id is the share id `run`, so it would still pass with `actions.run.shared`. The comment would then be wrong.
- Line 73: guards are found by function name in the route and API files. A new guard function must be added to that pattern, or its permission counts as "gates no route".

Two screens tick what was asked for: app consent ticks optional permissions (`components/OAuth/AuthorizePage.tsx:375-383`), and the agent popup ticks the ids an agent named (`components/AgentRequests/agentRequestView.ts:205-217`).
A consent call that sends no choice is given the full request (`apps/scopes.ts:134-137`). It has three callers: the `oauth/authorize`, `oauth/desktop/authorize` and `oauth/sandbox` routes.

## Who may manage run access

The rule "never through a token" is enforced twice:

1. The ACL route refuses `family: 'run'` for every token, for changes and for reading the list (`routes/api/v1/things/acl/_acl.ts:9-10`, `:42`, `:55`). Apps are refused before that, for every family (`:25`).
2. `mutateThingAclEntries` refuses a viewer that came from a token (`api/utils/things/things.ts:3226`).

The rule is also written in `docs/relational-access.md` ("Only a full account session of the owner manages this family") and tested in `remix/scripts/run-grants.integration.mts:271-273`.
Approving the scope (`actions/run-scope`) and "Choose what is included" (`things/share-items`) need the owner's session too.

The MCP tool `share_thingtime_thing` sends its payload to `/api/v1/things/share`, which makes a repost (`api/utils/chatgpt/plugin.ts:2399-2403`). It does not use the ACL route.
No MCP tool takes an Action to run.
The MCP server's own request carries a Bearer token and sets no `Origin` header (`plugin.ts:298-320`), so by reading alone the ACL route's origin check would accept it. This was not run.

## Run records

- A delegated run writes one record, owned by the Action's owner, with `mode: 'delegated'` and `runBy` (`execute.ts:1215-1217`). The visitor has none.
- Since M5, a record can also have `mode: 'app-data'` with `folderId`. That one is owned by the person who ran it. `writeRunRecord` (`execute.ts:965`) and `newActionRunId` (`:1079`) are exported.
- `listActionRuns` (`execute.ts:1298`) returns the caller's own records, and only to a signed-in session (`actions/runs/_runs.tsx:11`).
- Each person keeps the newest 50 records per Action. Deleting the Action deletes everyone's records for it, in batches, after the delete is saved (`api/utils/things/actionRunRows.ts`).
- The Timeline entry for the run itself is written under the owner (`execute.ts:1160`). So the visitor has no lasting history of a delegated run today.
- The built-in `action-run` schema still lists only `delegated` as a `mode` and does not name `folderId` (`schemas/registry.ts:1811`). This is a small gap that M5 left.

## GET links

`<route>-get` turns a link into the ordinary request and sends it through the same dispatcher (`api/utils/http/getLayer.ts:182-213`). The rebuilt request carries no sign that it came from a link, so the run route cannot tell. A refusal therefore belongs in the layer itself (`getLayerServe.ts`), before it dispatches.

## Feature versions on this commit

`api.actions-run` 1.51.0, `api.actions-runs` 1.2.0, `api.actions-run-scope` 1.1.0, `api.things-acl` 1.1.0, `api.tokens` 1.3.0, `api.tokens-requests` 1.1.0, `api.user-request-token` and `api.user-request-token-status` 1.1.0,
`api.oauth-scopes` 1.1.0, `api.oauth-authorize` 1.1.0, `api.oauth-desktop-authorize` 1.3.0, `api.get-layer` 1.0.0, `api.chatgpt-mcp` 2.2.2, `chatgpt.things.write` 2.0.0. `api.oauth-sandbox` sets no version of its own.

## Not verified

- Whether an extra check of the credential before every step has a cost that matters. It adds database reads per step.
- The query plan of the visitor's list when it is filtered by `mode`. No index covers `mode`.
- Whether a browser app can call the run route directly. The route sends no cross-origin headers.
