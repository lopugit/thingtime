# Saving device Things to the account (20 December 2026)

Status: design note. Nothing here is built yet.

## Where this comes from

- #1735 made Commander's file history real Timeline events about
  device-stored Things (`store: "device:<deviceId>"`). They never leave the Mac:
  the Timeline server refuses any event that carries `store`.
- #1736 added compare for two versions of one device Thing.
- The project manager chat set the next step (20 December 2026): "Save to
  account" for each file and "sync this folder" for each folder. Both are off
  by default and both can be undone; un-sync goes back to device-only and stops
  uploads. The same Thing id moves from `device:<id>` to the account. Its notes
  and names go with it, and `api.timeline` is bumped because the server now
  accepts those Things.
- The owner's rules: nothing uploads by default, history is never deleted, and
  every option is a user switch.

## What already exists

Thingtime already has per-Thing storage choices
([`docs/thing-storage.md`](../docs/thing-storage.md),
`api.things-storage-policy` 1.0.0, `remix/app/components/Things/thingStorageClient.ts`):

| Choice | Meaning today (account Things) |
| --- | --- |
| Sync with cloud | Automatic cloud sync and the normal local copy. |
| Keep on this device | Keep a copy here and pause cloud sync. An existing cloud copy stays. |
| Cloud only | Verify the cloud copy, then release this device's copy. |
| Cloud and this device | Keep both. |

It also has automatic rules per device (`AutomaticThingStorageRule`,
`remix/app/fileSync/automaticStoragePlacement.ts`).

A device Thing is the **Keep on this device** state for a Thing that has never
had a cloud copy. So "Save to account" should not become a second switch. It
is the same choice list, shown on device Things, with one new step the first
time: create the account copy.

## Proposed design

1. **Same choices, same words.** The device Thing detail panel shows the
   storage choices from `storagePlacements`. The default for a device Thing is
   Keep on this device. Picking Sync with cloud (or Cloud and this device) is
   "Save to account".
2. **First save creates the account Thing with the same id.** The Mac app
   sends the Thing (`id`, `type`, `parentId`, `path`, `size`, `modifiedAt`,
   `indexedAt`; no file contents) through the Things API with its existing
   `shareId` field set to the device Thing id. The server accepts a
   `device:<deviceId>:…` id only from a verified paired device of that owner,
   which is the same check `thingStoragePolicy.authorizedDevice` makes. The
   path, size and times stay read-only in the account: only the device that
   owns the Thing can change them.
3. **History goes with it.** The Mac app uploads that Thing's recorded events
   without `store`. A new validated class in `validateClientTimelineEvent`
   accepts `revision` events about a device Thing, from its own paired device.
   `api.timeline` gets a minor bump. Event ids stay the same, so a retry is
   idempotent and nothing is duplicated.
4. **Notes and names go with it.** They are uploaded through the existing note
   and version-name commands, then marked as moved in `device-things.json`.
   They are not deleted there until the account readback matches.
5. **Folders.** Sync this folder is the same choice on a folder device Thing.
   The Mac app stores it as an automatic rule for that folder, so new and
   changed records under it upload as Commander sees them. Ignore rules still
   apply.
6. **Undo.** Keep on this device pauses uploads for that Thing or folder. The
   account copy and its history stay, as with every other Thing ("history is
   never deleted"). Removing the account copy is a separate, explicit delete.
7. **Visibility.** Until a Thing is saved, it stays device-only, as in #1735.
   After saving, it follows normal account ACLs (private to the owner by
   default).

## Decisions (project manager, 20 December 2026)

- **No new kind.** Where a Thing is stored is a property, not its type
  (FUNDAMENTALS §0).
  - Folders use the existing `folder` kind, so a saved Commander folder appears
    in /things like any folder, nested by `parentId`.
  - Files use the existing `file` kind if it can hold a record without contents,
    clearly marked "contents on <device>". Uploading contents can later be one
    more choice on the same Thing. If `file` truly needs contents, use the
    general Thing with `crystal.type` set to `file` or `app`, and record here
    why `file` did not fit.
  - Either way, the Thing can be taken back up to a plain Thing without losing
    data.
- **Undo keeps the account copy** and its history.
- **Moved notes on the Mac** stay in `device-things.json`, marked moved.

## Findings after review (20 December 2026)

- **`file` needs contents.** `parseCloudFile` (`remix/app/fileSync/cloudFile.ts`)
  requires `content.attachmentId`, `content.version` and `content.fingerprint`,
  and file sync entries, receipts and the storage policy all rely on them.
  Making contents optional would change every File consumer. Files and apps
  therefore use the general Thing (`thingtime: ['data']`, as /things creates)
  with `crystal.type` set to `file` or `app` and `crystal.contents` set to
  `on-device`. Folders use `['folder']`. Nesting uses `folderId`, as for
  every other Thing.
- **Client ids already work.** `POST /api/v1/things` accepts a client
  `shareId` (Share save and Add content use it), so the account Thing keeps the
  device Thing's id.
- **Two device ids.** A device Thing's store is
  `device:<sha256(hardware id)[:24]>`, made on the Mac without pairing. Account
  uploads come from the Mac app's paired device, whose id the server issues.
  The paired device therefore registers its store id once, over its own live
  device session. The server then accepts a `device:<store>:` id only from the
  paired device that registered that store, for the same owner.

## Requirements for the build

1. Uploaded records and events go through the canonical storage accounting and
   quota.
2. If device uploads need a new token scope or capability, add a row in
   `remix/app/api/utils/auth/permissions.ts` and a guarded route. No ad-hoc
   check.
3. Bump `api.timeline` (minor), and `api.things-storage-policy` if its
   contract changes. Tests cover:
   - a wrong device;
   - an unpaired device;
   - another owner;
   - an idempotent retry;
   - un-sync stopping uploads.
4. Paths are private: never in logs or error messages.

## Built (21 December 2026)

Built in [#1737](https://github.com/lopugit/thingtime/pull/1737) as designed,
with one addition found in live testing: the account used to add its own
"Created Thing"/"Edited Thing" revision next to each uploaded Mac event, so
History showed each change twice or three times. Device saves now write with
`recordsOwnHistory`, and History shows one card per change. What is left is
acceptance on the installed apps after merge (the development Mac app has no
Thingtime Node) and the notarised Commander build with folder history.

## Next (as planned on 20 December)

- A `PLAN/` entry with milestones:
  1. Server: accept device Things and their events, version bumps, manifest.
  2. Mac app: save, upload queue, folder rule, undo.
  3. History: storage choices on device Things.
  4. Acceptance: on the installed apps.
- Then the matching `TODO/claude-todo/` item.
