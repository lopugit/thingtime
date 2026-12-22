# PR #1679 — Sync the interface style across devices by default

Branch: `claude/interface-sync-default` → `main`.

## Why

The owner, through the project manager chat (18 December 2026): "Let's make
it on by default ❤️❤️❤️❤️❤️ I changed my thinking around device uniqueness
recently with the drawer ordering stuff". PR #1676 shipped "Same on all my
devices" (Settings → Appearance → Navigation style) off by default. This PR
turns it on by default, keeps the switch on each device as an opt-out, and
records the rule in `DECISIONS.md` ("User preferences"): per-user preferences
sync across devices by default, as drawer layouts do (PR #1583).

## What changed

- `Nav/interfaceSync.ts`: every saved interface style carries the
  `chosenAt` stamp of the pick it holds. `newerChoice` ranks a stamped choice
  above a picked style with no stamp (chosen before stamps existed), and that
  above the built-in default; a tie keeps the saved one. `interfaceLoadStep`
  returns `save` (nothing saved, or this device's choice is newer), `take`
  (the saved one is newer or different) or `keep`.
- `Nav/useNavVariant.tsx`: a pick stamps `settings.interface.chosenAt` and
  writes the stamped choice.
- `Nav/InterfaceSyncHost.tsx`: following is the default (`settings.interface.sync`
  unset counts as on). The first load of an account with no saved style saves
  this device's choice. Turning the switch on again stamps this device's style
  as a new choice, so it becomes the account's.
- `Settings/NavStyleSettings.tsx`: the switch's tooltip explains the default.

No API change: the same `api.things` 1.70.0 requirement and one optional
`chosenAt` field inside the private `settings-config` Thing.

## Decisions and assumptions

- Existing accounts with no saved style: the device that loads first seeds it,
  except that a device which never picked a style (the built-in default) never
  overwrites a picked one. Between two picks made before stamps existed, which
  is newer cannot be known, so the first device to load wins.
- Stamps come from each device's clock; a device with a clock far ahead could
  win a later race.

## Checks

- `interfaceSync.test.ts` 5/5, `test:nav` 134/134, typecheck 0 errors, lint clean.
- Two devices through the real API on a local isolated stack (separate browser
  contexts, one registered test identity): 15/15 checks, covering the default,
  a device turning sync off and keeping its style, turning it on again, and
  seeding an account with no saved style. See `TESTING.md` (18 December 2026).

Not checked: the desktop app (it neither follows nor writes, unchanged) and
production.
