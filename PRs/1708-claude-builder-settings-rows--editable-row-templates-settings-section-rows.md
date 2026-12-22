# PR #1708 — Editable row templates: settings section rows

Branch `claude/builder-settings-rows`, stacked on #1706. Step 3 of the Builder
app plan, part 4: settings section cards' simple rows.

## What changed

- `Settings/settingsRows.ts`: the row model (`SettingRowModel`: label, hint,
  switch or control, or a whole native node), `settingRowFields` for the
  Builder scope, `toggleSettingRow` and `settingRowByKey`.
- Seven section files return their rows from a hook: `useMentionRows`,
  `useCommentRows`, `usePostWidthRows`, `useSubspacePreferenceRows`,
  `useMediaCacheRows` (its status and Clear stay one native row that polls
  only while shown), `useFilePreviewRows` and `useLinkPreviewRows`.
- `Settings/SettingsSection.tsx`: `SettingRows` (native rows) and
  `SettingRowsSection` (a rows section drawn whole, its title from the table).
- `Settings/settingsPageItems.ts`: those seven are sections with `rows: true`
  (titles moved here from their components); `SETTINGS_ROW_SLOT_NAMES` adds the
  keyed `settings-row` and `settings-row-control` slots.
- `schemas/thingtimeApp/settingsPageComponents.ts`: a rows section's body is a
  keyed `ttEach` over `shell.settings.rows.<section>`, drawing label, hint and
  a switch block (`settings.switch {section, id}`), or the keyed native slot.
- `Settings/SettingsContent.tsx`: calls the hooks, fills `rows` in the scope,
  the keyed row slots, `settings.switch`, and each section's old slot with the
  whole native section for pages saved before.

## Decisions

- Rows are data owned by the section's file, so native and Builder draw one
  definition. Selects and buttons stay native, in their place in the row.
- Only the sections whose bodies are all rows moved. Privacy (an anchored row
  with a gap-free wrapper), Appearance (custom colour/theme controls), Close
  menu after click, Security and Builder and this device follow later.
- The switch block reuses the Thing page's Chakra-matching switch rules, with
  disabled at opacity 0.4 like Chakra.

## Checks

See the TESTING.md row dated 2026-12-19 ("Builder settings rows"). Summary:
every row identical native vs Builder at 1280 and 360 px in default and
Midnight (two 360 px switches differ by anti-aliasing only, geometry equal);
behaviour equal in both layouts; older saved pages still draw the whole
native sections; an editor edit changes only its section and survives reload.
Suites and browser checks listed in the PR body.

## Not checked

- The drawer's settings popup, the desktop app, and the sections that keep
  native rows for now.
