# PR #1703 — Editable row templates: notification rows

Branch `claude/builder-row-templates`, stacked on #1702. Step 3 of the Builder
app plan, part 1 (Messages rows and settings rows follow on the same
machinery).

## What changed

- `Notifications/notificationRowFields.ts`: one notification as plain fields
  (`ShellNotificationRow` in `Shell/shellScope.ts`): label, state (unread,
  read, quiet), avatar (system, photo, initial), emoji, actor and text,
  rich, detail, error, image, time, timeTitle, createdAt and category. The
  native `NotificationRow` reads it too.
- `schemas/thingtimeApp/notificationsPageComponent.ts`: the keyed `ttEach`
  over `shell.notificationsPage.rows` draws a row template, one button
  (`notifications.open {id}`) with each field as its own block. A rich-text
  body is a keyed `notifications-row-body` slot.
- `Notifications/NotificationsPage.tsx`: fills the rows from the fields, adds
  the body part and the `notifications.open` handler, and keeps the
  whole-row `notifications-row` part for pages saved before the template.
- `Shell/shellContext.tsx`: `LEGACY_ROW_SLOT_NAMES`. `ShellPageHost` fills
  them for the notifications page.
- `Shell/shellPartClicks.ts` and `ShellPageHost`: native parts are portals,
  so React bubbled their clicks through the host only. A plain click inside
  a part now reaches the Builder control the slot sits in; links and
  controls inside the part keep their own clicks.

## Decisions

- Rich-text bodies stay native: Markdown rendering has no Builder block. The
  rest of the row is blocks.
- Saved pages keep working through their legacy whole-row slot instead of
  being migrated; the editor already offers "Use the new version".
- The emoji badge overlaps the avatar through one grid cell and negative
  margins, because authored CSS drops `position: absolute`. A `transform`
  worked too but rasterised the avatar differently from native.

## Checks

See the TESTING.md row dated 2026-12-18 ("Builder notification rows are row
templates"). Summary:

- 60 row elements per theme, native against Builder: 52 of 60 identical in
  Thingtime and 50 of 60 in Midnight; the rest differ by at most 0.073%, on
  the avatar's anti-aliased edge. Row heights match.
- Hover, the unread tint, marking read, opening a post, opening from the
  rich body, a legacy saved page, and editing a field inside the row.
- `test:nav` 140, `test:schemas` 432, `test:notifications` 74,
  `test:webpages` 285, `test:components` 89, lint clean, typecheck 0 errors.

## Not checked

- A photo avatar (no local actor has one) and the desktop app.
