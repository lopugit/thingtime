# PR #1617 — Sign-in aliases, and passkeys that name their environment

- PR: https://github.com/lopugit/thingtime/pull/1617
- Branch: `claude/charming-mccarthy-d2cx4q` (base `main` a2512fd4, merged with
  `main` a130f7c3 before review)
- Date: 12 December 2026
- Feature map: [auth, accounts and admin → Sign-in aliases](../docs/feature-map/auth-accounts-and-admin.md#sign-in-aliases)

## Why

On the iOS app (dev environment), "Sign in with a passkey" failed with *This
passkey is unavailable in this account environment*. Every `*.thingtime.com`
environment uses the passkey domain (rpId) `thingtime.com`, but production and
development keep separate account databases (`THINGTIME_DATA_ENV`). A password
manager therefore lists every environment's passkeys together, all named after
the same username ("Lopu"). Picking the production passkey on dev can never
match a credential there, and the server answered with a generic failure.

The owner asked for sign-in aliases (`Lopu-dev`) so password manager entries
and passkey prompts can tell environments apart, with the rule that anything
after a hyphen is the alias, so usernames can't contain hyphens.

## What changed

### Aliases
- `api/utils/auth/signInAliases.ts`: one protected `sign-in-alias` Thing per
  alias (HOME things, `storageClass: 'control'`, `acl ['tt:user']`), with the
  complete sign-in name globally unique through root `uniqueKeys`
  (`signInName:<name>`, BinData). Create/list/delete/choose-passkey-name,
  `resolveSignInAlias` (the stored owner + alias must still spell the name),
  `signInNameClaimedByAlias` and a best-effort last-used stamp.
- `signInAliasNames.ts`: browser-safe naming rules and the
  `api.auth-sign-in-aliases` 1.0.0 contract constants.
- `routes/api/v1/auth/sign-in-aliases`: GET list; POST create, delete,
  passkey-name. Session accounts only (not service/temporary), same-origin JSON
  (415/403), rate limit `auth.signInAliases` (30/min), private/no-store. Each
  response includes the environment label and the passkey label.
- Login (`loginUser.ts`): `resolveLoginAccount` tries the exact username, then
  an alias. Password and email 2FA checks are unchanged.

### Usernames
- `registerUser` refuses `-` before an invite is touched. Invite usernames and
  Character handles drop `-` from their patterns. `createUserAccount` refuses a
  name an alias already holds (covers service accounts and generated ids, which
  may still contain hyphens).
- Existing hyphenated accounts keep working because the exact username wins.

### Passkeys
- Registration options use the chosen alias for `user.name` and
  "Display (alias)" for `user.displayName`. The first alias is chosen
  automatically; deleting it falls back to the username.
- `hooks/passkeySignals.ts` calls only `signalCurrentUserDetails` (rpId + this
  environment's user handle). `signalUnknownCredential` and
  `signalAllAcceptedCredentials` must never be used here: with one rpId across
  environments they would hide or delete passkeys that are valid elsewhere.
- `finishPasskeyLogin` returns one message for every unknown/revoked/mismatch
  case that names this environment (`describePasskeyEnvironment`).

### UI
- Settings → Security → Sign-in aliases (collapsed `SettingsSection`), built
  from the editable block document `signInAliasBlocks.ts` through
  `SettingsDocumentHost` + `TransientBlockHost`. Display state is the pure
  `signInAliasesScope.ts`. Paints from a per-origin, per-account local cache;
  the cache is cleared on logout. Feedback uses Lopu toasts; deletes confirm
  in-row.
- Register form shows an inline hint when a hyphen is typed.
- `/settings#sign-in-aliases` and `#account-passkeys` open the Security tab.

### Contracts and fixtures
- `api.login` 1.4.0, `api.auth-register` 1.4.0,
  `api.auth-passkeys-register-options` 1.3.0, `api.auth-passkeys-login`
  1.3.2, `api.auth-characters` 1.4.0, `api.auth-invites` 2.3.0, new
  `api.auth-sign-in-aliases` 1.0.0. Client minimums are unchanged.
- The CI API suite (`app/tests/api`) and ~60 scripts that registered
  hyphenated usernames now use underscores. Scripts that call
  `createUserAccount` directly were left alone.

## Debugging notes
- The first Playwright run "failed" to clear the input and delete a row: the
  wait matched the live hint text (`You'll sign in as ada-laptop`) before the
  row existed. Waiting on the row's `<strong>` fixed the test; the UI was right.
- The WebAuthn rename signal is refused on `127.0.0.1` (an IP is not a valid
  rpId), so the local check only shows that nothing breaks; on
  `*.thingtime.com` the browser accepts it.

- First CI round: the first fixture sweep had only matched literal
  `username:` values, so CI caught `seed-fixture.test.mjs` and
  `storage-recovery.integration.mts` still registering hyphenated names. A
  second sweep traced every registration caller (helpers that append a
  suffix, `ADMIN_USERNAMES`, later logins and assertions) and fixed 27 more
  files, plus two stale `timeline-quota-admin-` assertions from the first
  sweep. CodeQL flagged two touched verify scripts whose fixture passwords
  came from `Math.random()`; they use `randomBytes` now.
- The Windows native-password job failed once with "Windows access check
  unavailable" (10 s timeouts) on a commit that only changed `remix/scripts`;
  the fresh run on the next head passed.

## Verification
See the PR description. Local disposable replica set + dev stack: real API
checks, headless API suite 1038/1038, Playwright at desktop and 360px, unit
suites, typecheck/ratchet and full lint (0 errors).

## Remaining
- Physical-device acceptance on the iOS app and with iCloud Keychain /
  1Password (save as `<username>-<alias>`, rename via the Signal API).
