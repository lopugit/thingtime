# Password manager

`/passwords` is an account-private credential library. Each account can own many
independent entries for the same service. Entries use the protected
`password-manager-entry` Thing schema with ordered fields, masked secrets and
extensible custom fields. The password page uses ordinary editable block
templates for its header, repeated cards/fields, transfer dialogs, QR and native
controls, attachments and source/history panels. The Settings document host
saves only layout templates. An explicit transient adapter hydrates allowlisted
named inputs/textareas from live closure values; decrypted values never enter
ComponentDataScope, saved block props, global Thing state, local caches, generic
Action history or request diagnostics. Enter submits the enclosing entry after
required-field validation. Hide/owner/origin changes revoke private controls;
backgrounding masks them without discarding unsaved drafts. Entering Builder
mode clears control values and cancels the adapter lifetime.

## Copy field values

Each ordinary field has an individually editable **Copy** button. Concealed
values stay masked while copying. TOTP fields use **Copy verification code**
to copy the current code only, without its countdown or setup seed. Passkey
entries do not expose Copy controls for signing fields.

The transient `field.copy` binding contains only the field ID; its adapter reads
the current value from component memory and writes directly to the clipboard.
Values never enter Builder scope, saved layouts or Action history. Success and
failure use fixed, non-secret status text. Editing a value, changing entries,
masking, closing, changing account/data plane or entering Builder invalidates
pending work and feedback. A clipboard write already submitted to the browser
cannot be revoked; its late completion cannot restore stale feedback.

Verification on 26 October 2026: the focused password suite passed 56 tests with
zero skips. All 11 isolated Chromium acceptance groups passed, covering masked
copying, TOTP codes, clipboard rejection, stale feedback, independent Copy-label
editing and desktop/mobile page scrolling. The clipboard device boundary was
synthetic; real clipboard delivery, installed/native and production acceptance
remain separate gates.

## Native verification-code setup

The iOS host and the separate macOS Thingtime Passwords companion register
`otpauth` for TOTP setup. AutoFill's `ProvidesOneTimeCodes` capability fills saved
codes; URL registration and an actual intake handler provide the separate
system **Set Up Codes In** path. Migration and HOTP schemes are not registered.
Apple describes scheme registration in its [default-app updates](https://developer.apple.com/documentation/updates/defaultapps).

The shared parser rejects duplicate/unknown query options, invalid Base32
padding/residual bits, unsupported parameters and non-TOTP payloads. A native
memory-only inbox retains one setup for at most ten minutes. Another incoming
setup cannot replace it, and warm delivery does not reload an existing editor.
Unbound input survives normal login navigation; navigation after owner/document
binding cancels it. No setup value enters a navigation URL, generic bridge log,
clipboard, persisted layout, Timeline or restoration state.

The companion uses `WKWebsiteDataStore.nonPersistent()` and normal sign-in.
The configured linked origin and owner constrain that sign-in, but its stored
native credential is never injected into the new browser. Missing native
metadata uses the build's explicit HTTPS origin; locked/unreadable metadata
never silently selects a different origin. Pending input remains in memory while
the destination is unavailable and is retried when the app becomes active.

The separate `window.thingtimeAuthenticatorSetup` version 1.0.0 surface supports
`ready`, `consume` and `cancel`; native events are `available`, `setup`, `status`
and `unavailable` (plus request-scoped `expired`). This narrow companion does not advertise the unrelated
connect/sync bridge. Intake requires the exact configured HTTPS origin,
main-frame `/passwords` without query/fragment, a fresh immutable document nonce,
an editor nonce, the home data plane and a server-verified current owner. The
host reads the existing paginated metadata GET using only that WK session's
HttpOnly cookie, rejects redirects and negotiates `api.passwords` >=1.2.0 in
major 1. It rechecks the cookie after verification. The setup URI is delivered
only after an explicit create/attach choice, using WebKit arguments targeted at
the captured frame. Execution-time origin/path/document/editor-scope guards
prevent delayed delivery into a new page or account.

The separate `password-authenticator-setup` settings document exposes the notice
for accounts that already customized their password layout, without replacing
those saved blocks. The existing individually editable PasswordManager notice, buttons and masked
field controls hold the resulting draft in component memory. Existing drafts
remain unchanged until explicitly selected; Save uses the existing owner and
revision guards. Account/data-plane changes, logout, cancellation, expiry and
navigation retire pending native authority. Full signed macOS/iOS menu, Safari
QR handoff, sign-in and real saved-code acceptance remain separate from unit,
JavaScript-model and unsigned build checks.

## Anonymous device vault

Open `/passwords`, or Settings → Security → Device passwords, without signing in.
Choose a separate passphrase of at least 12 characters. The normal field editor,
local TOTP/QR helpers and acknowledged CSV/1PUX importer/exporter work through the
device adapter. This vault does not require server secrets, a database, an account
or a network connection after the offline shell has been installed. WebCrypto
requires a secure context (HTTPS or loopback).

The existing version-2 AES-256-GCM value envelope and version-1 scrypt password
wrapper are shared between browser and server. Browser/server interoperability is
tested. Device authenticated data binds the browser origin and complete workspace
scope, plus key, record and purpose. Titles, categories, field definitions and
values are encrypted together; only record IDs, revisions, timestamps and retry
metadata remain visible in device storage. Retry identities are keyed HMACs.
Password entries and encrypted file metadata use the same 16 MiB codec ceiling
as the account writer. MongoDB measures the complete encrypted BSON document,
so its actual admissible plaintext is smaller; a device save does not promise
remote admission. Device storage accommodates the base64 envelope and fixed
retry metadata using actual browser capacity. Provider
credentials and key wrappers retain their separate defaults. Passphrases remain
limited to 4,096 UTF-8 bytes and listing/export uses 50-entry pages. Native storage
quota failures roll back the workspace transaction. One password KDF runs at a
time per JavaScript realm. Remaining buffered import/preview paths and native
large-data acceptance are still open; this does not claim unlimited storage.

The unwrapped key stays in tab memory. Manual lock, page teardown, workspace
invalidation or five minutes without use clear it and unmount the editor. Each
tab unlocks independently. Transaction guards reject writes after cancellation
or lock; revisions preserve stale editor input instead of overwriting another
tab's saved entry. Missing keys or damaged ciphertext fail visibly and retain the
encrypted records. There is no passphrase reset or server recovery for this vault;
normal explicit exports contain plaintext and still require acknowledgement.

Anonymous entries never create account sync commands or become account content
on login. They are excluded from ordinary Things, Timeline, transfer exports and
request diagnostics. Anonymous native AutoFill is not enabled. Account workspaces now use the encrypted device adapter described below.
Settings provider/environment credentials and signed native offline integration
remain separate unfinished acceptance items.

## Account device access and sync

In an account workspace, the normal password editor uses a separately encrypted
device copy with its own passphrase. This phrase is not sent to the server and is
not the account password. After initial setup/unlock, existing entries are read
through the normal session-bound API and encrypted before retention. A retained
account workspace can unlock, edit, delete and export while offline with
`user: null`; its local pointer grants no network authority.

Local mutations commit their encrypted entry and encrypted account intent in one
workspace transaction. Pulls and uploads run independently of editor completion.
Each upload freezes the normal write ID, content and expected server revision
before sending; retries reuse that exact command. Per-entry claims prevent tabs
from racing later revisions past an unresolved write. Invalid receipts and lost
responses retain the encrypted retry. Definitive refusals block that entry for
review while unrelated entries continue syncing. Background work does not extend
the five-minute unlock timer; locking aborts outstanding operations and leaves
unacknowledged commands encrypted for the next unlock.

Every request requires matching confirmed account, browser/API origin and selected
data-plane leases and sends the existing expected-actor/data-plane headers. The
password API itself still stores account credentials on the home plane. It has
no generic request-history path, automatic fallback or saved bearer credential.
Requests have a 20-second timeout and bounded response parsing. Identity or
confirmation changes abort requests before response adoption. These device copies
remain separate from anonymous entries and other account/origin/plane partitions.

Refused entries offer explicit choices: keep the device version as a new entry,
or discard its pending changes and use the account version. Both read the current
account value and compare the local revision again before committing. Creating a
copy and replacing the original projection are atomic, including quota failures.
An uncertain write cannot be discarded through this conflict UI. Other unsaved
editor fields are preserved; reopen the entry to load the resolved saved version.

Refresh processes the canonical 50-entry pages until completion, without a total
page-count cutoff. Empty continuing pages, repeated cursors and duplicate entry
identities fail visibly. Cancellation, locking and identity changes stop response
adoption. Partial refreshes retain existing entries and validated pages; retry
starts from the beginning and only a complete traversal can retire missing account
entries. Concurrent local edits/pending commands are protected. A single scoped
pull token also fences older tabs, including when the newer pull confirms the
same revision or fails midway. The token contains no entry values or credentials
and is retained after completion/failure so an old pull cannot resume cleanup.
An older superseded pull returns that outcome normally; it must not start an
error-retry timer that could repeatedly interrupt the newer long traversal.
Remote or storage failures remain visible while previously saved entries stay
available. The existing account native-provider controls remain available only
with a confirmed account; signed-device/offline provider behavior is not verified
by these web fixtures.

## Account storage and access
Password fields in an open entry have an explicit **Copy** control. Copy writes
that field's current draft value to the browser clipboard without revealing it,
saving an edit, or recording a notification/history event. Empty values cannot
be copied. Success and clipboard refusal use secret-free inline status. The
control requires the ordinary authorized entry read; it adds no retrieval API
or verification bypass. Native passkey entries do not enable copying signing
fields. The shared fields renderer enables this only with `copyPasswords`.
Clipboard contents are left to the user and operating system; the application
never reads them or schedules a later clipboard overwrite.

## Storage and access

`api.passwords` 1.8.0 uses the home data plane. GET returns 50 metadata records
at a time. Optional `q` searches all owned title metadata before pagination using
a case-insensitive literal substring (outer whitespace is ignored). Keep the same
query on subsequent pages; restart without a cursor when it changes. Field values
remain encrypted and are never searched. The UI cancels obsolete list requests
and keeps prior matches visible while a new search is pending. POST requires a full, live user session and `expectedOwnerId`:
`read`, `save`, `delete`, `move`, `export`, `catalog`, `verify-passkey`, the `vault-*` and `grant-*` operations (see [Vaults and sharing](#vaults-and-sharing)), and the `file-*` lifecycle operations. Export pages decrypt at most
50 entries using one bounded query and one account-key load. Scoped tokens, service accounts,
temporary accounts and internal Action identities are not vault sessions.
`catalog` returns names, usernames, exact HTTPS domains and public passkey
identifiers for native selection; passwords, TOTP seeds and signing keys are
excluded. Responses are private/no-store. The native picker checks the same
account again before filling and requires device-owner verification.

Field contents are AES-256-GCM encrypted with a random account data key, using
owner, key ID, record ID and purpose as authenticated data. The key is wrapped
with the user's password (scrypt) after successful password sign-in, and with
each live session (HKDF). Existing or SSO-only sessions can establish the
recovery/session wrappers before a password wrapper exists. A separate
server recovery wrapper is deliberately retained for the requested background
access and account recovery. This is **server-assisted encryption**, not a
zero-knowledge vault. A deployment administrator with both the recovery key and
database access can decrypt it. Password reset atomically replaces the password
wrapper while preserving the data key and revoking old sessions.

The title and credential category are private plaintext metadata; all field
labels, field values and ordered field definitions are inside the encrypted
payload. Password entries use canonical accounted Thing transactions. Revision
checks prevent stale writes; stable write IDs make retries idempotent; minimal
value-free deletion tombstones prevent delayed resurrection. General Thing
read/write/search/export and Timeline do not expose these protected records.
Imported password history is retained encrypted and available through the entry editor. Neither library persists decrypted vault content or password history.
Draft edits stay in component memory, are masked when the tab loses focus, and
clear on account change, navigation, page teardown or Hide values.

The standard web API refuses implicit production fallback. The installed
Electron shell has an explicit exception: its loopback UI uses its selected
HTTPS account endpoint, with main-frame, origin and account checks. No alternate
endpoint is tried when a password request fails.

## Vaults and sharing

`api.passwords` 1.11.0 adds named vaults and sharing, similar to 1Password
shared vaults. **Personal** items behave exactly as before. A vault has a name,
optional description, emoji icon and colour, and holds any number of items. Its
creator is the owner. The Passwords page lists *All items*, *Personal*, *Shared
with me* and each vault, with item counts and role badges.

Access is granted to a person or an audience group with one role:

| Role | Can do |
| --- | --- |
| Owner | Everything, including deleting the vault. Implicit for the creator; not grantable. |
| Manager | Add, change and remove people; rename and restyle the vault; everything an editor can. |
| Editor (*Can edit*) | Add, edit, move into, delete and attach files to items. |
| Viewer (*Can view*) | Open, copy, use one-time codes and AutoFill. No changes. |

An individual item can also be shared from its editor with **Can edit** or
**Can view**, without sharing a whole vault. Only a personal item's owner or a
manager of its vault can share it. When access comes from several grants (a
person grant and a group, or a vault and an item), the strongest role applies.
Anyone can leave a vault or shared item by removing their own access. Group
grants use [audience groups](feature-map/sharing-and-audiences.md); only groups
you own or belong to can be chosen, and removing someone from the group revokes
their access immediately. Group membership is always read from the home data
plane.

**Invitations** (`api.passwords` 1.12.0). Sharing a vault or item with a
person creates a pending invite, not access. The person gets an in-app
notification ("… invited you to …", linking to `/passwords#invites`), and the
Passwords page shows a **Pending invites** list above the vaults with **Accept**
and **Decline**. Until they accept, the pending grant opens nothing: the vault
and items stay hidden and return `404`. An invite shows the vault name or item
title, the role and who sent it, never any item contents. `vault-list` returns
`invites`; `invite-accept` with `grantId` accepts, and `grant-revoke` with the
same id declines. Owners and managers see **Invited, not accepted yet** next to
the person in People & groups, and can change or withdraw the invite. Changing
the role of a pending invite keeps it pending. Group grants apply at once,
because the group's own membership is its consent.

Every request re-resolves the caller's role from current records. Read, copy,
catalog/AutoFill, one-time-code, passkey-verification and file downloads require
view access; save, delete, move and file changes require edit access. People
without access receive the same `404` as for a missing item. Website passkey
approvals never authorize vault or sharing operations.

**Encryption.** Each vault has its own random AES-256-GCM data key, and so does
each individually shared item once it is first shared. These keys are wrapped by
the deployment recovery key, so they are server-assisted like the account key:
any authorized member's live session can use them, and a deployment
administrator with database and recovery-key access can decrypt them. Raw keys
never leave the server, so removing someone needs no key rotation. Unshared
personal items stay bound to the owner's account and session keys. Moving an
item between vaults or back to Personal re-encrypts its fields, icon and
attachment keys in one transaction; only the person who added an item can move
it to their Personal items. Deleting a vault (owner only) first discards its key
and tombstones it, then removes its items, attachments and grants in resumable
batches; repeat the delete to resume an interrupted cleanup.

**Storage and limits.** Vaults and grants are protected `password-vault` and
`password-grant` Things that generic Thing reads, writes, search, sharing,
history and Actions cannot reach. Items keep their creator as storage owner, so
items an editor adds to someone else's vault count toward the editor's storage.
Every grant change also writes its vault or item, so a save racing a revocation
fails with a conflict instead of completing after access was removed.
There is no ownership transfer yet; to hand a vault over, make the new person a
manager, or move items into their vault.

For older clients the GET list keeps its default *personal* scope. `scope=all`,
`shared` or a vault id selects other views; `catalog` defaults to *all* so
AutoFill and one-time codes cover shared items, and `export` stays *personal*.
`npm --prefix remix run test:passwords:vaults` exercises the complete flow on a
disposable MongoDB replica.

## QR codes and transfer

Upload PNG/JPEG/WebP or choose a screen/tab using the browser capture picker.
Images are decoded locally and discarded; streams stop after the capture.
`otpauth://totp` imports generate SHA-1/256/512 codes with 6 or 8 digits. The
screen-capture permission/picker is controlled by the browser/OS. On devices
without screen capture, upload a screenshot instead.

Each scanned setup QR becomes its own **Verification code** field, because some
services allow several authenticators. The field records `addedAt` (ISO 8601,
UTC; `api.passwords` 1.13.0) and shows it in bold as "Added <date>", so codes
from different setups can be told apart. A One-Time Password field added
from **add another field** is dated the same way. After a scan the entry
switches to edit mode, the fields renderer scrolls the new row to the centre
(`selectedId`) and marks it selected (`data-tt-selected`), which gives the row
the `QUIET.fieldGroup` selected glow until the entry closes.
The scan result appears under the scan controls (green on success, red with
the reason on failure) until dismissed, plus a Lopu toast. Cancelling the
screen picker is silent.

### Native companion keyboard editing

The accessory companion installs a standard AppKit Edit menu so Command-V,
Command-A, Cut, Copy and Undo/Redo reach the focused WebKit responder. Menu
items use standard selectors and nil targets; there is no custom clipboard
reader, event monitor or JavaScript credential delivery.

Installed acceptance on 1.0.9/build10 found that Command-V left the login
password empty, while the password field's native context-menu Paste inserted
masked text and normal login succeeded with the same saved credential. The
login error handler does not itself clear the controlled password. The missing
accessory-app Edit menu was the source defect; this does not establish a bad
saved credential. The 1.0.10/build11 fix preserves the companion's identity,
entitlements, destination/account checks and transient authenticator inbox.

Run `swift test --package-path apple/Passwords` for the actual host menu's
selectors, command modifiers and responder-chain targets. The macOS host compiles
the same menu source; it is excluded from the production core library and iOS.
After signed installation, verify Command-V into a focused synthetic password
field, Command-A, Cut/Copy and Undo/Redo in ordinary editable text, and normal
sign-in using supported credential delivery. Never read or log the clipboard to
test shortcut delivery. Context-menu Paste remains a supported normal fallback.
The native header shows only the configured destination during normal use;
verified readiness clears stale native sign-in copy. Web review/save/cancel
messages stay in the web surface. Native setup or authentication errors remain
visible when the webpage cannot initialize, until verification succeeds.

### Native authenticator setup links

The macOS Passwords companion and iOS shell register `otpauth` and validate only
`otpauth://totp` setup links. HOTP, migration payloads, malformed Base32 and
unsupported/duplicate URI parameters are refused without logging the input.
The pending URI is memory-only, expires after ten minutes and is consumed once.
It is never put into navigation URLs, local storage, saved layouts or a generic
Action. Opening another setup preserves the current pending request and draft.

The companion uses a separate nonpersistent browser session: sign in normally
to its displayed configured HTTPS origin and linked owning account. It never
copies the native AutoFill session into that browser. A locked or unreadable
linked destination cannot fall back to another origin. Destination/account
changes cancel setup and replace that ephemeral browser session.

The narrow `thingtimeAuthenticatorSetup` bridge is independently versioned at
1.0.0. It verifies the exact main-frame `/passwords` document, origin, live
account, home data plane and document nonce before one-use delivery. Existing
`api.passwords` compatible 1.2+ is required; the current API remains 1.9.1.
The web bundle must also contain the matching review bridge. No HTTP endpoint
or server permission is added. Logout, navigation, cancellation and scope changes
retire pending delivery. Setup enters the ordinary controlled draft only after
**Create new entry** or **Add to current draft**; **Save entry** remains a separate
explicit action through the existing encrypted vault API. Passkey entries cannot
receive an authenticator field.

Review status, labels and buttons are separate editable Password Workspace
blocks. No seed is passed into their saved layout or binding scope. QR import
and passkey device ceremonies retain their existing separate paths.

Build the companion through the existing `build-native-passwords.mjs` tooling;
use its complete isolated host/provider/Keychain/build/staging overrides for
development. An isolated helper's optional `ThingtimeDesktopBundleIdentifier`
metadata may select its corresponding development desktop app; it never opens
the production app by default. Keep stable signed app replacement separate.

Run `pnpm --dir remix run test:passwords`, `swift test --package-path apple/Passwords`
and `node remix/scripts/test-authenticator-setup-ui.mjs` (optional absolute
`TT_PLAYWRIGHT_MODULE` for an existing Playwright installation). The browser
harness uses a disposable profile and synthetic in-memory API transport; it
checks review, explicit save, draft preservation and desktop/mobile layout.
It does not prove installed OS menu selection, real-account sign-in or provider
acceptance. Complete those through the final signed app, compare a saved code
with an independent authenticator and exercise cancel/reload/account changes.

A `FIDO:` passkey QR is a live cross-device ceremony, not a transferable signing
key. Importing its image does not register a passkey. Native passkey creation
is implemented by the signed Apple credential provider described below. A passkey
reference can record the location of a key held elsewhere.

Import/export supports 1Password 1PUX v3 and CSV, Chrome CSV and Apple Passwords
CSV. Imports preview every entry using ranged ZIP reads and a streaming JSON/CSV
parser. There are no product caps on archive bytes, expanded bytes, entry counts,
field counts, labels, or value lengths. The first 50 preview titles are a display
window. Saving uses stable write IDs and resumes after the last acknowledged item.
The database still imposes its actual 16 MiB BSON document ceiling on individual
encrypted entry documents; ciphertext overhead counts toward that capacity.
Deployment transport ceilings and available browser memory also remain real
platform constraints, not configurable product caps.

The coverage target is every datum in a 1PUX v3 file: all known and unknown item
categories, structured field values, sections and field attributes, tags,
favourites, archived state, IDs, timestamps, URLs, linked-item references, account
and vault attributes, password history, documents, attachments, icons, and unknown
properties. Standard fields are editable through the password field templates.
Structured addresses, SSH keys and other recognised structured fields expose
separate string, number and boolean property controls, including nested arrays
and unknown members. Those controls preserve sibling data and original scalar
types. Null values and empty containers are labelled explicitly; use the JSON
editor to change their type or add properties. Unsupported or unsafe structures
retain the masked JSON editor. Imported property names and values are hydrated
only into the private live editor, never saved in a Builder layout or display
scope. The original item
and its account/vault attributes remain encrypted for inspection. A separate
archive entry owns every original ZIP member, including exact export.data and
export.attributes bytes, so unknown structures and original numeric literals
are recoverable even when the editor has no specialised widget for them.
Related source files are shown from imported entries. This is data preservation
and editing, not a claim to implement every 1Password application feature.

Files use the canonical multipart attachment lifecycle and storage accounting.
Each is a relational attachment Thing with purpose=password and targetId pointing
to its saved password entry. Browser AES-256-GCM encryption uses 1 MiB frames,
unique per-file keys/nonces, and authenticated file identity, plaintext size and
frame number. File names and keys are sealed with the account vault key. Only the
full-session password API can authorise file operations; ordinary attachment
content/export/copy/mutation routes cannot access them. Ciphertext is excluded
from external content moderation. Parent deletion tombstones the entry before
retryable exact-version object cleanup. S3's platform limits still apply.

1PUX backups stream JSON and file members into one ZIP. Original source members
and relationships are carried in the Thingtime vendor extension and restore with
new owner-local IDs. Other readers can use the standard item fields; unfamiliar
extension data may require Thingtime to restore. CSV has no attachment/custom
field representation; Chrome CSV also omits TOTP. Large CSV exports use numbered
files inside a ZIP. Desktop 1Password exports omit usable passkeys; those require
its mobile Credential Exchange flow. Thingtime's native passkey fields survive
its own backups, but other managers may treat them as ordinary custom data.
All export files contain unencrypted secrets; the UI requires acknowledgement.

## Password generator and entry icons

In edit mode, **Generate a password** opens an editable password generator for each password field.
Length, uppercase, lowercase, digits, allowed symbols, ambiguous characters and
explicit exclusions are configurable. WebCrypto supplies randomness with unbiased
index selection; required classes are shuffled. The default is 20 characters.
Generated values go directly to the selected masked draft field and are persisted
only by Save entry. They do not enter Builder scope, layout data, editor history,
local storage or request diagnostics. Non-secret generator preferences are scoped
to the account and origin. Closing the entry or changing its owner/target cancels
pending generation.

Apple Account, GitHub and Google presets show source-linked guidance. Strong and
Microsoft (recommended) are recommendations, not assertions of platform policy.
Presets remain editable and cannot guarantee acceptance by a service's breached-
password, account-specific or future policy checks. The generator, icon controls
and passkey guide are composed from individually editable settings blocks.

An entry can use an uploaded image or an explicit HTTPS image URL. Website favicon
loading is opt-in. Remote images are fetched anonymously in the browser with no
referrer and no redirects; the image host must permit anonymous CORS. A failed or
unsupported image shows a generic icon and the upload alternative. There is no
server proxy or third-party favicon lookup. Uploads use the existing encrypted
password attachment lifecycle and require a saved entry and private-upload access.
Icons appear in the list and beside the entry title. Removing an icon clears its presentation
reference without deleting the underlying attachment.

The full icon descriptor remains in the encrypted entry. A separate authenticated
`password-icon` envelope supplies presentation metadata to a bounded, owner-scoped
list query without decrypting or projecting credential values. Missing or corrupt
legacy icon envelopes fall back safely. Account/session fences apply before the
list is returned. Backup restoration maps an icon's original attachment ID to its
new owner-local file ID and preserves retry-safe write identities.

## Browser passkeys and settings

The drawer's **Password manager** opens `/passwords`; its dedicated settings
category is `/settings/passwords`, shared by popup and full-page Settings. Both
use individually editable layouts. Thingtime account sign-in passkeys stay in
**Security**, reached through the explicitly labelled link in Password manager
settings; they are different from passkeys saved for other websites.

The web vault works on supported secure browser origins with a live account and
WebCrypto. Saving and using a passkey for another website additionally requires
an installed provider. On macOS, prefer the connected and enabled native Thingtime
Password AutoFill provider; Chrome can use it without a Thingtime browser extension.
The optional opt-in [Chromium extension](../browser-extension/README.md)
relays that website's registration or sign-in to `/passwords/provider` at the
user-selected trusted Thingtime origin. Each approval shows the website, RP domain
and account, applies the current Thingtime password-confirmation preference, and uses encrypted
vault storage. Registration completes only after exact saved-credential readback;
assertions revalidate the session and unchanged credential before returning.
Retries retain the same immutable request and write identity. Cancellation,
navigation, account changes and expired requests discard pending authority.

`verify-passkey` returns the request's UUID and a non-secret `sessionBinding`
after fresh password verification or an active server-validated device approval. New 1.5 clients send the exact purpose/RP/entry context, and every subsequent catalog, read and save in
that ceremony sends `passkeySession: { requestId, binding: sessionBinding, context }`.
The API binds this comparison value to the selected Thingtime origin, account,
request and exact authenticated session, and rechecks live revocation before
returning. Replacing a session for the same account invalidates the pending
ceremony. An uncertain-write retry preserves its original binding, credential
and write identity and rechecks the current verification policy. Legacy 1.4 clients still confirm freshly. The binding
is not a bearer credential and reveals no authentication token or session ID.
Readback compares complete entries through the canonical password-entry
validator, preserving exact signing-key, user-handle, RP and credential values
while accepting the writer's normal field-property ordering.

The extension is off by default and requires explicit installation and enablement.
It is a Chromium MV3 integration, not a browser-store release or an OS provider.
Basic ES256 registration/assertion and registration `credProps` are supported.
Browser adapter 0.5.1 with both frontend and active same-origin `api.passwords`
1.9.1 additionally supports assertion `appid` for an empty/default AppID or a
credential-free HTTPS URL at the same requesting site (registrable domain, including private public suffixes). This implements the
same-host/empty no-network [FIDO facet authorization](https://fidoalliance.org/specs/fido-v2.0-id-20180227/fido-appid-and-facets-v2.0-id-20180227.html#determining-if-a-callers-facetid-is-authorized-for-an-appid).
The WebAuthn specification documents the browser same-site relaxation of FIDO
step 3; parent and sibling hosts with the same registrable domain are accepted
without fetching. Same-host ports are insignificant to FIDO authorization.
The shared PSL-aware validator is bundled lexically into the MAIN-world hook;
invalid and outside-site AppIDs have fixed diagnostics with no request values.
It signs only the existing RP-bound WebAuthn credential: RP-ID hashing, allowlist,
verification and request/session binding remain unchanged, and the result reports
`appid: false` per [WebAuthn 10.1.1](https://www.w3.org/TR/webauthn-3/#sctn-appid-extension).
No legacy U2F credential is retargeted or claimed. Cross-site AppIDs, malformed
values, unknown extensions and registration AppID requests remain native or
unsupported; the adapter never fetches AppID URLs or trusted-facet lists.
The [public AWS sign-in constructor](https://signin.aws.amazon.com/v2/assets/_next/static/chunks/4399.a1d04a6db629497a.js) conditionally requests AppID, but its dynamic value and
account-specific RP/allowlist are not established by public source inspection.
A successful synthetic fixture does not establish AWS sign-in acceptance.

Conditional mediation and other unsupported options use the
browser's native path. Returned credentials are compatible objects, so sites
requiring native `PublicKeyCredential` internal slots may not interoperate.
Firefox, Safari and mobile extension interoperability are unverified. A supported
web vault does not by itself establish arbitrary-site passkey-provider support.
Native Apple provider installation, signing and device acceptance remain separate.

Forks build the distributable with `npm --prefix remix run build:password-extension`;
it writes `remix/public/downloads/thingtime-passwords-extension.zip`. Extract it and
load the resulting directory through Chromium's **Load unpacked**, choose the
fork's trusted HTTPS origin (explicit localhost/127.0.0.1 for isolated development),
enable it, and reload relying-party tabs. No extension secret or provider developer
account is required. Use a separate browser profile, account and replica database
for testing; never import personal browser sessions or production credentials.

## Native Password AutoFill

`apple/Passwords` contains the shared Swift library. `apple/PasswordProvider`
contains the AuthenticationServices extension used by iOS and the macOS
Thingtime Passwords companion embedded in Electron; the desktop bridge negotiates
the installed provider. The containing app needs
Apple's AutoFill entitlement and the same Keychain group as its extension.
Only the selected first-party HttpOnly session cookie is stored in the device's
unlocked-only, non-synchronizing data-protection Keychain. Every session operation
requires the configured shared access group; the macOS legacy Keychain is never
used. No vault passwords or signing keys are persistently cached on the device.
Logout/account or endpoint changes clear
the link; expired/revoked sessions fail at the server.

Open Passwords in the native app, choose **Connect Password AutoFill**, then
enable **Thingtime** in OS Settings → General → AutoFill & Passwords. System
configuration and biometric/device passcode prompts require the user. Password
and passkey providers require iOS 17/macOS 14; native OTP AutoFill requires
iOS 18/macOS 15. The provider uses exact HTTPS host matches for passwords/TOTP
and the OS-supplied relying party and allowed credential IDs for passkeys.
ES256 passkeys use random credential IDs, none attestation, a zero signature
counter for synchronized credentials and user verification. Encrypted storage
is acknowledged and read back before a new registration completes.

The provider handles a website-initiated WebAuthn registration, checks the relying
party and supported algorithm, creates an ES256 key, saves it through the encrypted
vault, verifies readback and completes the operating-system request. Registration starts at the destination website rather than in a standalone
password-entry editor. With this native provider, choose Thingtime in the
operating-system passkey flow.
After Thingtime is selected in the operating-system picker, registration begins
once the provider view is visible and starts device verification automatically;
there is no second Create button. Repeated view presentation cannot start a
second registration. Required device authentication and user presence remain
part of that flow; cancellation and explicit recovery retry remain available.

The inline Passkeys guide explains setup, preserves an unfinished entry, and offers
the existing native connection action only when that bridge is available. It does
not alter native signing, provisioning or OS AutoFill settings. A signed provider,
OS enablement and a real registration followed by sign-in are separate acceptance
requirements; build or package verification alone does not prove them. Thingtime's
own account-login passkeys are a separate feature from this credential provider.

### Connection and suggestion-index status

The native connection result distinguishes `index-synchronized`,
`linked-index-pending`, `disconnected` and unknown legacy status. A linked account
remains linked when OS indexing is unavailable (including disabled AutoFill),
but the UI says suggestions are not synchronized and offers the existing Connect
retry. It never substitutes generic “Connected” for an unverified index result.
The existing `passwordsVersion` 1.0.0 remains unchanged because deployed legacy
web clients require that exact value. New clients accept major-1 bridges but
require coherent explicit status fields before reporting synchronized; missing
fields remain unknown. No HTTP API operation or capability version changes.

New Electron opts into `--connection-status-v1`; the macOS helper then uses
fixed exit codes 20/21/22 for the three explicit states. Without that flag the
new helper preserves legacy exit 0 for older consumers. An older helper ignores
the flag; its exit 0 on connect/sync is unknown to new Electron, not synchronized. No usernames, catalog
entries, raw system errors or session values are returned. Both native platforms
serialize replacement and stale-index cleanup, rechecking current session (and
iOS document/generation) before and after the OS callback. Failed/stale replace
attempts clear suggestions best-effort before a newer queued replacement; a
failed clear never becomes a successful synchronization claim. The provider
still reauthorizes the selected record against the current owner before fill.
The Electron bridge rejects a changed account session after helper completion
and clears old native authority before a later queued connection.

Actual disabled/enabled OS indexing and account switching still require signed
installed acceptance; source/mocked statuses are not proof that Chrome requests
or fills a matching Google credential.

## Validation and setup

When a native passkey request has no eligible result, **Request details** shows
the actual requested site and selection counts: catalog total, exact site matches,
valid credential IDs for that site, supplied allowlist size and eligible passkeys.
A zero allowlist size means any credential is permitted. These ephemeral details
contain no account/session data, credential values or identifiers and are never
logged or persisted. They distinguish a catalog mismatch from the request's RP
or allowlist without revealing a passkey. Successful signing still needs its own
live verification.

See the [README setup](../README.md#password-manager-setup) and
[manual QA checklist](../TESTING.md#password-manager-and-native-autofill).
`npm --prefix remix run test:passwords` covers crypto envelopes, session races,
formats, TOTP and HTTP boundaries. `node remix/scripts/verify-password-manager.mjs
http://localhost:<web-port>` exercises a disposable replica through HTTP only.
`swift test --package-path apple/Passwords` verifies real passkey signatures,
TOTP test vectors and session/domain validation. Builds alone do not establish
that signed OS registration or a third-party login ceremony works. iOS provider
ceremonies require a physical device; the simulator is a compile/UI check.
Record actual OS/device results separately in the delivery PR.

QR uploads have no application-imposed byte or pixel limit. The decoder scans
progressively larger overlapping image sections using a bounded working canvas,
so small codes remain readable in large screenshots. Browser image-decoding and
device resources still determine which files can be opened. Closing the editor
aborts scanning and releases its bitmap.

Screen-capture QA can use a synthetic canvas video stream in a disposable test page to exercise the real decoder and cleanup paths without sharing a desktop. This verifies video processing, cancellation, and stopped tracks, but does not substitute for OS picker/permission validation. Sharing stops as soon as one immutable frame is captured, before decoding. Closing the editor aborts its pending scan; a stream or bitmap returned by a late browser operation is immediately released.

For file lifecycle QA, register three disposable accounts through `/api/v1/register`
For file lifecycle QA, register three disposable accounts through `/api/v1/auth/register`
in an isolated localhost deployment, then configure the first username in
`ADMIN_USERNAMES` and restart that deployment. Supply a local JSON array of their
`{ "username": "qa-user", "password": "synthetic-only" }` credentials to
`pnpm --dir remix exec tsx scripts/verify-password-files.mts <localhost-origin> <fixture-path>`.
It uses real session/admin/password/upload endpoints and creates a synthetic
`/tmp/thingtime-password-import-qa/all-data.1pux` for browser round-trip checks.
Never point this test at production or supply personal credentials.

The installed desktop bridge checks the selected HTTPS server's capability manifest before forwarding private password requests. Full-vault title search requires `api.passwords` 1.2.0 or a compatible update there, even when the bundled UI is newer. Missing, wrong-origin, or breaking manifests produce an explicit compatibility error instead of silently using an older listing contract.

The synthetic UI fixture at `scripts/password-tools.browser.html` mounts the real
password components with a fail-closed synthetic transport. Its Run regression
control exercises generator presets, target selection, masked values, save/reload,
icons and draft preservation. Use a task-owned isolated browser/profile with normal networking, inspect desktop and 390px layouts, and edit/save representative nested
Builder blocks. This fixture is UI regression evidence, not live vault or native
passkey acceptance. Run the real HTTP verifier separately.

### Registration refusals and existing passkeys

A site's `excludeCredentials` list is authoritative: an exact credential ID for
the same relying party already in Thingtime refuses that registration before a
new key or save. Thingtime keeps the working key. The native provider explains
that this request cannot add another from the provider, shows **Return to website**
instead of Retry, and returns Apple's `matchedExcludedCredential` error. Its
optional **Registration request details** contains only the requested RP, byte
lengths, ES256 support and catalog/exclusion counts; values are transient and
cleared on a new request/cancel, never keys, handles or credential IDs.

The browser adapter likewise treats only its own typed exclusion error as a
terminal approval state: password/approval/refresh and other-provider actions
cannot retry that request; **Return to website** returns `InvalidStateError` to
the original bound requester. Network failures remain retryable and stale
failures cannot terminate a replacement request. Retained-key retries recheck
exclusions before writing, preserving the original key and write identity.

The vault can retain independent record UUIDs with the same RP/user handle,
including imported records, without overwriting another record. This is storage
behavior, not a promise of multiple simultaneous discoverable mappings in one
logical authenticator: WebAuthn defines that mapping by RP and user handle, and
the site controls which registrations it accepts. Do not delete a working key,
change a user handle, or ignore exclusions to create another. See
[WebAuthn authenticator operations](https://www.w3.org/TR/webauthn-3/#sctn-authenticator-operations).

`pnpm --dir remix run test:passwords:record-storage` uses the existing disposable
replica runner and real registration/password route handlers. It proves two
independent encrypted records, exact readback, preservation of the first record,
idempotent retry and cross-account refusal. It does not test a real site's
registration, OS discovery or browser transport. Native policy/material tests and
an independent WebAuthn verifier cover refusal boundaries and signatures.

### Official tree branding

Password surfaces share the existing official pixel tree under
`public/branding/generated/icon/`. Editable documents use
`passwordBrandingBlocks.ts`; migrations preserve authored headings, styles and
IDs, respect missing custom headings and do not recreate a deleted migrated mark.
The tree is decorative beside visible accessible text; entry/site icons retain
their meaning. Extension 0.2.1 packages valid 16/32/48/128px icons. Native
1.0.7/build 8 packages the same tree and ICNS in both host and provider extension.
System bundle icons are separate from website-controlled passkey/account artwork.
The iOS project's `ThingtimePasswordProvider` target shares the
`apple/PasswordProvider` source but does not package these branding resources;
only the macOS host and provider extension consume them.

Password confirmation timing, durable account/origin/device Never trust,
per-entry overrides, explicit forgetting, native reuse boundaries and the 1.5 API
are documented in [Password confirmation preferences](password-verification-preferences.md).
Existing entry reads retain their authenticated-session behavior. Private preview
cards now expose only safe canonical username/email text, including old records,
with individually editable title/subtitle/type/icon blocks. For native branding,
verify the rendered signed OS picker: compiled icon resources are packaging
checks, not evidence of the picker label/icon. The physical host filename and
localized Thingtime display name remain stable.


### Automatic Website preview icons

Saved cards keep a manually selected/uploaded icon as the override. Without an
explicit icon, the preview tries unconcealed HTTPS URL fields in saved order and
uses the first usable site icon. An unavailable/broken first site does not block
later Website fields. Existing records work without editing or resaving. Removing
an override returns to automatic Website icons; when no usable image is found,
the official Thingtime tree stays visible. The icon remains its own editable
Builder block; deleting the preview icon block stops automatic lookups for that
card layout. Custom icon help text and layouts survive the default-copy migration.
The default editable image has a small white backplate inside its 32px footprint,
so transparent dark marks remain visible in dark themes. Only the exact prior
default icon style upgrades; authored backgrounds, styling and deletions survive.

`api.passwords` 1.6 adds an optional `websiteIcon` boolean to preview metadata and
`POST {operation:"website-icon",expectedOwnerId,id,revision}`. The response is a
private/no-store sanitized PNG or 204; saved Website values never enter normal
metadata, browser request URLs or logs. This operation rechecks the exact owner,
live session and revision; it cannot reveal entry fields. Older password clients
and ordinary 1.5 flows keep working; only automatic icon requests negotiate 1.6.

Only public HTTPS origins participate: credentials, paths, queries and fragments
are discarded (credential-bearing URLs are skipped). The server requests public
site roots anonymously, follows only separately validated HTTPS redirects, and
may use the public site's declared CDN icon or its `/favicon.ico`; it never sends
vault domains to an unrelated favicon lookup service. DNS is resolved once,
mixed/private/reserved answers fail closed, and each HTTPS socket pins that
validated IP with normal hostname/TLS validation. Session checks fence every new
lookup/dispatch and final response. A request already dispatched cannot be
recalled after logout. Public sites can observe an anonymous server icon request.

Raster signatures/decoders validate PNG/JPEG/GIF/WebP/ICO bytes. Self-contained
SVG vector primitives are sanitized and rasterized without external images,
fonts, scripts or file/network resource resolution; unrecognized/broken images
fall back safely. Automatic probes use deadlines, bounded response/decode working
sets and small thumbnails; these do not limit saved field lengths, entry counts
or manually uploaded files. Visible-card requests share four worker slots and a
short in-memory owner/API-origin/entry-revision cache, cleared when that account
surface closes. No Website URL or image bytes are written into saved card layouts.
