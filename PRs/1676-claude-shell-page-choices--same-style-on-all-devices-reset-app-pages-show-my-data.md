# PR 1676: Builder Thingtime: same style on all devices, reset app pages, show my data

Branch `claude/shell-page-choices` → `main`.
https://github.com/lopugit/thingtime/pull/1676

## Why

The project manager answered three open questions on 18 December 2026. Each answer follows FUNDAMENTALS §0, "choice over replacement": keep the current default, add the other option as a user switch, and always give a way back.

1. The interface switch should be one saved per-user preference that syncs across devices, with a "this device only" option.
2. Saved copies of app pages stay as the user saved them. Add "Reset to default", and a passive notice when a newer built-in version exists. Never upgrade a copy automatically.
3. The editor canvas keeps example data by default. A "Show my data" toggle shows only data the viewer may already read, and saves nothing.

## What changed

- **Interface style sync** (`Nav/interfaceSync.ts`, `Nav/InterfaceSyncHost.tsx`, mounted in `root.tsx`; switch in `Settings/NavStyleSettings.tsx`).
  - One private `settings-config` Thing with `surface: 'interface'` and `settings: { mode, builderVariant }`, using the same generic Things API as the synced drawer layouts (PR 1583).
  - The local `settings.interface.sync` is `account` (follow) or `device`. Unset means not following.
  - `useNavVariant.setVariant` writes to the config while this device follows it.
  - On load, a following device reads the config and applies its style through `setThingtime`, so that write is not pushed back.
  - Writes are serialised. A 409 conflict re-reads the config and retries once.
  - Turning the switch on reuses an existing config. When devices race to create one, every device picks the oldest.
- **Reset and newer-version notice** (`schemas/suitePageRevision.ts`, `api/utils/webpages/suites.ts`, the install route, `Builder/installSuite.ts`, `Builder/SuitePageControls.tsx` in `BuilderDrawer.tsx`).
  - `api.webpages-suites-install` 1.8.0 adds `pages`. Those pages and the Components they reference are rewritten with the built-in crystal, and every other part is kept as with `onlyMissing`.
  - Each install records, for every page whose crystal and Components now match the built-in, `metadata.builtinRevisions[pageKey]` on the app folder.
  - The revision is the length plus FNV-1a of the page and referenced Component crystals.
  - The baseline lives on the folder because the Builder's save rebuilds a page crystal from known fields only, so an extra field on the page would be lost.
- **Show my data** (`Shell/shellPageMemory.ts`).
  - `ShellPageHost` remembers each loaded Thing and profile scope in memory, per viewer.
  - `useCanvasShellScope` swaps the default Thing and profile scopes for the example, or, with the toggle on, for the remembered ones. It is used by `liveComponent.tsx` and, while editing, by `WebpageBlocksRenderer.tsx` for expanded page blocks. Those blocks previously showed raw `{shell.*}` bindings.

## Decisions to revisit

- **Sync is off by default.** The PM assumed the interface choice already synced. It did not: it was saved per device. Turning sync on by default would change what existing users see on their other devices, so it is opt-in, which follows §0. A one-line default change turns it on for everyone if wanted.
- **Sync happens on load only.** There is no polling or live push. Another device's change applies on the next load.
- **Older copies.** Copies made or edited before this PR have no recorded baseline, so they show Reset only, with no notice. A reset records a baseline.
- **"Use the new version" is the same reset**, with the same confirm. It replaces the copy, and the user's changes to that page are lost.
- **Show my data scope.** It uses the last Thing page and profile opened in Builder mode in this tab, and nothing from another tab or a reload.

## Checks

- Unit tests: `interfaceSync.test.ts` and `suitePageRevision.test.ts`.
- `test:nav` 131/131, `test:schemas` 378/378, `test:webpages` 280 passed with 0 failures (6 opt-in tests skipped), capability tests 178/178.
- The opt-in `suites.integration.test.ts` passes 2/2 against a disposable local replica set.
- Typecheck: 0 errors. Lint on the changed files: 0 errors.
- The live local checks are listed in `TESTING.md` (three rows dated 2026-12-18), at 1280 and 360 px.

## Not checked

- The desktop app (it keeps the native interface).
- Two physical devices. The second device was simulated with direct API writes.
