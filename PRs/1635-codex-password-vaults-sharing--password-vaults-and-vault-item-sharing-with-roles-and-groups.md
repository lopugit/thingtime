# PR #1635 — Password vaults and vault/item sharing with roles and groups

- PR: https://github.com/lopugit/thingtime/pull/1635
- Branch: `codex/password-vaults-sharing` (base `main`)
- Date: 13 December 2026
- Contract: `api.passwords` 1.11.0
- Guide: [Password manager → Vaults and sharing](../docs/password-manager.md#vaults-and-sharing),
  [sharing feature map](../docs/feature-map/sharing-and-audiences.md#password-vault-sharing)

## Why

The owner asked for 1Password-style vault creation and management, plus
vault and single-item sharing with people and groups, so logins and one-time
code accounts can be shared with colleagues and family.

## What changed

### Server (`remix/app/api/utils/passwords/`)

- `access.ts`: key domains and role resolution.
  - Personal items keep the account key.
  - A vault uses `passwordVaultKey`, subject `password-vault:<id>`.
  - An individually shared item gets its own `passwordItemKey` on first share,
    subject `password-entry:<id>`.
  - Shared keys are random and wrapped by the deployment recovery key under the
    `thingtime-password-shared-key:v1:` namespace.
  - The actor's group principals resolve lazily, home plane only.
  - `fenceSubject` writes `passwordAccessFence` so a save racing a grant change
    conflicts instead of slipping through.
- `vaults.ts`: list, save and delete vaults, and list, save and revoke grants.
  - Grants are protected `password-grant` Things: `ownerId` is the subject's
    storage owner, `targetId` is the principal.
  - Vault delete is owner-only and resumable. It tombstones the vault and unsets
    its key in one transaction, then removes items, entry grants, files and
    vault grants in batches.
- `passwords.ts`:
  - `scope` (`personal`, `shared`, `all` or a vault id) on list, catalog and export.
  - Access-aware read, save, delete, files, fill and verification.
  - `move` re-seals an item, its icon and its file keys into the target domain.
  - `ensureShareableEntryDomain` re-keys an item the first time it is shared.
- The route answers vault operations only after rechecking the live session.
  Responses always carry the **caller's** `ownerId`.

### Client and UI (`remix/app/passwords/`, `remix/app/components/Passwords/`)

- `vaults.ts` and `vaults.client.ts` hold the contract, roles, validators and
  client wrappers. Vault operations need `api.passwords` 1.11, and older
  origins hide the vault UI.
- `PasswordVaults.tsx` provides:
  - the vault rail and select
  - the create/edit dialog
  - the settings dialog, with collapsed Details, People & groups, Leave and
    Delete sections
  - the people and groups picker (`/api/v1/users/search`, `/api/v1/groups`)
  - the item Sharing and Move sections
  - `usePasswordAccess`
- Every surface is an editable Builder block document (`password-vault-nav`,
  `-header`, `-form`, `-settings`, `-entry`).
- `PasswordEntryEditor` and `passwordEntryBlocks` give viewers read-only
  inputs and disable editing controls and uploads. Copy, Show and one-time
  codes stay available.
- `PasswordPreviewList` adds vault and Shared badges, migrated into saved card
  layouts once. On narrow cards they wrap onto their own row.

### Invites (`api.passwords` 1.12.0, follow-up request)

- Sharing with a person creates a grant with root `passwordGrantPending: true`.
  `grantRole` in `access.ts` ignores pending grants, so every access path
  (lists, read, catalog, files) treats them as no access.
- `vault-list` returns `invites` for the caller; `invite-accept` clears the flag
  under the subject's access fence. Declining reuses `grant-revoke`.
- The invitee gets a `system-message` notification linking to
  `/passwords#invites`. The Pending invites list is a block in the vault nav
  document; owners see "Invited, not accepted yet" in People & groups.
- Group grants are not invites: the group's membership is the consent.

## Debugging notes

- **Shared reads were rejected by the client.** The route spread `result`
  after `ownerId`, so the item owner's id replaced the caller's and
  `client.ts`'s owner check failed. The caller's id now wins. This is covered
  by `passwords.test.ts` and the vaults integration.
- **Personal catalog entries.** Personal entries briefly gained
  `vaultId: null`, which broke the verification integration's exact preview
  key allowlist. Personal entries now omit `vaultId`, and the allowlist names
  the new non-secret keys.
- **Group resolution on every request.** Resolving groups eagerly added a
  query to every request and broke the icon listing tests. Principals are now
  resolved lazily.
- **Scanner false positives.** CodeQL read the SHA-256 digest of vault details
  (name, description, icon, colour) as a weak password hash, because the
  identifiers contain "password". Those details are not secret, so a replayed
  vault save now compares them directly and the hash is gone. The vaults
  integration covers the replay (same save id returns the same revision; a
  reused save id with different details gets 409). GitGuardian flagged two
  attachment filters (`attachmentPurpose: 'password'`) as generic passwords;
  they now go through the shared `fileMatch` filter. The first commit still
  contains those lines, so GitGuardian, which is not a required check, may
  stay red on this PR.

## Verification

- `test:passwords` 192/193 (1 pre-existing skip). Route, capability and vault
  block tests 199/199.
- `test:passwords:vaults`, `test:passwords:verification` and
  `test:passwords:record-storage` pass on a disposable replica set.
- `tsc` and `typecheck:ratchet` are at 0. Full lint has 0 errors.
- Browser QA used a disposable local database with throwaway owner,
  collaborator and outsider accounts. It ran at 1280 px and 375 px, scrolled
  to the bottom. Steps are listed in `TESTING.md` → "Password vaults and
  sharing".

## Known limitations

- The group picker offers owned groups only, although the server also accepts
  member groups.
- Customised saved entry-editor layouts lack the read-only bindings. The
  server still refuses viewer edits.
- There is no ownership transfer. Group grants skip the invite step.
- Items an editor adds count toward the editor's storage.
