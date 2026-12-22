# PR #1710 — Settings: mixed sections as editable Builder rows

Branch `claude/builder-settings-mixed`, stacked on #1709 (and #1708). The
second half of the settings section rows: the sections that mixed simple rows
with richer content.

## What changed

- `Settings/settingsPageItems.ts`:
  - `rows` is now a layout. `true` keeps the section's gap. `'packed'` stacks
    rows with no gap (Privacy, Appearance, Drawer, Security). `'dense'` draws
    a heading row, then small switches, a `level: 1` row indented under the
    one before (Close menu after click).
  - `title: true` marks a title that changes with the device (This Mac /
    This device).
  - `bodySlot` marks the five that were sections, not parts.
  - The old `things` part became Builder and This Mac, and
    `SETTINGS_SPLIT_PARTS` keeps its `settings-things` slot.
- `Settings/settingsRows.ts`: a row can carry `anchor` (its deep-link id) and
  `level`.
- `Settings/SettingsSection.tsx`:
  - `SettingRows` takes the layout; `DenseRows` copies the old
    `DrawerItemSettings` list.
  - `SettingRowsSection` reads the title from the section data.
  - `SectionOpen` gives a native part its section's open state in both
    layouts (Drawer layouts, desktop folder access).
- Row hooks replace components: `useNavStyleRow`, `useDrawerCloseRows`,
  `useBuilderModeRows` and `useThisDeviceRows(active)`. Privacy, Appearance,
  Drawer and Security rows are built in `SettingsContent.tsx`.
- Lopu (added after the PM's reply): `useLopuSettingRows` replaces
  `LopuSettingsRows`, and `useLopuDictationRows` backs `LopuDictationSettings`,
  which keeps its render prop for the voice controls. The Voice transcription
  heading and the AI defaults editor are native rows.
- `NOTES/community-direct-messages-gap-2026-12-19.md`: the community DMs gap
  found in #1706 (messenger work, not built here).
- `Devices/useLocalThingtimeNode.ts`: an `enabled` argument (default on).
  Settings hooks run for every tab, so the desktop node status and the device
  list load only while the Things tab shows, as before.
- `Shell/shellScope.ts`: `ShellSettingsScope.title`. The example data gives a
  dense section a heading, a row and a row under it.
- `schemas/thingtimeApp/settingsPageComponents.ts`:
  - the packed wrapper and the dense row template (`.ttsp-dense*`, Chakra's
    sm switch);
  - the row anchor as its id;
  - the title binding (`shell.settings.title.<item>`);
  - no description span when a section has none.

## Decisions

- Everything richer than a label, hint and switch stays native in a keyed
  slot in its place: the theme picker, selects, Reset, the passkeys list and
  the desktop node cards. The section order is the same in both layouts.
- Drawer was not on the request but has the same mix, so it moved with
  Appearance.
- Lopu is converted too. The reason first given for keeping it native (a body
  shared with the user settings modal) was stale: the modal draws the same
  `SettingsContent`.
- Pages saved before:
  - A section that was a part draws the whole native section in its old slot.
  - One that was a section draws only its rows there, because the saved page
    already draws its title around the slot. The first try drew the whole
    section there; the owner check showed a section inside a section, so
    `bodySlot` fixes it.
- This Mac has no summary line, as before. A first draft added one; it was
  removed to keep parity.

## Checks

See the TESTING.md row dated 2026-12-19 ("Builder settings rows for the
mixed sections"):

- Native vs Builder element captures are identical at 1280 and 360 px, and in
  Midnight at 1280. The only differences are the hairline's 1 px offset,
  switch-edge anti-aliasing, and the nav style's Builder-only Customise
  buttons.
- Switches, keyed controls, anchors and the disabled 2FA switch work.
- Pages saved before draw at native height and pixels.
- An editor edit to the dense heading saves, survives a reload and touches
  only its section.

- The drawer's settings popup (`?settings=<tab>`), every tab in both layouts
  at 1280 and 360 px: pixel-identical apart from the hairline and
  Appearance's Builder-only buttons; tabs, switches and Open links work.
- `/settings/lopu` only looks busy: the request that never finishes in
  Playwright is the `aiTasks.worker.ts` SharedWorker script, which loads at
  once; the worker fetches only when a task is posted. Not a long-poll.

Suites: typecheck 0, lint clean; test:settings 73, test:nav 147, test:schemas
437, test:webpages 285, test:components 89, test:lopu 200 + 183 and
test:lopu-ui 279 all pass.

## Not checked

- The desktop app: This Mac's node cards, folder access and connection panel
  switch, and the tab-gated polling, only run there.
