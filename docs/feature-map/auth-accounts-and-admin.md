# Auth, accounts and admin

Native app-shell `/api/root-data` runs canonical `loadRootData` inside the same
protected home composition as account APIs. `nativeHomeRuntime` supplies the
public data-plane identity and shared request fences; hosted dataEnvironment is
null and request Mongo selectors cannot redirect reads. Negotiate api.root-data
1.2.0. Regressions: test:root-data, nativeHomeDispatch and the compiled SQLite
account fixture, including fresh-process and logout projections.


## Explicit native account home

`documentStore/nativeAccountHttpHome.ts` composes the existing account routes
with same-provider identity/session, roster, subscription, verification,
notification, encrypted email-outbox and rate-limit repositories. The trusted
host alone selects the protected profile; `server/utils/nativeHomeRuntime.ts`
checks origin, actor/data-plane identity and the concrete operation allowlist.
`nativeHomeSelection.ts` prevents both new and cached Mongo access while that
profile is selected. Unsupported APIs remain unavailable. Run `test:document-store`
plus the protected-profile/runtime and bundled SQLite HTTP acceptance checks in
`docs/native-web-bundles.md`. Queueing email is not external delivery.

## Connector confirmation preferences

`settings/connector-protections` exposes private current-account preferences.
GET permits a full account or active Things PAT; POST requires a full owning
account, matching `X-Thingtime-Expected-Actor`, JSON and the canonical public
origin. Scoped connector credentials cannot change their own confirmation
policy. Private account metadata stores partial boolean patches; absent fields
are enabled. The connector rereads effective rules when applying, while all
normal authentication, authorization and revision checks remain in force.

MongoDB connection inventory: `/admin/mongodb-connections` and Settings → Admin
share `Admin/MongoConnectionInventory.tsx` and individually editable
`mongoConnectionInventoryBlocks.ts` through `SettingsDocumentHost`.
`GET /api/v1/admin/mongodb/connections` requires the current administrator,
returns a private allowlisted projection, and negotiates
`api.admin-mongodb-connections` 1.1.0. `mongodb/connectionTracker.ts` instruments
the canonical cached clients; `mongodb/connectionInventory.ts` owns request-bound
snapshot publication, pagination and optional aggregate diagnostics. Deployment
cards distinguish recent application sockets from modeled monitoring overhead,
and show allowlisted request-feature use without per-user or command data. See
[the contract](../mongodb-connections.md) and TESTING.md's inventory checklist.

Auth is an httpOnly cookie carrying a signed JWT (`jti`/`sub`/`exp`) plus a
revocable Mongo `sessions` document; Bearer tokens (PATs, service accounts,
app tokens) serve API clients (`FUNDAMENTALS.md` §5). Identity and control-plane
data stay on the home data plane. Replacing or removing a browser account
cleans its unbound browser drafts. Durable file-sync reservations remain
subject to their own live browser, device and run checks and expiry.

## Where the code lives

| Concern | Path |
| --- | --- |
| Resolve the caller (`getCurrentUser(request)`) | `app/api/utils/auth/getCurrentUser.ts` |
| Users (`toPublicUser`, `PublicUser`, upload/Lopu flags) | `app/api/utils/auth/users.ts` |
| Admin allowlist (`isAdminDoc`, `isEnvAdmin`, `ADMIN_USERNAMES`) | `app/api/utils/auth/admin.ts` |
| Sessions, cookies, roster (account switcher) | `app/api/utils/auth/accounts.ts` (`mergeAccountSession`, `removeAccounts`), `sessions` helpers |
| PAT scopes / actors for Things routes | `app/api/utils/auth/patScopes.ts`, `resolveThingsActor` |
| Permissions table (token + app consent catalogs, typed guard ids) | `app/api/utils/auth/permissions.ts`, checked by `permissions.test.ts` (`test:pat-scopes`) |
| PAT feature capabilities (`actions.run`, `lopu.*`) | `patScopes.ts` (exact ids), `auth/scopedUser.ts` `getScopedActor` → `patTokens.ts` `resolvePatCapabilityActor` |
| Agent token requests (ask, approve, collect) | `app/api/utils/agents/tokenRequests.ts`, `tokenRequestCore.ts`; page `app/routes/agent-requests.tsx` + `app/components/AgentRequests/*` |
| Routes | `app/routes/api/v1/auth/*` (`register`, `me`, `logout`, `accounts/{assume,owned,remove,switch}`, `passkeys`, `password-reset`, `two-factor`, `verify-email`, `invites`, `sso-*`, `service-account`, `introspect`, `jwks`, `account-hints`), `app/routes/api/v1/login/_login.tsx`, `app/routes/api/v1/oauth/*` |
| Admin routes | `app/routes/api/v1/admin/*` (users/public-uploads, ci, integrations, error-logs, moderation, migrations) |
| Client hooks | `app/hooks/useCurrentUser.tsx`, account switcher components in `app/components/Account/*` |

Native mobile background authority is watched by `mobileDeviceIdentity.ts`,
mounted outside the optional polling activity in `MobileDevicePresenceBootstrap`.
Identity/unmount withdrawal cancels scoped in-flight native authorizations while
retaining opt-in; one read-only status can resume the same verified identity.
Ordinary visibility hiding does not withdraw an authorized location session.
Run the Devices identity/presence/location bridge tests and the native location
scope regressions; see `TESTING.md` for activity-disabled logout/relogin checks.

## Authorization helper

- Every API route: `const user = await getCurrentUser(request)`; treat
  `accountKind === 'service'` as anonymous for first-party data unless the route
  is explicitly for service accounts.
- Admin routes gate with the admin helpers (`isAdminDoc(user)` /
  `user.isAdmin`); `ADMIN_USERNAMES` lists env admins. A username listed there
  is reserved and cannot register; make an existing account admin by adding it
  to the env and restarting.
- Upload approval: new accounts start with `meta.publicUploads: false` and
  `meta.privateUploads: false`; `POST /api/v1/admin/users/public-uploads`
  `{ userId, enabled, scope: 'public' | 'private' | 'all' }` toggles them.
  Admins are always enabled.
- Lopu verified access (`meta.lopuVerified`) is a separate plain opt-in.

## Flows and their exact endpoints

| Flow | Request | Notes |
| --- | --- | --- |
| Register | `POST /api/v1/auth/register` `{ username, password, email, displayName? }` | sets the auth cookie + roster cookies; `emailVerified` starts false; new usernames cannot contain `-` |
| Login | `POST /api/v1/login` `{ username, password }` or `{ challenge, code }` | second form finishes email 2FA; `username` may be a sign-in alias (`<username>-<alias>`) |
| Sign-in aliases | `GET/POST /api/v1/auth/sign-in-aliases` `{ operation: create \| rename \| delete \| passkey-name }` | Settings → Security → Sign-in aliases; same-origin JSON only |
| Current user | `GET /api/v1/auth/me` | |
| Sign one roster account out | `POST /api/v1/auth/accounts/remove` `{ userId }` | revokes its session; no account deletion API exists |
| Logout | `POST /api/v1/auth/logout` | |

Preserve exact redirect/origin checks, PKCE, one-use challenges and session
revocation in every OAuth/SSO change; a browser "success" text alone never
proves the host connected.

The same Thingtime MCP uses per-tool OAuth scope challenges for independent
permissions. `chatgpt/plugin.ts` validates the exact same-origin browser
principal, records a one-use scoped consent, and mints a reporting PAT only
after matching code and PKCE exchange. Refresh preserves the consented scope
and checks that the backing PAT is still live. See [reporting](../agent-reporting.md).

`components/Account/AutoLoginPopup.tsx` starts browser-native FedCM on signed-out
foreign origins. `ssoHub.ts` selects the explicit data authority before deployment
metadata; its built-in origins in `ssoHubOrigins.mjs` are shared with the application
`scripts/csp.mjs` policy. `test:vercel-config` verifies those exact origins in the
emitted Vercel header. Custom client hub overrides do not grant CSP permission.
The password extension forwards non-WebAuthn identity requests unchanged; its
`test/fedcm-pass-through.test.mjs` covers success, refusal and disabled opt-in.

## Sign-in aliases

A sign-in alias is a private extra sign-in name for one account: `lopu` with
the alias `dev` also signs in as `lopu-dev`, so a password manager can keep a
clearly named entry per Thingtime environment. A hyphen always starts the
alias, so newly chosen usernames (registration, invites, Character handles)
cannot contain `-`; existing hyphenated usernames keep working because login
tries the exact username first (`resolveLoginAccount` in `loginUser.ts`).

- Server: `api/utils/auth/signInAliases.ts` (one protected `sign-in-alias`
  Thing per alias in the HOME things collection, `storageClass: 'control'`,
  globally unique through root `uniqueKeys` `signInName:<name>`). Naming rules
  shared with the browser live in `signInAliasNames.ts`.
- Route: `routes/api/v1/auth/sign-in-aliases/_sign-in-aliases.tsx`
  (`api.auth-sign-in-aliases` 1.1; rename needs 1.1, everything else 1.0).
  A rename updates the same row in place (`renameSignInAlias`): the old name
  stops signing in, the new one takes the same global unique key, and the
  passkey-name choice stays with the row. Accounts created outside public registration
  (service accounts, Characters' internal ids) are refused when their name is
  already an alias (`signInNameClaimedByAlias`).
- Passkeys: new passkeys are saved under the alias chosen in Settings (the
  first alias is chosen automatically), e.g. `lopu-dev` / "Lopu (dev)".
  `hooks/passkeySignals.ts` asks the browser to rename this account's existing
  passkeys with `signalCurrentUserDetails` only. Never call
  `signalUnknownCredential` or `signalAllAcceptedCredentials`: every
  `*.thingtime.com` environment shares rpId `thingtime.com`, so those would
  hide or delete passkeys that are valid in another environment.
- A passkey that this environment doesn't know returns a message naming the
  environment (`passkeyUnavailableMessage`), because the usual cause is picking
  another environment's passkey from a password manager list.
- UI: `components/Settings/SignInAliasesSettings.tsx` over the editable block
  document `signInAliasBlocks.ts`; display state is `signInAliasesScope.ts`.
  Aliases are private: they never enter public profiles, search or snapshots
  (`backups/accountInventory.ts` excludes the kind).

## Tests

- `npm --prefix remix run test:auth-origin`, `test:auth-introspection`,
  `test:passkeys` (includes sign-in aliases), `test:pat-scopes`, `test:account-hints`, `test:invites`,
  `test:temporary-user`, `test:admin-integrations`.
- Local admin bootstrap recipe: register a throwaway user, add its username to
  `ADMIN_USERNAMES` in `remix/.env`, restart the dev stack.
- `TESTING.md`: the auth, passkey, account switcher and admin sections.
- Saved provider replacement: `connections/vaultTokenReplacement.test.mts`
  (included in `test:connections`) exercises the vault HTTP action, exact
  encrypted replacement, intentional blank retention, and no-write rejection.
  Credential-save clients require `api.lopu-vault` 1.4.0. Long names, keys,
  endpoints, model IDs and values round-trip without arbitrary field/envelope
  caps. `schemas/dataStrings.test.ts` covers the shared validator, and capability
  regressions cover the affected Things/copy/import/Action contracts.

Lopu browser Actions bind a revalidated first-party user resolver to the exact
synthetic Request through `internalRequestActor.ts`. `getCurrentUser` and
`resolveThingsActor` accept this server-only identity without credentials.
Only `actions/internalActionRequest.ts` installs it, for canonical data routes;
control-plane and reveal APIs are excluded. `test:lopu` includes host isolation,
revocation and first-party-only permission-route tests. See
[Lopu chat access](../lopu-action-access.md).

## Moderation review pages

Each flagged row in `/admin/moderation` links to its review page,
`/admin/moderation/<thingId>` (route `admin/:section/:item`; only sections in
`ADMIN_ITEM_SECTIONS` accept an item). The page shows the Thing, where it is
used and its related Things.

- Read: `GET /api/v1/admin/moderation?subject=<thingId>` (`api.admin-moderation`
  1.1.0) → `readModerationSubject` in
  `app/api/utils/moderation/moderationSubject.ts`. It is admin-only and only
  for Things that have a `moderationFlag` row (404 otherwise). Responses carry
  bounded summaries with no ACL entries, link keys or storage fields. Generic
  Thing reads still hide blocked Things and other accounts' private Things
  from admins, and this read does not change that.
- Where it's used: a breadth-first walk over `targetId`, `folderId` and
  `parentId` (budget `MODERATION_LINEAGE_NODES`), plus owner `file` Things that
  wrap an attachment. Related: attachment, comment and share children of the
  Thing and, for media, of its post. Each group has a total and the first 20
  items. `tt:inherit` audiences resolve through the loaded target chain.
- UI: `ModerationTab.tsx` (row links), `ModerationSubjectView.tsx`. The view
  model is `moderationSubjectCore.ts` and the editable default layout is
  `moderationSubjectBlocks.ts` (`SettingsDocumentHost` key
  `admin-moderation-review`). Same-app links stay in-app, and a review action
  reloads the page and the queue.
- Moderators only see public and link-shared content (owner decision in
  `DECISIONS.md`, 13 December 2026). `moderatorVisibility.ts` runs the
  canonical `canView`/`canViewInherited` check for an anonymous visitor
  holding the Thing's link, with the verdict set aside. The queue
  (`listModerationOverview`) and this read pass every row through it and
  withhold excerpts, file names, labels and text where it fails
  (`contentHidden: true`); `toFlagRow` requires that decision. Kind, owner,
  audience and verdict stay visible.
- Evidence previews use the normal content route, which already matches the
  rule: admins can open blocked media on public or link-shared posts, never a
  private post's. The page doesn't request a preview for hidden content and
  explains why instead.
- Tests: `npm --prefix remix run test:moderation` (store contract, the
  moderator visibility rule over every audience, view model, layout sanitizer) and `test:admin-integrations` (routes), plus the
  `admin-moderation-subject-guarded` API test.

## Account drafts and templates

See [account-drafts-and-templates.md](account-drafts-and-templates.md) for the
private draft API, editor recovery, account isolation and independent media copies.

## Lopu prompt settings

`GET/POST /api/v1/settings/lopu-prompt` exposes the shared public base prompt, the authenticated account's private instruction checklist, and admin-only base edits. `settings/lopuPromptSettings.ts` stores the shared revision in home settings and personal revisions in protected account metadata through `users.ts`; public user projections omit that text. `promptSettingsCore.ts` validates canonical entries and composes enabled preferences. Revision comparisons reject stale writes. `api.settings-lopu-prompt` 2.0.0 adds owner-fenced, resumable instruction generations with a compact private account reference. Immutable parts preserve complete content beyond the unchanged 96 KiB per-request boundary; base-only reads avoid loading personal content. Committed generations are retained for backup/recovery, and abandoned staging is cleaned in accounted batches. Ordinary inference remains functional; large enabled inference requires verified provider capacity and currently fails explicitly without truncation.

`components/Lopu/lopuChatStore.ts` owns account-scoped AI defaults and per-chat
credential choices. Explicit unavailable send choices fail before dispatch;
saved unavailable pins remain selected. Async chat writes and their list-read
fences belong to the starting account generation, including create/rename/delete
results, failures and cache writes. `test:lopu-ui` covers delayed completions,
switch-away/return, queued credential refusal and independent chat routing.

### Third-party account library

`/connections` is the service/subservice catalog and account manager. The native
provider boundary is `api/utils/connections/{providers,oauth,connections}.ts`;
`tokenVault.ts` and `lopu/userVault.ts` use the shared account-key envelope. Public sources
retain shared accounts; authenticated grants are separate Things per owner.
OAuth resolves fixed per-provider-family encrypted admin-vault labels (for example
`connections-google-oauth` and `connections-facebook-oauth`) using
`environments[environmentId].origins[exactOrigin]` entries containing
`clientId`, `clientSecret` and the exact `redirectUri`. `oauthConfig.ts` selects
the explicit data environment, validates the origin and callback, and coalesces
reads only for the current request. Missing, malformed, duplicate or mismatched
configuration fails closed; provider-secret environment variables never supply
a fallback. The optional legacy callback-base setting is a same-origin pin.
Session-bound one-use state and encrypted grants bind client, origin, callback
and environment. Older unbound flows/grants must restart/reconnect. Refresh is
serialized with a home-database lease and revalidates concurrent reconnects on
lease/write loss or failed refresh; partial replies preserve grant metadata. `connections/request` exposes only
fixed, scope-checked operations and never returns credential material.
Catalog, Connections, OAuth begin/callback, feed and saved-account request
contracts deliberately require major `2.0.0`, including in the shared browser
API helper: removing env-only setup and rejecting unbound legacy grants changes
behavior. The request contract preserves complete API payloads and forwards opaque
`pageToken`/`data.nextPageToken` cursors for Google lists. The bounded logging
redactor is not an API serializer. Token redaction operates on string values
and property names, preserves typed scalars and JSON syntax, and removes
overlapping tokens in full without rewriting generated replacement markers. Fixed-target requests reject cross-origin
redirects and propagate cancellation; ordinary key/value fields are data.
OpenAI API/Claude Code OAuth cards reuse `lopu/vault`, keeping Lopu's selectable providers
and Secure Vault as the same records. Run `test:connections`,
`test:api-capabilities`, `test:admin-integrations` and `test:mail`; after the
canonical Vercel build, `smoke:built-connections`
(`scripts/smoke-built-connections.mjs`) checks both compiled manifests with
synthetic bootstrap and all network access denied on macOS. The existing
`TT_QA_SUITE=service-catalog node scripts/run-lopu-credentials-browser.mjs` harness
(with its installed `TT_QA_IMAGE` and Chromium `TT_QA_SECCOMP` profile)
exercises actual editable Connections components at desktop/mobile sizes using
a task-owned network-none Chromium container and synthetic responses. It also
checks all six shared Connections API operations against legacy/major-2
manifests and scrolls desktop/mobile pages from top to bottom. See README's third-party setup section
and TESTING's multi-account, callback, rotation and cache isolation checklist. The uncapped-data integration negotiates Things 1.42.0, Things update 1.13.0 and Actions run 1.39.0 to avoid collisions with independently shipped media/sync contracts; saved-service browser requests preserve opaque pagination tokens.
Connections layouts are intrinsic editable documents (`serviceCatalogBlocks`,
`aiServiceBlocks`, `connectionToolsBlocks`). `TransientBlockHost` exposes only
validated action names and public display projections; credentials are read
from the current fieldset during explicit submission. Enter/required-field
handling stays scoped to that fieldset, and origin/account/edit transitions
revoke pending adapter work. Credential submission bodies are omitted from
the DevKit log even when provider field names do not identify them as secrets.

ChatGPT hosted identity uses an approved client, verified OIDC ID tokens and
no inference grant. Facebook identity and posts are separate grants. Account
and link writes/disconnects commit in one home transaction; old source rows
remain inert without a live link. Owner IDs accompany private reads; an
optional `expectedOwnerId` rejects forms submitted after an account switch.

### Server-assisted vault keys

`auth/vaultEnvelope.ts` owns AES-GCM, scrypt password wrapping and HKDF session
wrapping. `auth/vaultKeys.ts` owns the stable per-user key, approved background
recovery, exact-password binding and live-session grants. The bounded registry
stays in the home user secure blob through `users.ts` CAS; wrappers are excluded
from public user projections. Session wrappers are binary on each session row,
removed by the shared revocation pipeline. `vaultRequest.ts` gives the Nitro API
dispatcher request-local token context without a global identity/key cache.
Login/registration/verified reveal bind passwords; reset writes hash+wrapper in
one CAS. Passkey/OTP/account-switch sessions obtain grants lazily after liveness
checks. Server recovery is intentional, not zero-knowledge encryption.

Run `test:connections` (envelopes, registry, concurrency, scope isolation),
`test:sensitive-reveal`, `test:collections`, and the local-only
`scripts/verify-vault-recovery.mjs` acceptance script. Existing legacy entries
migrate only under canonical revision guards; corrupt key records fail closed.

### Third-party account library

`/connections` is the service/subservice catalog and account manager. The native
provider boundary is `api/utils/connections/{providers,oauth,connections}.ts`;
`tokenVault.ts` and `lopu/userVault.ts` use the shared account-key envelope. Public sources
retain shared accounts; authenticated grants are separate Things per owner.
OAuth resolves fixed per-provider-family encrypted admin-vault labels (for example
`connections-google-oauth` and `connections-facebook-oauth`) using
`environments[environmentId].origins[exactOrigin]` entries containing
`clientId`, `clientSecret` and the exact `redirectUri`. `oauthConfig.ts` selects
the explicit data environment, validates the origin and callback, and coalesces
reads only for the current request. Missing, malformed, duplicate or mismatched
configuration fails closed; provider-secret environment variables never supply
a fallback. The optional legacy callback-base setting is a same-origin pin.
Session-bound one-use state and encrypted grants bind client, origin, callback
and environment. Older unbound flows/grants must restart/reconnect. Refresh is
serialized with a home-database lease and revalidates concurrent reconnects on
lease/write loss or failed refresh; partial replies preserve grant metadata. `connections/request` exposes only
fixed, scope-checked operations and never returns credential material.
Catalog, Connections, OAuth begin/callback, feed and saved-account request
contracts deliberately require major `2.0.0`, including in the shared browser
API helper: removing env-only setup and rejecting unbound legacy grants changes
behavior. The request contract preserves complete API payloads and forwards opaque
`pageToken`/`data.nextPageToken` cursors for Google lists. The bounded logging
redactor is not an API serializer. Token redaction operates on string values
and property names, preserves typed scalars and JSON syntax, and removes
overlapping tokens in full without rewriting generated replacement markers. Fixed-target requests reject cross-origin
redirects and propagate cancellation; ordinary key/value fields are data.
OpenAI API/Claude Code OAuth cards reuse `lopu/vault`, keeping Lopu's selectable providers
and Secure Vault as the same records. Run `test:connections`,
`test:api-capabilities`, `test:admin-integrations` and `test:mail`; after the
canonical Vercel build, `smoke:built-connections`
(`scripts/smoke-built-connections.mjs`) checks both compiled manifests with
synthetic bootstrap and all network access denied on macOS. The existing
`TT_QA_SUITE=service-catalog node scripts/run-lopu-credentials-browser.mjs` harness
(with its installed `TT_QA_IMAGE` and Chromium `TT_QA_SECCOMP` profile)
exercises actual editable Connections components at desktop/mobile sizes using
a task-owned network-none Chromium container and synthetic responses. It also
checks all six shared Connections API operations against legacy/major-2
manifests and scrolls desktop/mobile pages from top to bottom. See README's third-party setup section
and TESTING's multi-account, callback, rotation and cache isolation checklist. The uncapped-data integration negotiates Things 1.42.0, Things update 1.13.0 and Actions run 1.39.0 to avoid collisions with independently shipped media/sync contracts; saved-service browser requests preserve opaque pagination tokens.
Connections layouts are intrinsic editable documents (`serviceCatalogBlocks`,
`aiServiceBlocks`, `connectionToolsBlocks`). `TransientBlockHost` exposes only
validated action names and public display projections; credentials are read
from the current fieldset during explicit submission. Enter/required-field
handling stays scoped to that fieldset, and origin/account/edit transitions
revoke pending adapter work. Credential submission bodies are omitted from
the DevKit log even when provider field names do not identify them as secrets.

ChatGPT hosted identity uses an approved client, verified OIDC ID tokens and
no inference grant. Facebook identity and posts are separate grants. Account
and link writes/disconnects commit in one home transaction; old source rows
remain inert without a live link. Owner IDs accompany private reads; an
optional `expectedOwnerId` rejects forms submitted after an account switch.

### Server-assisted vault keys

`auth/vaultEnvelope.ts` owns AES-GCM, scrypt password wrapping and HKDF session
wrapping. `auth/vaultKeys.ts` owns the stable per-user key, approved background
recovery, exact-password binding and live-session grants. The bounded registry
stays in the home user secure blob through `users.ts` CAS; wrappers are excluded
from public user projections. Session wrappers are binary on each session row,
removed by the shared revocation pipeline. `vaultRequest.ts` gives the Nitro API
dispatcher request-local token context without a global identity/key cache.
Login/registration/verified reveal bind passwords; reset writes hash+wrapper in
one CAS. Passkey/OTP/account-switch sessions obtain grants lazily after liveness
checks. Server recovery is intentional, not zero-knowledge encryption.

Run `test:connections` (envelopes, registry, concurrency, scope isolation),
`test:sensitive-reveal`, `test:collections`, and the local-only
`scripts/verify-vault-recovery.mjs` acceptance script. Existing legacy entries
migrate only under canonical revision guards; corrupt key records fail closed.


## Password manager

The macOS accessory companion installs `Host/PasswordApplicationMenu.swift`
through `PasswordApp.swift`. Its standard nil-target Edit actions send keyboard
shortcuts to the focused WebKit responder without credential/clipboard adapters.
The Swift test target compiles that same host source and verifies selectors,
modifiers and targets; the menu stays outside production core and iOS. The
shared setup bridge keeps ordinary review instructions web-only, clears stale
native copy to a neutral destination after verified readiness, and preserves
native errors when the web surface cannot initialize. See the native
keyboard editing section in `password-manager.md` and the signed acceptance
checklist in `TESTING.md`.

Native authenticator link intake: shared Swift `AuthenticatorSetup.swift` and
`Host/AuthenticatorSetupBridge.swift`; macOS `PasswordSetupEditor.swift`; iOS
`WebView.swift`. The narrow native bridge 1.0.0 requires compatible `api.passwords`
1.2+ and verifies current home-plane owner, origin and document before transient
one-use delivery. `PasswordAuthenticatorSetup.tsx` composes editable
`PasswordWorkspaceControls` setup blocks into the existing controlled draft;
Save remains the canonical encrypted-vault operation. No new API route or scope.
See `password-manager.md` for packaging, separate sign-in and acceptance, Swift
`AuthenticatorSetupTests`, web `authenticatorSetup*.test.ts` and the isolated
`test-authenticator-setup-ui.mjs` browser regression.

See [password-manager.md](../password-manager.md). `api.passwords` 1.2.0 is a
The controlled `ThingFields.tsx` password rows opt into `CopyPasswordButton.tsx`
only for non-passkey manager entries. Copy uses an already-authorized draft and
browser Clipboard API with secret-free inline status; it never reads clipboard
contents or logs/notifies the value. `scripts/password-copy.browser.html` checks
exact synthetic writes, rejection/unavailability, masking and stale completions.

`PasswordGenerator.tsx`, `PasswordIcon.tsx` and `PasswordPasskeySetup.tsx` compose
editable settings blocks; secret output stays in the controlled entry draft.
`passwords/generator.ts` owns WebCrypto/preset validation. `passwords/icons.ts`,
`icons.client.ts` and `api/utils/passwords/icons.ts` own descriptors, anonymous
image loading and the separately sealed list projection. `test:passwords` covers
these boundaries; `scripts/password-tools.browser.html` is an isolated synthetic
UI fixture, not native-provider acceptance.

See [password-manager.md](../password-manager.md). `api.passwords` 1.8.0 is a
private, session-bound home-plane API over protected `password-manager-entry`
Things. `api/utils/passwords/passwords.ts` owns accounted mutations, revision
fences and secret-free native catalog projections; `auth/vaultEnvelope.ts` and
`vaultKeys.ts` own password/session/recovery key wrapping. `passwords/client.ts`
intentionally bypasses general request diagnostics and automatic origin fallback
so decrypted fields never enter shared client history/cache. The reusable
`Thingtime` fields mod renders the entry without global Thing persistence.
Native integrations live in `apple/Passwords`, `apple/PasswordProvider`,
`iOS/Thingtime/Web/PasswordBridge.swift` and `electron/lib/password-provider.cjs`.
`passwords/browserPasskey.ts` validates RP/origin/options and implements ES256;
`browserProviderCeremony.ts` owns policy-checked `verify-passkey`, catalog selection,
retry identity and durable readback. Once a sign-in choice is selected, approval
reads only that exact credential before and after signing. Registration still
checks the current catalog for site exclusions before saving. `BrowserPasswordProvider.tsx` serves
`/passwords/provider` with editable `browserProviderBlocks.ts`. Chromium transport
and trusted tab/document checks live in `browser-extension/`. The shared
captured target in `content-vault.js` covers form-owned inputs and standalone
sign-in steps, with field identity and action checks before preparation and
delivery. Package with
`build:password-extension`, test with `test:password-extension` and
`test:passwords`. Browser acceptance must use the real local API/vault and an
independent relying party; unit signatures and synthetic UI alone are insufficient.
`Settings/passwordManagerSettingsBlocks.ts` and `PasswordManagerSettings.tsx`
share `/settings/passwords`; Thingtime login passkeys remain in Security.
The browser adapter workspace's bounded per-document diagnostic handshake reports
installed/current hooks, observed opt-in and closed fallback reasons. `content.js`
projects page events before runtime transport; the background fences the active
document and accepts diagnostic reads only from its own popup. These are untrusted
status hints, not authority or ceremony evidence; no request or identity fields
are retained. Browser tests cover missing/replaced hooks, redaction and navigation.

Local account workers are bound to the confirmed root identity generation,
origin, owner ID and data plane (`app/local-workspace/runtime.client.ts`).
Expected-actor mismatch now also returns `code: ACTOR_CHANGED`; the existing
409 refusal remains. A mismatched queue stops before another request and root
identity refreshes. Temporary/anonymous users do not start account workers, and
logging in does not adopt anonymous content. See the incomplete
[local workspace acceptance matrix](../local-workspaces.md).

The internal owner inventory uses `backups/accountSnapshots.ts` and the shared
`timeline/accountContent.ts` v1 contract for approved profile content and private
preferences. It decodes bounded user BinData without exporting email, passwords,
vault keys, credentials, permissions or security settings. Managed profile images
must match the owner, exact slot and durable binding at the same database
snapshot. The offline reader has no authority to write an account or sign in.
`test:backups` covers independent recovery, exact preferences and malformed or
foreign data refusal. `test:backups:account-profile` runs actual registration/profile/settings Request
handlers against its own disposable replica and compares the internal snapshot
with independent API readback. Its macOS OS network policy and preflight refuse
connections outside its disposable loopback database, including redirects and
direct IPs. It exercises explicit current-writer restoration,
concurrent edits, source-vault removal and revoked authentication. HTTP/browser,
managed profile-media restore and product restore orchestration remain separate gates.
See [portable backups](../portable-backups.md#account-profile-content-and-private-preferences).

## AI provider model availability

`api/utils/ai/modelDiscovery.ts` reads complete credential-scoped provider lists;
`modelSync.ts` publishes them atomically into protected home-plane `ai-model`
Things with a durable settings lease/cooldown. `models.ts` projects availability
and preserves admin choices. Daily authenticated cron and admin manual sync use
this same service; shared inference model-not-found errors trigger a bounded
refresh without replay. `LopuModelsEditor.tsx` owns per-provider allow-all and
future auto-admission controls. Public model selectors consume the live catalogue;
unknown model capabilities and pricing are conservative. See README automatic AI
model catalogue sync and TESTING daily provider model availability.

`settings/prConflictResolverModelWaterfallCore.ts` owns known reasoning tiers and
native Responses requirements (including GPT-6 Astra); `lopu/chat.ts` consumes
that transport policy. `chat.streaming.test.mts` exercises Astra default/High/Max
reasoning and tool-result replay through the real SDK against an HTTP fixture.

### Anonymous device passwords

`components/Passwords/DevicePasswordManager.tsx` gates the existing password UI
with an independent local passphrase. `local-workspace/passwordVault.ts` owns
scoped encrypted storage, transactional revisions, leases and idle locking;
`passwords/vaultCrypto.ts` implements WebCrypto with the shared
`passwords/vaultEnvelopeContract.ts` used by server `vaultEnvelope.ts`.
No anonymous network/session adapter or native AutoFill grant is available.
`local-workspace/deviceVaultSession.ts` owns shared key lifetime, independent
password/provider key domains and legacy password-envelope compatibility.
`deviceVaultSession.test.ts` uses the fixed synthetic legacy fixture and checks
domain/scope separation, retirement and missing-key preservation.

Account device UI/sync now uses `components/Passwords/AccountPasswordWorkspace.tsx`,
`local-workspace/passwordVault.ts` and the direct fenced
`local-workspace/passwordTransport.client.ts`. Local encrypted writes finish before
network sync, and conflict choices preserve independent copies.
`passwordSync.test.ts`, `passwordTransport.test.ts` and the opt-in
`accountPasswords.browser.test.ts` cover the new boundary. Settings provider
credentials and signed native offline integration are still outstanding.

`passwordReconcile.test.ts` covers traversal past 200 pages, partial retry,
cancel/lock/account retirement, malformed pages and cross-connection stale-pull
fencing, including a newer pull that fails or races final cleanup. One scoped
token in `password-vault-pulls` prevents stale retention/pruning; no secret data
or remote authority is added. `storage.ts` discovers retained account partitions
through an identity-checked key cursor; `accountHomeStorage.test.ts` verifies 257
partitions, interruption, unchanged data and exact account/origin boundaries.

File sync groundwork: `local-workspace/passwordFileSync.ts`,
`passwordFileReconcile.ts` and `passwordFileTransport.client.ts` expose separate
account queue/retention methods with whole-transfer authority fences. The normal account UI now uses the encrypted device backend and activates
independent entry/file push/pull pumps. Encrypted remote-only metadata keeps failed
downloads visible; complete file-list/byte availability gates 1PUX backup and
conflict copies. Per-parent traversal tokens fence older-tab pruning. Explicit
file retry preserves operation identity; availability 409s keep Export open.
The opt-in `accountPasswordFiles.browser.test.ts` covers native offline save,
transfer, reconnect and fresh-device retention through disposable normal APIs.
See the [native file checkpoint](../local-workspaces.md#native-account-password-files--2026-10-18)
for local evidence and remaining acceptance. `passwordFileSync.test.ts` and
`passwordFileTransport.test.ts` are included in `test:local-workspace`.
`passwords/vaultCrypto.test.ts` verifies server interoperability;
`local-workspace/passwordVault.test.ts` and the opt-in browser fixture cover
storage isolation, cancellation, conflicts and real offline editor/transfer use.


### Local provider and environment vault

Anonymous Settings → Security → Secure Vault reuses `SecureVault.tsx` through
`DeviceProviderVault.tsx` and the shared `DeviceVaultGate`. `userVaultModel.ts`
is the browser-safe canonical metadata/value validator; `userVaultCore.ts`
retains server-only outbound-host restrictions. `local-workspace/providerVault.ts`
encrypts metadata and values with the independent provider key domain and
commits revisions/tombstones with quota and lease checks. Anonymous operations
never create account commands. The account variant now uses the same encrypted device forms with independent
sync and reviewed conflicts through `AccountProviderWorkspace.tsx`. Account
values arrive only through explicit fresh selected-value retention.

`providerVault.test.ts` covers atomic group membership, replay, quota, lock and
corruption. `providerVault.browser.test.ts` is the opt-in actual offline Settings
fixture. The opt-in `accountProviders.browser.test.ts` interrupts a page
blocks refresh and verifies that the unlocked vault, focused field and draft
survive. `userVaultModel.test.ts` and `userVaultEnvironment.test.ts` cover shared
validation and rejection of malformed replacement tokens (`api.lopu-vault`
1.2.1). See [local provider setup and verification](../local-workspaces.md#anonymous-provider-vault).

Account provider groundwork adds `userVaultMetadata.ts` and `userVaultVersion.ts`
for complete bounded, value-free snapshots of actual stored Things. The existing
Vault POST delegates `sync-metadata` to `routes/api/v1/lopu/vault/metadata.ts`
(`api.lopu-vault` 1.3.0); selected personal reveals optionally return the same
record's version after fresh proof (`api.vault-reveal` 1.2.0). The device adapter
retains explicit remote-only metadata and exact-version selected values through
`providerTransport.client.ts`. `providerMetadata.api.test.ts` is an opt-in
loopback API fixture; `test:lopu`, `test:sensitive-reveal`, `test:api-capabilities`
and `test:local-workspace` include the corresponding unit contracts. Account Settings and conditional synchronization are described in the latest
provider workspace checkpoint below.

## Incoming mail

See [incoming-mail.md](incoming-mail.md) for Email settings, IMAP/POP3, private cloud storage, the paired local connector, offline reading and proxy inbox views.

## iOS release automation

`api/utils/releases/iosRelease.ts` uses the existing admin integration secret,
claim and audit stores. `iosReleaseCore.ts` validates the fixed release policy and
Apple bundle. GitHub OIDC grants only `integrations/ios-release` access after
immutable repository/owner, main workflow, event and source checks; it grants no
admin session or general vault access. See [setup and acceptance](../ios-automatic-testflight.md).

`userVaultIntegrity.ts` runs from the shared ordinary Thing mutation recorder,
inside its content transaction, so generic and dedicated account Vault writes
share environment validation and the owner Timeline-folder concurrency fence.
`userVaultIntegrity.test.ts` covers the invariant; the opt-in
`local-workspace/providerIntegrity.api.test.ts` reproduces the former generic
delete bypass and verifies real API rollback and concurrent membership changes.
Versions: `api.things` 1.34.1, `api.lopu-vault` 1.3.1. No account sync sender is
enabled by this correction.


`userVaultWrites.ts` now uses canonical create/update/delete utilities and protected
Timeline effects for exact-write acknowledgments (`api.lopu-vault` 1.4.0).
`routes/api/v1/lopu/vault/write.ts` admits only current full sessions with the
expected owner, exact same origin and selected plane. `providerVault.ts` freezes
an encrypted request before transmission; `providerTransport.client.ts` negotiates
the write contract and independently fences each request. `providerSync.test.ts`,
`userVaultWriteReceipt.test.ts`, the route tests and the opt-in
`providerWrites.api.test.ts` cover these boundaries. Account Settings now binds the retained account scope even when offline root
identity has `user:null`. `AccountProviderWorkspace.tsx` owns independent pull/
push workers and exact-snapshot review; `VaultReveal.tsx` offers explicit retention
after scoped fresh proof (`api.vault-reveal` 1.3.0).
See [the write checkpoint](../local-workspaces.md#conditional-account-provider-writes--2026-10-17).

Provider conflict review and account Settings acceptance: `providerReview.test.ts`
checks atomic dependent copies/discards, quota, stale reviews, cross-tab winners
and unknown outcomes. `providerReview.api.test.ts` and
`accountProviders.browser.test.ts` are opt-in loopback fixtures with normal API
registration and entry cleanup. They do not grant broader native, multi-account
race, CI or deployed acceptance.

Password migration coverage and encrypted file lifecycle: `passwords/onePassword.ts`,
`transfer.ts`, `fileCrypto.ts`, `files.client.ts`, `backup.client.ts`, and
`api/utils/passwords/files.ts`. Every original 1PUX member is retained as an
encrypted attachment to a source archive entry; item editors preserve structured
values, source context and password history. See [the password contract](../password-manager.md).

### Anonymous password files and shared archive storage

`passwords/storage.ts` is the explicit backend contract for the existing
attachment UI and 1PUX writer. `local-workspace/passwordFiles.ts` supplies the
anonymous device adapter, using canonical encrypted frames, encrypted metadata,
scoped IDB chunks, atomic completion and parent-delete cleanup. Incomplete
staging expires after 24 hours on a subsequent upload; completed files do not
expire. The normal anonymous importer/exporter has no HTTP fallback. Test
`passwordFiles.test.ts` and the opt-in `passwordVault.browser.test.ts` through
`test:local-workspace`. Account file retention/synchronization and larger entry
codec coverage remain outstanding; see the local workspace acceptance matrix.


Account password file deletion replay/conflict preservation: `api.passwords`
1.2.0 retains protected parent-bound cancellation receipts through canonical
attachment cleanup. `passwords/fileLifecycle.test.ts`, attachment tests and
opt-in `local-workspace/passwordFileLifecycle.api.test.ts` cover replay and owner
isolation. `passwordSync.test.ts` verifies atomic file/source-archive copies and
pending-file review after remote parent removal. Account UI activation and native
file acceptance remain open; see the [checkpoint](../local-workspaces.md#password-file-deletion-replay-and-conflict-preservation--2026-10-18).


Password entry/file-metadata device codecs use `passwords/passwordValueCrypto.ts`
and the account writer's shared `passwords/capacity.ts` ceiling. Generic provider
credential defaults remain separate. `vaultCrypto.test.ts`, `passwordVault.test.ts`,
`passwordSync.test.ts` and `passwordFileSync.test.ts` cover large-value parity,
exact export/replay and conflict copies. Aggregate workspace capacity policy and
native large-value acceptance remain open; this is not an unlimited-storage claim.


`local-workspace/storage.ts` uses browser storage capacity for IndexedDB
admission while preserving scoped atomic accounting and identity leases.
`storageTestFixture.ts` injects quota-class errors only in tests;
`storageCapacity.test.ts` verifies data beyond the removed application budgets.
`accountReadRevocation.ts` frees clean display snapshots before refusal markers
without deleting authored work. Settings shows accounted usage, not a fixed
quota. Remaining buffered adapters and native acceptance are tracked in
[local workspaces](../local-workspaces.md).

Claude keyless discovery reads the official public lifecycle table through
`modelDiscovery.ts`. `modelSync.ts` stores public provenance separately from
credential availability, preserving admission and absent rows. The workflow
editor opts into live server model lists through `waterfallCatalog.ts` and awaits
its settings write through `AiWaterfallSelector.onSaveApply`. Regression coverage:
`modelSync.test.ts`, `waterfallCatalog.test.ts`, and the Claude public catalogue /
workflow save checklist in TESTING.

## Automatic migration remediation

`app/routes/api/v1/admin/migrations/remediate/_remediate.tsx`
(`api.admin-migrations-remediate` 1.1.0) runs only registered, non-destructive
migrations marked `autoRemediate`. They run only when a readiness source in
`api/utils/migrations/requiredMigrations.ts` names them. Signed GET is for the
protected storage monitor (scheduled-job HMAC, not day-claimed); POST is for a
current administrator, same origin. Add new readiness sources there instead of
per-migration routes. Tests: `test:migrations` (helper and route refusals),
`test:api-capabilities`. Runbook: `docs/storage-recovery.md`.

## Event-driven due work

Deferred server work runs when it is due, with no polling crons. Plan:
`PLAN/event-driven-due-work.md`.

| Part | Where |
| --- | --- |
| Kinds, order, switches, timing and signatures (pure) | `api/utils/automation/dueWorkCore.ts` |
| Engine: isolated kinds, wake hint, backoff, piggyback | `dueWorkEngine.ts` |
| Production wiring: hint store, scheduler arming, kind runners | `dueWork.ts` |
| Writer announcements | `dueWorkSignals.ts` (`announceDueWork`, `announceDueAt`, `refreshDueWork`) |

- **Route:** `api.automation-due-work` 1.1.0 (`/api/v1/automation/due-work`).
  Signed scheduler GET; admin same-origin POST runs a full sweep.
- **Request pipeline:** `executeApiRoute` loads the engine when Nitro passes
  `runsDueWork`, then calls `maybeRunDueWorkAfterRequest()` after each
  response.
- **Writers announce work:**
  - Lopu reminder create and enable;
  - recording settings, todo reminders, queue and retry;
  - Watch uploads (`requestRecordingScan`);
  - handoffs;
  - storage recovery jobs;
  - health on `migration-required`;
  - push retries (`notifications/pushRetry.ts`) and email retries
    (`email/service.ts`);
  - job schedule and `scheduled.*` switch saves (recompute).
- **Switches:**
  - `required-migrations`, `storage-recovery`, `notification-deliveries` and
    `email-outbox` always run;
  - `scheduled-jobs` runs each job only while its own `scheduled.<job>`
    switch is on, and only on the alarm, sweep or Run now triggers
    (`scheduledJobsDue.ts`, with the day claim shared with the signed GET
    paths);
  - every other kind needs `scheduled.recordings-run`.
- **Outbox rows:** `notification-delivery` protected control Things (one per
  notification, home plane) and `email_messages` rows in `retrying` or
  `sending`.
- **Legacy route:** `/api/v1/lopu/recordings/run` (1.9.0) delegates to one
  manual sweep.
- **Scheduler:** `cloudflare/scheduler`, one Durable Object alarm plus an
  hourly cron.
- **Tests:** `test:automation` (including `deliveryAndJobs.test.ts`),
  `test:storage`, `test:migrations`, `test:storage-recovery`,
  `test:notifications`, `test:schemas`, `test:api-capabilities`.

## Incident cleanup

`api/utils/migrations/accidentalCatalogAccount.ts` registers the destructive,
incident-specific catalog fixture cleanup. The existing admin migration API
requires dry-run/confirmation, checks exact identity and idle account state, and
deletes account/bootstrap/auth records atomically in the home DB. It cannot
accept arbitrary target accounts. Delivery and migration audit records remain.

OpenAI environment-to-vault import uses `credentialVault.ts::importConfiguredOpenAiCredential` through the existing admin credentials route and `PlatformCredentials.tsx`. It is same-origin, admin-only and create-only; `api.admin-ci-credentials` 3.1.1 is negotiated before use. The sole source is server `OPENAI_API_KEY`, and the destination is `OpenAI` / `OPENAI_THINGTIME_API_KEY`.


## Local ChatGPT plan connections

Desktop remote mode verifies the active Electron account session against its
exact HTTPS account API, then uses the same loopback OAuth runtime with Electron
Safe Storage. `desktopAccountAuthority.ts` fences owner and origin; device plan
IDs cannot resolve to a hosted credential. The normal production account and
managed local API modes remain separate. See README for the device text path.

`ai/chatgptPlanProtocol.ts` validates dynamic registration, JWT identity, scopes, rotation and Responses restrictions. `chatgptPlanRuntime.ts` owns protected local credentials, loopback callbacks, one-use attempts, account/session/origin fences and per-account cancellation. The authenticated `ai/chatgpt-plan` route publishes redacted state only; `Settings/ChatGPTPlanSettings.tsx` negotiates its capability. Model discovery and Lopu use the existing provider path with strict saved plan pins and no billing fallback. See README ChatGPT plan usage, TESTING and `test:chatgpt-plan`. `chatgptPlanStorage.ts` encrypts owner/origin-scoped records in the account MongoDB and fences its single refresh authority. `chatgptPlanTransfer.ts` seals explicit moves to a destination-owned key. Electron `local-runtime.cjs` manages optional authenticated local Mongo and generated OS-protected secrets; API switching uses separate sessions and restart.
## Characters

Private MCP task delegation uses `api/utils/agents/reporting.ts`, the independent
`agents.report` PAT scope, and `/api/v1/agents/reporting`. It revalidates the owner,
Character, exact private workspace references and subspace membership. Protected
binding/operation Things fence duplicate and ambiguous writes; the executor's
server-only operation policy constrains saved Actions. See
[setup, multi-account discovery and selection, recovery and acceptance](../agent-reporting.md).
Inspect all task-authorized connected accounts with explicit account IDs before
preparing a task; prefer its existing verified owner/origin binding. A private
subspace membership grant does not confer saved-workspace ownership or a host
OAuth connection.

See [Characters](../characters.md) for the settings, login modes, private ownership,
admin lookup, session selection, agent coordination and acceptance runbook.
`characterCore.ts`, `characterSession.ts`, `characters.ts` and
`characterEntitlements.ts` extend the existing home-plane user/session/ledger paths.
`resolveSessionUser` defaults to the authenticated principal for roster and
credential callers; request authentication passes an explicit selection (or null
for the session default). Never re-mint a principal session with an acting user ID.

## Connections through an environment gateway

OAuth client selection remains exact to the restored frontend origin and
`getDeploymentDataEnvironment().id`. Gateway relay metadata does not grant a
session, change a callback or substitute its environment label. State is one-use
and session-bound; refresh retains the saved origin/environment/client binding
and independent account lease. Run `test:connections`, `test:environment-gateway`,
`test:admin-integrations` and `test:api-capabilities`. Connections major2 rollout
is backend-first; see [the runbook](../environment-api-gateway.md#connections-major2-rollout).


## Social OAuth connections

Linux/Windows native password delivery: `electron/lib/native-passwords` owns
OS-encrypted connection/retry state, task scope and private IPC; the shipped
`password-agent.mjs` negotiates `native.passwords` 1.0.0. Browser delivery uses
the shared isolated Chromium driver and exact-document checks. The existing
editable fill approval returns only a per-request proof to a sender-bound native
window; vault `fill` remains protected by the entry verification policy.
`api.passwords` 1.7.0 adds exact catalog `origins` for metadata-only discovery.
macOS Apple provider behavior remains separate. See
[contract and runtime checks](../native-password-agent.md).

`connections/oauthConfig.ts` resolves fixed encrypted platform-secret labels by
exact origin and data environment. `oauth.ts` binds single-use state to the live
session/client/callback; `connections.ts` transactionally stores owner-scoped
accounts and `tokenVault.ts` encrypts their grants through the existing account
vault. Shared legacy credentials require reconnect, preserving the caller's link
ID. `namedConnections.ts` stores independent owner/link-bound envelopes in
`external-auth-connection` rows beneath the canonical account identity. Named
rows never confer legacy feed or cached source access. `oauth.ts` keeps the
private label in the server-side intent and signs the request identity. The
`connections/named` operation dispatcher gates the exact selected grant and
returns allowlisted results. `NamedConnectionPanel.tsx` and
`namedConnectionBlocks.ts` provide editable profile controls and selection.
Public-source sharing remains intact. Google identity/service cards and
Facebook identity/posts cards select separate grants. `ConnectionsPage.tsx` opens
sign-in in a user-initiated tab and `oauthTab.client.ts` removes the opener
before provider navigation. The existing callback route verifies the live
session and saves the grant. A tab-local random channel sends a same-origin
refresh hint, and the initiating page reloads its authorized list. Connections
and filter caches are scoped to owner, API origin and data plane. An identity
change retires in-flight reads and their visible state. `oauthPendingBlocks.ts`
defines the independently editable status and Stop waiting control through the
shared settings document host. Native hosts retain their original external
navigation handoff. Run
`test:connections`, `test:connections:oauth-tab`, and `test:api-capabilities`;
see README social OAuth setup and TESTING acceptance.

Browser extension accounts: `BrowserExtensionAccountBridge.tsx` projects the
canonical `api.auth-accounts` roster into the selected first-party document;
`BrowserExtensionAccounts.tsx` reuses Login and AccountSwitcher in an owned popup.
`browser-extension/accounts.js` binds discovery to origin, document and identity
generation, clears stale catalog/requests, and preserves explicit local Lock.
No session cookie or token crosses the bridge. See
[extension accounts](../browser-extension-accounts.md), extension account/content
regressions and `password-extension-accounts.integration.ts` for real API and
isolated browser acceptance.

Password website icons: `api.passwords` 1.6 adds `website-icon` for an exact
owner, entry and revision. `api/utils/passwords/websiteIcons.ts` discovers ordered
public Website origins using anonymous, DNS-pinned fetches and PNG sanitization;
`passwords/icons.client.ts` limits concurrent requests and scopes blob caches to
origin/owner/revision. Explicit custom icons take precedence. The metadata list
exposes an availability hint, not saved URLs. Cover route authorization, revoked
sessions, redirects, malformed images, fallback order and editable-card rendering
with the password icon tests and TESTING.md checklist.

Connection provider marks: `connections/providerIcons.ts` maps built-in IDs to
public provider sites; private account values and instance URLs never enter the
lookup. The public `api.connections-provider-icon` route reuses the anonymous
DNS-pinned website-icon resolver, serves sanitized PNGs, and coalesces and caches
lookups by brand. Workspace products select their own official marks from page
metadata. Connections renders a local link mark while pending or unavailable.
The provider catalog uses a separate Settings Builder document with one editable
repeated card template. Its logo has normal upload and optional URL controls;
its Connect block calls the same scoped, synchronous OAuth gesture handler.

## Agent provider credential import

`api.credentials-import` 1.1.0 supplies a write-only admin-vault file import and
account/origin/destination-bound CLI handoff. `credentials/importContract.ts` is
the shared contract; `api/utils/credentials/{importCore,importService}.ts` own
validation and transactional one-use approval/receipt state. Browser operations
require a live root administrator cookie and exact expected actor; CLI operations
use a short-lived S256 proof. `components/CredentialImport` composes editable
settings blocks with a transient secret adapter. The existing admin integrations
view embeds direct import; `/credentials/import` is the approval page.
Version 1.1 adds a single-origin/environment OAuth client update for registered
confidential Connections labels, including Facebook. The CLI preflight checks
the selected format against the exact origin before acquiring the input file.

Run `test:credentials-import`, `test:credentials-import:browser` and the built
replica-set `test:credentials-import:acceptance`, plus capability/gateway tests.
Read [the agent credential runbook](../agent-credential-workflows.md) and the
provider-import checklist in `TESTING.md` for live account acceptance.

## Transaction-bound full-account mutation fence

`auth/fenceAccountSession.ts` is an internal home-plane composition helper. It
reuses canonical JWT/current-user resolution, requires the actual principal's
own supported full session and performs a fresh random session write inside
the content transaction. Revocation or selection changes therefore conflict;
no-op updates and caller-supplied actor IDs are not authority. The selected
ordinary-restore primitive currently refuses Character delegation and scoped
credentials; this is an explicit initial capability scope, not impersonation.
The real replica check covers wrong-account and revoked accepted-receipt retries.

## Anthropic Console connections

Secure Vault exposes the explicit `anthropic-api-key` kind alongside unchanged
`anthropic` Claude Code OAuth records. `ai/anthropicApiKey.ts` creates the native
Messages SDK with only the selected owner credential; `lopu/vaultProviderClient.ts`
applies the existing host/DNS/redirect fences and `lopu/chat.ts` reuses native tool
streaming. Console keys use separate provider billing. Save rejects setup tokens
and mode changes without a new key. No platform/admin credential is migrated.
Run `anthropicApiKey.test.ts`, `userVaultCore.test.ts`, `vaultProviders.test.ts`,
`voice.test.ts`, `chat.streaming.test.mts`, `completion.test.ts` and capability
coverage. Live Console inference and installed-native acceptance remain separate.


## Named Google service reads

`connections/googleServiceActions.ts` extends the shared named-operation catalog;
`api/utils/connections/googleServiceRequests.ts` validates fixed service/resource
requests and redacts exact credentials from complete results. The existing
`useNamedConnection` path retains owner/origin/environment, exact-grant refresh,
scope and post-read revocation fences. `NamedConnectionPanel` and its editable
block template expose resource IDs and opaque next-page actions. Existing grants
do not acquire operations automatically. See [service actions](../google-service-actions.md),
`namedServiceActions.test.mts`, `googleServiceRequests.test.ts`, and the existing
isolated OAuth-tab UI fixture. Provider consent/data acceptance is separate.
Connections access inspection: `GET /api/v1/connections/diagnostics` negotiates
`api.connections-diagnostics` 1.0.0, requires an exact connection and expected
owner, and uses registered provider `diagnose` adapters only. The service checks
owner, saved OAuth binding, selected origin/environment and unchanged encrypted
grant before and after probes. It never refreshes or persists. Facebook returns
actual grant names or unknown and separates minimal posts from engagement fields.
Connections 2.2 exposes requested/confirmed grant evidence; callbacks 2.1.1 verify
both default and named Facebook grants. Run `test:connections`, capability tests
and compiled Connections smoke; live provider acceptance is separate.
Personal-provider Lopu chat normalizes effort against the resolved saved model's
`providerModelFor` catalog in `userVaultCore.ts`, before metadata and SDK request
construction in `chat.ts`. Reply contract 1.23.1 preserves the selected credential
and BYO billing; Haiku 4.5's empty effort list omits `output_config.effort` rather
than mapping it to an invented thinking mode. Console SDK streaming regression:
`api/utils/lopu/chat.streaming.test.mts`; both manifest generators and personal
provider client requirements advertise the compatible reply PATCH. Voice retains
its existing strict tuning guard.

Browser passkey AppID compatibility: `passwords/browserPasskey.ts` validates the
empty/default or HTTPS same-site boundary documented by WebAuthn (PSL including private suffixes) and emits
`appid:false` for ordinary RP-bound assertions. `browserProviderCeremony.ts`
requires both frontend and active `api.passwords` 1.9.1 before AppID vault reads;
full request hashing retains AppID in the verification/session binding.
`browser-extension/page-hook.js` adapter 0.5.1 preserves input/output serialization
and delegates unsupported AppIDs/extensions unchanged. Run browserPasskey,
browserProviderAppId client, extension tests and `browser-extension/test/appid-browser.mjs`.

### iOS credential-provider host

Character creation: `auth/characters.ts` and `accounts/accountLinks.ts` bind an
optional normalized handle to the owner/request ID through a protected roster
receipt in the canonical registration transaction. `api.auth-characters` 1.3.0
adds chosen handles; `CharactersSettings.tsx` and `characterClient.ts` negotiate
that version for this operation. Run `test:characters` and the creation/receipt
regressions; see [Characters](../characters.md).

Admin scheduled invocation reporting: `Admin/PlatformReportingSettings.tsx`
composes `platformReportingSettingsBlocks.ts` through the normal editable
settings document host, uses exact account/origin transport and negotiates
`api.admin-platform-reporting` 1.0.0, groups 1.2.1 and users-profile 1.2.0.
The UI resolves public handles, selects private audience groups, preserves
same-account drafts and fences uncertain group creation. The synthetic browser
regression is `scripts/test-platform-reporting-ui.mjs`; real-account readback and
log delivery remain independent acceptance gates.

## Session error recovery

`components/Layout/RootRecovery.tsx` runs `utils/sessionRecovery.ts` while its
error screen is mounted. It probes the existing `/api/root-data` session GET
with the current query and validates its root contract before reloading the
current full URL. `hooks/backgroundRefresh.ts` coalesces probes, slows failures
and hidden-tab polling, and wakes on focus/online. A tab-local non-sensitive
reload guard prevents rapid boot/reload loops; thirty seconds of stable
successful `root.tsx` rendering clears it. Recovery never invokes the
temporary-account POST or other actions.
Run `test:root-data` and `test:hooks`; use TESTING.md's session read checklist.

When the route error is a chunk-load failure (`isStaleChunkLoadError` in
`utils/staleChunkRecovery.ts`: a deploy replaced the screen's code and the one
guarded reload did not fix it), the same screen instead says "A newer version
of Thingtime is available" with one Reload button, and hides the session and
desktop-connection controls. The session probe and its back-off still run.
`RootRecovery.test.tsx` (in `test:preview-build`) renders both cases.

Scheduled jobs in Admin use the editable `JobScheduleSettings` document,
`api.admin-job-schedules` and home database settings. The scheduler and signed
GitHub dispatch use the same registered job paths and one atomic UTC-day claim.
The default digest is weekly on Sunday. All other defaults run daily.

The Admin deployment profile editor uses separate editable blocks in
`Admin/deploymentProfileBlocks.ts`. The home-plane store in
`ciControl/deploymentProfiles.ts` protects each destination and revision.
`admin/ci/deployment-profiles` requires the active administrator, while
`integrations/ci/deployment-profiles` is a purpose-bound, signed controller
read. Register both through the API docs and Nitro catch-all.

## Automation switches (Admin → Automation)

One administrator on/off switch per automatic, repeating or scheduled feature;
all are off unless turned on. See `TESTING.md` → "Automation switches".

| Concern | Path |
| --- | --- |
| Switch catalogue, defaults, activity-id → switch mapping | `app/automation/automationSwitches.ts` |
| Settings singleton store (`automation-switches`) | `app/api/utils/automation/automationSwitchesStore.ts` |
| Public read (CDN-cached) | `app/routes/api/v1/automation/switches/_switches.tsx` (`api.automation-switches`) |
| Admin read/save | `app/routes/api/v1/admin/automation-switches/_automation-switches.tsx` (`api.admin-automation-switches`) |
| Browser enforcement | `app/automation/automationSwitchesClient.ts`, consumed by `app/activity/activityManager.ts` (`blocked`) and `app/hooks/backgroundRefresh.ts` (`blocked`) |
| Scheduled jobs | `claimScheduledDay` in `app/api/utils/automation/jobSchedules.ts` checks `scheduled.<job id>` |
| Admin UI (editable blocks) | `app/components/Admin/AutomationSwitchesSettings.tsx`, `automationSwitchBlocks.ts` |
| Native readers | `iOS/Shared/ThingtimeAutomationSwitches.swift` (iPhone + Watch), `macos/ThingtimeNode/Sources/ThingtimeNodeCore/ThingtimeAutomationSwitches.swift` |

When adding a new poller, register it through `activityInterval` or
`subscribeBackgroundRefresh` (unlisted ids fall under `web.other`), or add a
switch to the catalogue and check it before starting native or server loops.
Tests: `npm --prefix remix run test:automation`.

## Agent token requests

An agent that can only open links asks a user for a personal access token at
`GET /api/v1/user-request-token-get?payload={"user":"<username>"}`. Only
ordinary accounts are targets (not temporary or Character accounts). The owner
receives an `agent-request` notification on every device that opens
`/agent-requests?request=<id>`. There they approve with any combination of
the four rules plus individually ticked scopes from the shared catalog, or an
existing token, or deny. Every option is a tick box. Deciding requires a full session (`getCurrentUser`);
PATs, including through `-get`, get 401. Approval mints an allowGet PAT
(`createdVia: 'agent-request'`) or turns GET links on for the chosen existing
token. Selected things are granted through `grantThingAclEntries` with
`tt:token/<jti>` rows. A failure after minting revokes the new token and
releases the claim. Requests are `agent-request-v1` rows in the home `authOtps`
satellite (FUNDAMENTALS §3). A password reset deletes them and revokes PATs.
The agent's secret is the only way to collect the token, and the token string
is never stored or returned to the owner. Run `test:agent-requests`,
`test:notifications` and `test:pat-scopes`; see
[agent GET requests](../agent-get-requests.md) and the TESTING.md "Agent token
requests" checklist.

## Local AI endpoints (macOS)

**Secure Vault → Local AI endpoints** renders the account-editable
`localAIProxyBlocks.ts`. The renderer negotiates `node.local-ai-proxy` 1.0.0
through the Electron bridge. Electron verifies the active full account and
selected API origin using the same authenticated desktop identity read as
folder sync, then calls the signed Node's local XPC method
`local-ai-proxy.manage`. The bundled `MCP/src/nodeRuntime.ts` dispatches to
`localAIProxy/service.js`; no cloud route can forward commands or access host
loopback addresses. The service publishes the routes and feature versions
from its own listener, as described in the
[Node runbook](../../macos/ThingtimeNode/README.md#local-ai-endpoints).
