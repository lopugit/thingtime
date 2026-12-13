# PR 1642: Quiet surfaces, applied across the web app

Branch `codex/quiet-surfaces-rollout`, base `main`. Follows PR 1638, which
added the recipes, the four design-system entries, the rule sheet
(`docs/design/QUIET_SURFACES.md`) and the "Quiet surfaces" section of
`AI_ALL.md`.

## Request

The owner approved the Quiet surfaces examples on 13 December 2026 and asked
for the same rules on every part of Thingtime, as one design system, with a
slightly smaller control radius, and allowed duplicate components and UI to be
consolidated as long as all functionality stayed.

## Approach

1. Change the shared layer first, so most screens change without an edit:
   Chakra theme variants, `Settings/SettingsSection`, and document-level
   `<details>` rules. `variant="outline"` was redefined as the quiet wash
   button instead of editing about 370 call sites.
2. Add `~/components/Quiet` so React code and the design-system stories share
   the same components.
3. Sweep each product area for local overrides, one bounded agent per area
   with a shared brief, each limited to its own file list.
4. Verify types, lint and unit tests once at the end, then view real pages.

## What went wrong and how it was fixed

- **The first sweep was interrupted** by a usage limit with ten agents
  mid-edit. Their partial edits were committed separately as unverified work
  and each area was resumed from the file state with a review-then-finish
  brief.
- **Two block files lost their `css:` key** in the interrupted run
  (`SyncUploadPriorities.tsx`, `syncResourceControlsBlocks.ts`). Only
  `typecheck` reported it. `TESTING.md` now has a line for this.
- **A chevron bound to data nobody supplied.** The folder-card expand control
  had been changed to read `folder.chevronTransform`, which no host set. It
  now renders one of two chevron blocks from `folder.collapsed` /
  `folder.expanded`, and the hosts supply `collapsed`.
- **A duplicate `bg` key** in `LopuAccountsAdmin.tsx` (TS1117), caught by
  `typecheck`.
- **Frames vanished on dark themes.** With borders removed, menus, popovers
  and floating windows relied on a soft shadow that cannot be seen on
  Midnight. Fixed at the token level: each `--tt-shadow-*` frame token now
  carries a 1px edge, with a test over every built-in theme.
- **Files the area lists missed.** `PasswordVerificationSettings.tsx` (the
  bordered card on the password manager page), the Appearance studio
  (`ThemeStudio.tsx`, `controls.tsx`) and the Connections provider buttons
  were found in the browser pass and fixed by hand.

## Decisions

- Chips stay pills; buttons and fields use `--tt-radius-sm` (9px); the row
  hover wash uses `--tt-radius-xs` (7px).
- Content cards in a grid or feed (`CARD_STYLES`) remain the one frame.
- Marketing and landing pages keep the selectable `MK` trend themes.
- `ServiceWorkspace` (own `--sw-*` palette) and rendered user content were
  left alone.
- The "Search passwords" and "Sort passwords" captions are visually hidden;
  the controls keep their `aria-label` and the search field its placeholder.
- No new shared recipe was added for segmented controls or selected-pill
  toggles; they use tokens inline for now.

## Verification

See the PR description for commands and results. Browser coverage was a local
signed-in run against a disposable database at desktop and 375px, in the
default theme and Midnight. Admin pages, the device drawer, the Builder
editor, Messenger conversations, the OAuth consent page and the embed widget
were not viewed in a browser.
