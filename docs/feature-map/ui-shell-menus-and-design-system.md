# UI shell, menus and design system

## Shared top navigation

`Nav/Nav.tsx` renders the default native toolbar on web and app installs. Back and Forward
use router history, Refresh reloads the current document, and Search opens
Commander. The account, notifications and editor controls follow the same
signed-in and route rules on every platform. Compact widths adjust spacing and
account text. Electron's `GlobalStyles.tsx` titlebar styles reserve space for the
window controls and keep the shared toolbar clickable. On phones, the page menu
provides Home. The optional Halo, Command and Orbit Builder navs already expose
Refresh through the registered `page.reload` shell command.

## Contextual AI waterfall selection

`AI/AiWaterfallSelector.tsx` matches its opening configuration to the saved
library using `AI/savedWaterfallSelection.ts`. Compare ordered endpoint, model,
effort and speed fields; preserve explicit template selection and fence delayed
library reconciliation after user edits. The existing library save retains the
matched ID and revision. Run `test:ai-models` and
`node remix/scripts/ai-waterfall-selector-browser.mjs` (installed Playwright,
optionally selected by `TT_PLAYWRIGHT_MODULE`) for desktop/mobile synthetic
component coverage; follow TESTING.md for authenticated deployed acceptance.

`Admin/PlatformReportingSettings.tsx` uses individually editable settings blocks
for private scheduled-run reporting. Its selected-origin administrator transport
requires home storage, exact identity and `api.admin-platform-reporting` 1.0.0.
`PRConflictResolverModelWaterfallEditor.tsx` uses the published catalogue through
`api.settings-pr-conflict-auto-resolver-model-waterfall` 1.2.0 for editing and
persisting newly discovered effort choices. Run `test:platform-reporting` and
`scripts/test-platform-reporting-ui.mjs` for reporting isolation and UI checks.

## Publication visibility status

`Marketing/marketingPublicationsStore.tsx` preserves origin-local public
publication data during failed refreshes, clears session audit on identity
changes and fences old completions. `MarketingPublicationStatus.tsx` supplies
one inline refresh/degraded indicator with Retry in `Nav/Drawer/DrawerContent`
and `Admin/MarketingPublishingTab`; cached links and controls remain usable.
A committed publish with unavailable readback retains optimistic state while
reconciling. Run `test:marketing` and the desktop/mobile drawer/admin checklist
in [request cost controls](../../TESTING.md#request-cost-controls-13-november-2026).

## Shared persisted Thing actions

`schemas/thingActions.ts` and `thingEntityMenu.ts` define common Archive/Restore
verbs. The routed app entry supplies `PersistedThingMenuLoaderContext`; its lazy
headless `PersistedThingMenuController` leaves one menu renderer mounted while
permissions load. Local JSON/embed entries do not import the authenticated API
graph or infer remote subjects. Controller loading failure has explicit Retry;
same-identity focus/submenu state survives loading, while identity changes reset
presentation. `PersistedThingContextMenu` resolves exact-root availability on open,
negotiates `api.things-actions` 1.1.0, and fences reads/writes by owner, origin,
data plane, subject and menu visit. Refused subjects have no Archive or retry;
transient lookup failures offer Retry. Shared buttons and persisted/raw-tree
adapters carry explicit saved-root IDs. A nested field says **Archive containing
Thing**; an unsaved local value or remote inode cannot become a guessed target.
`THING_ARCHIVE_CHANGED` refreshes same-scope library consumers; archiving a post
keeps its published audience. See the Things library archive checklist and
`things-library-archive-acceptance.mjs` (real API, Builder app cards, posts,
messages, desktop/touch, stale-menu races and failure recovery).

## Editable LiDAR capture controls

The Things root shows an editable LiDAR scan section on iOS. Its
`SettingsDocumentHost` uses separate heading, description, start, retry, status,
and receipt-link blocks. `useTtActionClicks` also lets a saved Builder button
open the same scanner with the allowlisted `$ui` native capability `lidar.scan`.
Only direct activation of a regular button can request capture. The native
scanner requires a separate Start gesture before opening the camera.

`LidarScanProvider` checks the current Home account and compatible iOS
`lidarVersion`; native replies must match the exact request, owner and origin.
An iPhone or iPad browser can hand off its HTTPS origin to the app, where the
app independently checks the account. Local originals and upload retries stay
in native storage. Run `lidarScanBridge.test.ts` and
`remix/scripts/lidar-scan.browser.mjs`. See [native LiDAR scans](../native-lidar-scans.md)
for the bridge, archive and hardware acceptance.

## Native mobile background presence

`NativeSyncBootstrap` also owns device file-sync startup across ordinary app
pages. App entry, native bridge readiness and foreground return wake the shared
sync worker; visiting device files/sync observes the same startup state rather
than creating another scheduler. The editable status and canonical Lopu
notification follow scoped admission results. Effect replay and overlapping
lifecycle signals must not duplicate runs or notifications. Explicit Pause,
saved transfer conditions, server retry deadlines and identity changes remain
authoritative. See the app-entry checks under **iOS Photos launch and retry** in
`TESTING.md`.

`MobileDevicePresenceBootstrap` owns the Activity manager preference and identity
fence. `mobileDeviceBridge` negotiates iOS pairing bridge 1.1.0 before requesting
`presence(enabled:true)`; 1.0.0 hosts retain foreground `status`. Identity changes
and stopping the activity withdraw background approval even between requests;
ordinary page hiding only cancels the foreground request. Native
`MobileDeviceBackgroundPresence` registers Background App Refresh, keeps one
foreground-verified origin/owner binding and sends scoped device-bearer check-ins
without using web cookies. iOS controls timing. See `iOS/README.md` and the mobile
presence checklist in `TESTING.md`; run native lifecycle/pairing and web bridge/
presence tests together.

## Incoming sharing and contextual toolbar

`/share` uses the focused shell in `app/root.tsx`, with the existing Post,
Messenger and Things destination interfaces. `IncomingShare/ContextActionToolbar`
accepts registered action descriptors and the active context. Its persisted
`SettingsDocumentHost` document contains individually editable buttons, labels,
icons and accents; `TransientBlockHost` binds selection and permitted actions.
`ThingsPage.locationPicker` retains folder navigation and creation while keeping
**Save here** above the measured, full-width toolbar. See
[incoming sharing](../incoming-sharing.md) and the incoming-sharing checklist in
`TESTING.md`; `scripts/incoming-share-acceptance.mjs` exercises real disposable
API data and desktop/mobile rendering.

The native iOS `ThingtimeWebView` has a 44pt **Dismiss shared draft reminder**
control beside **Continue shared draft**. `ShareInbox.dismissComposerReminder`
writes a separate per-draft marker; `pendingComposers(includeDismissed: false)`
filters reminders while the default read retains every recoverable draft.
`DestinationPickerDrawer` → **Shared drafts** opens the origin-scoped recovery
list, including dismissed reminders, without deleting payloads or changing
composer ownership/submission metadata. Run `ThingtimeTests/ShareInboxTests`
and the opt-in `SharedDraftReminderUITests` on an isolated seeded simulator.

`ContextActionDock`, `useContextViewportDock` and `contextViewport` share keyboard
placement across the toolbar and existing destination controls. Keep CSS layout
coordinates distinct from client rectangles when WebKit pans its visual
viewport; count the pan once. Focus reveal uses measured control bounds and
bounded settling, while the Builder blocks remain individually editable.
`test:attachments` includes the IncomingShare viewport/bridge regressions.

## Builder React-parity primitives

Child templates (`ttTemplates`/`ttUse`/`ttSlot`) and expressions
(`ttExpr`/`ttLet`, `templateExpressions.ts`) resolve in
`ComponentsLibrary/componentTemplate.ts`; stored discovery is in the same file
(`visitStoredTemplateActions`, `iterateStoredTemplateNodes`), with media and
fork walkers in `api/utils/actions/compositionMediaCore.ts` and
`forkCompositionCore.ts`. `tt-effect` is `Builder/ComponentEffect.tsx` over
`Actions/effectTriggers.ts`; element operations (`blur`, `media`, `dialog`,
`download`) are `Kinds/domEffects.ts` dispatched by
`Actions/localUiEffects.ts`. `Builder/pageUi.ts` is the one `$ui` page
dispatcher for `LiveTemplate` and `PageActionSurface`. Remembered page state is
`Builder/persistedPageState.ts`, applied in `webpageRuntime.tsx` and cleared
on sign-out by `useApi`. Remembered state of one list item (`item` with
`persist`) is in the same file, applied by `Builder/usePersistedItemStates.ts`
in `LiveTemplate` and `PageActionSurface`; its browser check is
`test:builder-item-state:browser`. `tt-style` conditions and keyframes are
`Builder/componentStyleRules.ts`. Clients negotiate
`BUILDER_PARITY_REQUIREMENTS` (`schemas/authoredControls.ts`). Tests:
`childTemplates.test.ts`, `templateExpressions.test.ts`,
`effectTriggers.test.ts`, `domEffects.test.ts`, `persistedPageState.test.ts`,
`componentStyleRules.test.ts`, `authoredControls.test.ts`, and the browser
check `npm --prefix remix run test:builder-parity:browser`
(`scripts/builder-parity.browser.tsx`).

## Editable map markers and connector settings

Ordinary Component instances and expanded source blocks accept explicit scalar
`argBindings` from their parent row. `templateBlocks.resolveBlockArguments`
preserves literal/default argument behavior and source identity. The Component
argument inspector edits each binding separately. Nested live surfaces own
their Actions, field changes and Enter submission through
`authoredControlOwnership`. Run `component-arguments.browser.mjs` for the
desktop/mobile nested-row, draft, async, expansion and inspector regression.
See [Builder browser Actions](../builder-browser-actions.md) for capability floors.

Authored buttons can opt in to Ctrl/Cmd primary selection and use ordinary
touch and keyboard selection controls. `webpageRuntime.tsx` keeps a transient
contextual list at `page.selection`; the owner-only delegated click handler
captures the complete selection for sequential Action batches. Named passive
cursor sources expose grouped rows at `page.collections`. The same keyed
repetition works in any authored subtree, including map markers.
See [Builder browser Actions](../builder-browser-actions.md).

Saved `tt-rich-text` fields/read views reuse `LongTextEditor`/`RichTextBlocks`.
`componentFormFields.ts` captures native fields at activation and awaits trusted
editor adapters before confirmation/dispatch; JSON plus optional plain text share
one snapshot. `tt-menu contextMenu:true` adopts editable target/content slots and
an ordinary touch trigger. The native popup remains mounted while hidden, uses
its owning document/window, and leaves field typing/toolbars alone. The safe
intrinsic allowlists, `templateToBlocks` and `HtmlBlockElement` share both tags.
Run authored-control, template, editor, capability and composed browser checks.

Map overlays accept optional visual scale/SDK zoom adaptation and explicit keyed
association. `Maps/mapboxScale.ts` keeps SDK anchor transforms intact;
`mapboxGrouping.ts` preserves every original authorized member without coordinate
merging. `markerGroup` and `map` scopes supply editable badge/menu composition.
Ordinal labels are computed from all rank-sorted items before coordinate filtering.
No application-specific menu or marker definition is committed. See the canonical
Builder guide and `TESTING.md` for input, iframe, grouping and mobile acceptance.

`markerOverlap: "group"` draws markers that would touch as one fixed marker and
a grid of the same elements. `Maps/mapboxOverlapLayout.ts` works out the sets,
`Maps/mapboxOverlap.ts` moves the markers, and a child with `part: "overlap"`
draws the fixed marker. See "Markers that never overlap" in `docs/maps.md`.
Test: `test:map-marker-overlap:browser`.

Saved `tt-mapbox` Webpage elements may contain ordinary editable child blocks,
including literal saved Component references. The existing resolver and sharing
traversal authorize those references. Each marker receives `point` (normalized
geometry/appearance/selection) and `item` (the authorized source row); the SDK
positions stable neutral hosts while normal Builder rendering owns controls,
layout and accessible names. Editing reveals the child template. An authored
`data-tt-reveal` value reveals that element when its bound selection changes,
without navigation or stealing focus. No private app definition is bundled.
Clients authoring this composition require `api.things` 1.48.0,
`api.things-update` 1.17.0 and `api.webpages-resolve` 1.10.0.

The same children work on a `tt-mapbox` node inside a Component's `render` tree.
`componentTemplate.ts` keeps them as a `MarkerTemplate` instead of resolving them
once, and `HtmlThingRenderer.tsx` (`MarkerContent`) resolves them per marker from
`ComponentDataScope`. `markerScope` unbinds `point`, `item`, `markerGroup` and
`map` for reference and media discovery, so an argument with one of those names
is never read as a marker's grant. `componentFormFields.ts` holds what a control
in a row or marker sends and which button Enter presses. Tests:
`Builder/componentMapMarkers.test.ts`, `Builder/mapMarkerForms.test.ts` (both in
`test:maps`) and
`test:component-map-markers:browser`. What a marker keeps between draws, and when
it draws again, is in "Map markers are kept like rows" in
`docs/builder-performance.md`; `test:map-marker-redraws:browser` checks it.

Settings → Connections → Thingtime connector confirmations
(`#connector-confirmations`) uses SettingsDocumentHost with independently editable labels, native inputs and
status blocks; TransientBlockHost binds state and actions. Ten individual
checkboxes and an all/mixed checkbox control only Thingtime prompts. Account
changes clear previous settings; writes preserve content and use one inline
status/error. Authentication, scopes, revisions and host approvals remain
independent. Run the focused connector tests and desktop/mobile browser fixture.

Saved map workspaces use the shared `$ui` query action with `scope: 'page'`
for dynamic tabs, filtering and details while retaining URL deep-link defaults.
`webpageRuntime.tsx` clears transient query and form state at actual navigation or
account/database access changes. Editable `tt-upload` elements reuse the normal
attachment picker; Mapbox markers compose a photo, icon, wrapping label and
optional icon strip. `node remix/scripts/routes-map.browser.mjs` checks these
interactions on desktop/mobile with synthetic replies and an isolated browser;
live saved-page acceptance is required separately.

Admin MongoDB connections reuses the existing admin category/deep-link model and
the private settings-document Builder host. `mongoConnectionInventoryBlocks.ts`
contains editable search, freshness filter, metric, deployment, feature, runtime
and pool templates, with progressively disclosed details;
`MongoConnectionInventory.tsx` supplies ephemeral authenticated observations.
`mongodb-connections-acceptance.mjs` covers real data, desktop/mobile scrolling,
expanded details and independent nested Builder edits with saved-Thing readback.
Only exact previous defaults migrate; custom saved layouts are preserved.

The web app is Vite + React Router (non-framework mode) + Nitro; `entry.client.tsx`
mounts with `createRoot`. Chakra UI primitives are wrapped by Thingtime's own
components; reuse them instead of adding parallel versions.

Device sync management is available to the signed-in device owner in browsers
through `DeviceSyncPanel` and `RemoteDeviceSync`, independently of local pairing.
The installed app retains direct controls for its own device. Connection editor
journals preserve multiple drafts per origin/account/storage plane/device,
including legacy single drafts and incomplete resource input; only explicit
Save or Discard removes the selected draft. `test-sync-drafts-ui.mjs` covers
Add, switching, collapse/reopen, reload and account/device isolation. Remote controls use
editable settings blocks and the existing configuration form; see
[browser device sync](../browser-device-sync.md) and its browser/installed checks.

Lopu’s floating shortcut is opt-in through `settings.lopu.launcher`. The chat
composer gear and Settings → Lopu share that persisted preference through
`useLopuChat` / `useLopuSettings`; `LopuHost` honors it even when minimised.
Navigation can always reopen the chat. Missing preferences default off while
explicit saved choices survive. See the unified Lopu checklist in `TESTING.md`.

Mobile native presence is owned by `Devices/MobileDevicePresenceBootstrap` in the authenticated root shell, separately from sync admissions and page lifetime. `mobileDevicePresence.ts` refreshes saved native pairing status while visible, on resume/online/bridge readiness, with bounded retry backoff and immediate identity cancellation. Settings/setup retains explicit pairing; it does not own a second polling loop. Run its deterministic lifecycle tests and the mobile-presence checklist in `TESTING.md`.

## Downloads page

`/downloads` (`remix/app/routes/downloads.tsx`) is built from the quiet-surface
components: one `QuietDisclosure` per platform (the visitor's own platform is
first and open), one primary button per section, "How to install" and "All
versions" as nested disclosures. Data comes from `GET /api/v1/downloads` and is
cached on the device under `tt-downloads` for instant repaint. Linked from the
landing "Works everywhere" row, the landing footer, the site footer
(`components/Nav/Footer.tsx`), the drawer's Home menu and the marketing footer.
Social copy is the route's `socialPreview` export; `SoftwareApplication`
JSON-LD comes from `downloadsSoftwareApplications` in
`app/api/utils/meta/socialMeta.ts`.

## Where the code lives

| Concern | Path |
| --- | --- |
| Native Commander result navigation | `Commander/apps/desktop-ui/src/components/Launcher.tsx`, `hooks/useResultNavigation.ts`, and `components/ResultIcon.tsx`; precise taps, accelerated held arrows, immediate gesture cancellation and stable native icon requests. Regression and native acceptance: `Commander/docs/TESTING.md`. |
| Native desktop View menu and Command/Control zoom input | `electron/main.cjs`, `electron/lib/window-zoom.cjs`; regression: `electron/test/window-zoom.test.cjs`, `pnpm --dir electron verify:window-zoom` (real Electron fixture) |
| Thing context menu model (sections, actions, submenus, drill paths) | `app/components/Thingtime/ContextMenu/contextMenuModel.ts` |
| Menu renderer, trigger, hover/right-click/pinned behaviour | `app/components/Thingtime/ContextMenu/ThingContextMenu.tsx`, `ThingContextMenuTrigger.tsx`, `useThingContextMenu.tsx` |
| A block's or row's menu on right-click, touch long-press, the context-menu key or Shift+F10 | `app/components/Shell/BlockMenu.tsx` (`useBlockMenu(resolve)`: spread `triggerProps`, render `menu`), `Shell/blockMenuCore.ts` (`BlockMenuSpec`, `blockMenuModel`, the long-press tracker; tests `blockMenuCore.test.ts`) |
| Base verbs every persisted Thing inherits (`open`, `inspect`, `copy-link`, `copy-app`, `edit`, `share`, `delete`, `send-to-lopu`) | `app/schemas/thingActions.ts` (`THING_ACTIONS`), `ContextMenu/thingEntityMenu.ts` (`buildThingEntityMenu(capabilities, extensions)`) |
| Persisted-Thing menu button used by cards and pages | `ContextMenu/PersistedThingMenu.tsx` (fetches the Thing on open, handles copy-link/open/inspect/send-to-lopu; adapters pass `extensions` + `capabilities` + `onAction`) |
| Canonical link copying | `ContextMenu/thingEntityLink.ts` |
| Icons: emoji ↔ lucide registry (`LUCIDE_ICONS`, `LUCIDE_FOR_EMOJI`) | `app/theme/icons.tsx`; renderer `app/components/Icon/Icon.tsx` |
| Toasts / notifications | `app/components/Lopu/useLopu.tsx` (`useLopu()`, `useLopuStream()`) — never raw Chakra `useToast` or `alert()` |
| Layering (z-index) | `app/components/Things/transferLayers.ts` and the shared layer constants; never ad-hoc z-index escalation |
| Page shell, nav clearance, drawers | `app/components/Layout/Main.tsx`, `app/components/Nav/*` (`--tt-nav-clearance`, safe-area vars) |
| App pages (Webpage `viewport: "app"`) | `app/components/Layout/AppPageFrame.tsx` sizes the frame and hides the footer; `Builder/LiveWebpage.tsx` mounts it, also in the Builder's Edit and View; the tick box is in `Builder/BuilderDrawer.tsx`. Test: `test:app-page:browser` |
| App layout (what the root draws) | `app/schemas/thingtimeApp/appLayout.ts` (regions, frames, the built-in layout, `acceptAppLayout`) and `app/components/Shell/AppLayoutHost.tsx` (the region registry, each region's gate, and the host the root renders). `app/root.tsx` keeps only the providers and the values the gates read. Tests: `schemas/thingtimeApp/appLayout.test.ts` (`test:schemas`), `Shell/appLayoutRender.test.ts` (`test:nav`). |
| Vercel Analytics | The `analytics` region in `Shell/AppLayoutHost.tsx` draws `VercelAnalytics`: `<Analytics />` on the web, nothing in the desktop app. Vercel serves `/_vercel/insights/*` only to its own deployments; the desktop app's local server answered the script with the HTML shell ("Unexpected token '<'" on every full load). Test: `Shell/vercelAnalytics.test.ts` (`test:nav`). |
| Password surfaces | `app/root.tsx` keeps `/passwords/provider` in the focused authorization shell (the `popup` gate in `Shell/AppLayoutHost.tsx`); `/passwords` and `/settings/passwords` retain navigation while hiding floating assistant/developer launchers that can cover narrow credential controls. |
| Scroll restoration | The `scroll-restoration` region in `Shell/AppLayoutHost.tsx` mounts `<ScrollRestoration getKey={scrollRestorationKey} />`. `Shell/scrollRestorationKey.ts` keys a full page load by its URL (React Router gives every full load the key `default`, so documents in one tab shared one saved position and a fresh `/settings#lopu-credits` jumped back to the top); in-app navigations keep their own entry key. Test: `Shell/scrollRestorationKey.test.ts` (`test:nav`). |
| Custom drawer links and Thing attachments | `app/components/Nav/Drawer/drawerCustomItems.ts`, `customDrawerBlocks.ts`, `CustomDrawerItems.tsx`, and `useDrawer.tsx`; account-scoped device entries use parent IDs for arbitrary-depth menus, shared Commander search, individually editable Builder blocks. Add finishes both the root list and active submenu and creates in that parent. Submenu controls bind to each row’s available direct children (including migrated authored templates); leaf links and Add + stay available. Submenus stay below the root list with Back and ancestor navigation. Settings exposes parent selection, sibling ordering and the actual menu template, saved as a private webpage Thing through `SettingsDocumentHost`, with scoped legacy device-layout recovery and editable template migrations. `scripts/custom-drawer-acceptance.mjs` checks matched row styling, real API/browser persistence and nested Builder edits; its `nested` scope covers deeper menu navigation |
| Synced drawer layouts | `app/components/Nav/Drawer/drawerLayoutConfig.ts` (model, per-setting three-way merge), `drawerLayoutSync.ts` (engine), `drawerLayoutTransport.ts` (generic Things API, `api.things` 1.70.0 `settings-config` kind), `DrawerLayoutSyncHost.tsx` (mounted in `DrawerSystem`), `Settings/DrawerLayoutSettings.tsx` + `drawerLayoutBlocks.ts`. Each device follows one layout ID (`settings.drawer.layoutSync`); pulls on load, drawer open, drawer touch after leaving the window and Settings open; pushes after edits. Return-to-window refresh is gated by Admin → Automation `web.pageData`. Tests: `test:nav`. |
| Device menu and full page | `app/components/Things/ThingsPage.tsx`, `ThingsViews.tsx`, `app/components/Devices/deviceNavigation.ts`, `DeviceDetailsDrawer.tsx` (one shared details tree for drawer and page), `DeviceConnectionSettings.tsx` (connection section) |
| Device dashboard | `app/components/Devices/DeviceDashboard.tsx` binds the paired device’s optional observations into the private, editable `deviceDashboardBlocks.ts` layout in both views. `deviceResourceMetrics.ts` keeps unknowns separate from measured zero and derives the network arc from the download/upload split. |
| Desktop footer build identity | `app/components/Nav/Footer.tsx` reads `thingtimeDesktop.getInfo().buildIdentity` from the packaged `electron/dist/web/metadata.json`; remote-origin status remains separate |
| Design tokens / CSS vars | `var(--tt-*)` tokens (surface, border, muted, ink, accent, radius); rainbow text in `app/theme/rainbow.ts` |
| Shared native selects | `app/Providers/Chakra/Components/Select.tsx`, registered in `theme.tsx`; Chakra `Select` consumers (including Character posting and CI providers) inherit runtime colors, borders, radii and keyboard focus; Theme Studio controls the focus border and two-color glow through `theme/tokens.ts` and `theme/customise.ts` |
| Design system docs page | `/docs/design-system` (`app/routes/docs/*`) |
| Local cache tiers (first-paint) | `app/hooks/localCache.ts` (`tt-<domain>` keys) |
| What logout deletes from the browser | `clearSignedInCaches` in `app/hooks/signedInCaches.ts`; put the viewer id in the key of any cache that depends on the reader |
| Saving something a person typed or chose in local storage | `setItemMakingRoom` in `app/hooks/localCache.ts` (deletes refetchable caches when storage is full, then tries again) |
| Nested Builder insertion and ancestry | `Builder/WebpageBlocksRenderer.tsx`, `blockChromePath.ts`, `useBuilderChrome.tsx`, `webpageBlocks.ts`; one ancestor toolbar, populated-parent append controls, and directional insertion that preserves neighboring layout |
| Current-page Builder | The drawer footer and focused surfaces toggle `Builder/CurrentPageBuilder.tsx` for the active route and account. `SettingsDocumentHost` shows layout controls only in Builder mode. View mode renders saved layouts and keeps in-progress drafts for reentry. `scripts/subspace-messages-acceptance.mjs --ui` exercises the toggle and saved layouts. |
| Builder inspector chrome | `Builder/BuilderOverlayHost.tsx` exposes the shared launcher-suppression CSS used by `root.tsx`: floating Lopu/DevKit launch buttons step aside while a `.ttBuilderDrawer` exists and return on close, without changing panel state or preferences. Real viewport hit coverage: `scripts/preview-retention-overlay-acceptance.mjs`. |
| Editable block structure dialog | `Builder/BlockContextMenu.tsx`, `BlockStructureModal.tsx`, `blockStructure.ts`; page/parent/block projections rendered through `SettingsDocumentHost` and `TransientBlockHost`, selecting the original page block in its inspector |

## Adding a menu action (any Thing surface)

1. Model: add a `ThingContextAction` (`id`, `command`, `label`, `icon`
   emoji, `lucide` name, optional `hint`/`kbd`/`danger`/`submenu`) to a section
   in the adapter's `extensions` (post: `PostThingMenu.tsx`; `/things`:
   `thingsMenuModel.ts`; generic: `buildThingContextMenuModel`). Shared verbs
   used by several surfaces belong in one helper (example:
   `attachmentArchiveActions.ts` `buildArchiveMenuSection`).
2. Icon: if the lucide name is new, import the component in
   `app/theme/icons.tsx`, add it to `LUCIDE_ICONS`, and map the emoji twin in
   `LUCIDE_FOR_EMOJI` so both icon styles render.
3. Dispatch: handle the `command` in the adapter's `onAction` switch; `/things`
   also needs the `ThingsItemAction` union and both dispatchers in
   `ThingsPage.tsx`.
4. Feedback through `useLopu()`; mutations reauthorize server-side.
5. For library Archive/Restore, derive the action from the entire owned selection
   and use the same dispatcher for the right-click and row menu.
6. Verify mouse, keyboard (arrow/Enter/Escape), touch, desktop and 375 px, and
   that menus stay clickable (no drag start) and reachable under the nav.

## Navigation logo and page menu

The last control in the navbar is the Thingtime four-square logo
(`Nav/NavLogoMenu.tsx`, mounted by `Nav/Nav.tsx`). It is an editable Builder
document, not a bundled image: `Nav/navLogoBlocks.ts` defines one `svg` element
block with four `rect` children, each filled with `var(--tt-accent, hotpink)`
so the logo follows the active theme until a square is recoloured.

- **Storage.** The logo is the private settings document `nav-logo`
  (`SettingsDocumentHost`, page key `settings-nav-logo`). The navbar paints the
  cached copy through `useSettingsDocumentPreview` and mounts the host only
  after the menu first opens, so an ordinary page load makes no extra request.
  A logo changed on another device appears after the menu or Settings →
  Appearance is opened once.
- **Settings.** `Settings/NavLogoSettings.tsx` (Settings → Appearance →
  Navigation logo, `#nav-logo`) offers a colour swatch and **Use theme colour**
  per square, **Reset to default**, and **Edit in the Builder**, which opens the
  normal Builder inspector on the `svg` and each `rect` for any attribute or
  style.
- **Menu.** Clicking the logo (or ArrowDown) opens a `ThingContextMenu` popover
  anchored to it. `Nav/navPageMenu.ts` is the pure model: a route table gives
  each kind of page its own actions, followed by **This page** (copy link,
  share, page-layout Builder toggle, refresh) and **Thingtime** (home, search,
  settings, logo settings, admin or log in). Add a route's actions to `ROUTES`
  there.
- **Navigation picker.** A **Navigation** section after **Thingtime** lists
  every entry of `NAV_VARIANT_OPTIONS` (Halo, Command, Orbit) as a radio item
  (`set-nav-variant`), ticking the one drawn. It writes the preference behind
  Settings → Appearance → Navigation style (see "Navigation host" below) and
  is shown to everyone on every page except in the desktop app, which always
  draws its classic titlebar navbar. Classic and the native/Builder switch are
  no longer offered. A new style added to `NAV_VARIANT_OPTIONS` appears here
  with no second list. After a switch the old navbar is gone, so
  `NavLogoMenu.tsx` moves keyboard focus to the new navbar's page-menu control.
- **Page-owned actions.** A mounted page that knows more than its URL (for
  example whether the viewer owns it) registers a section with
  `useNavPageActions` from `Nav/navPageActions.ts`. The first registration of
  an action id wins, and it replaces a route action with the same id. Never
  register an action the server would refuse: the menu only links to routes
  that enforce their own access.
- **Edit.** A page that shows one saved Thing offers **Edit** (`edit-thing`)
  through `useNavThingEditAction`. `navThingEditSection` (`Nav/navPageMenu.ts`)
  takes the edit that Thing's own context menu offers (its in-place `edit`
  command, else its owner-only **Open in Builder** link from
  `thingBuilderHref`), so it appears exactly when that menu offers it.
  `PersistedThingMenu` registers it when its Thing is a route param of the
  page (`/thing/:id`, `/post/:id`, `/schemas/:id`); `Builder/LiveWebpage.tsx`
  (`/p/:id`), `routes/media.tsx` and `Actions/ActionDetailPage.tsx` register
  their own owner edit. `/things/<path>` is the browser's own Thingtime tree,
  so its Edit is always offered. On phones the logo is the only brand mark.
- **Menu styling.** `ThingContextMenu` accepts `headerLead` and `surfaceSx`
  for a caller-specific header mark and surface styles; the page menu uses them
  for the logo and the rainbow strip.
- Tests: `test:nav` (`Nav/navLogoMenu.test.ts`). Manual checks: "Navigation
  logo and page menu" in `TESTING.md`.

## Thingtime Builder app and Builder navigation

Thingtime's own interface is being rebuilt as Builder Components and pages. The
entry point is the `thingtime` app suite
(`remix/app/schemas/appSuites/thingtime.ts`): add each rebuilt part as a
Component there and place it on a page. So far it holds three navigation styles
and the appearance settings.

- **Navigation Components.** `schemas/thingtimeApp/navComponents.ts` defines
  Halo, Command and Orbit as plain template trees (`tt-style` root with
  `container: true`, classes prefixed `ttn-`). It imports nothing heavy because
  the shell reads it on first paint. Widths are container queries, not viewport
  queries: `ttn-narrow` below 760 px, `ttn-wide` from 760 px and `ttn-xl` from
  1040 px, so a bar adapts when the drawer narrows it. Every control is a
  `button` with `ttAction: "$ui"` and a `command` step.
  `schemas/thingtimeApp/settingsComponent.ts` is the Settings Component
  (classes `tts-`).
- **Shell contract** (`components/Shell/`). `shellCommands.ts` is the closed
  list of commands a control may send; `shellScope.ts` builds the `shell`
  template scope (place, section, drawer, Lopu with `busy`, notifications with
  the `badge` text and spoken `label` the classic bell uses, `pageMenu.open`,
  account, edit toggles, preferences including `interfaceMode`);
  `ShellProvider.tsx` wires both to the running app.
  Add a command or a scope field there, then document it in
  `docs/builderGuide.ts` (`app-shell`) and `docs/templateSchema.ts`.
  `preference.set` runs only in a trusted context: the navigation host, the
  viewer's own page, or a Thingtime app page.
- **App layout.** The root draws one Builder page, the Thingtime app's layout
  (`schemas/thingtimeApp/appLayout.ts`), through the Builder renderer: one
  native block per region (each global host, `nav`, `page`, `footer`,
  `drawer`), in today's order. Frame regions (`shell`, `page-scroll`, `main`)
  are natives whose children are blocks, so the DOM is exactly the
  hand-written one (`#lopuPageViewport > #lopuPageScroll`). Native blocks keep
  a `children` list on the server from `api.things` 1.77.0 and
  `api.things-update` 1.37.0. `Shell/AppLayoutHost.tsx` is the one registry
  from region key to component, typed against the region list so a key
  without a component fails the typecheck; each region's gate (popup,
  password screens, mounted, signed-in owner) stays in code. The
  desktop app always draws the built-in layout from the
  bundle. Everywhere else the app draws the viewer's own `thingtime-app` page
  (paint from cache, refresh in the background, like the navbar). A region
  the copy lacks (a newer build added it) is put in its built-in place next
  to the same neighbours, keeping the viewer's order of the rest (the Builder
  opens the copy the same way through `repairAppLayoutBlocks` in
  `useWebpage.ts`, lists the added regions in `SuitePageControls` and enables
  Save; nothing is written until Save); a repeated
  or unknown region, another block holding a region's id, or a throw draws
  the built-in layout instead. Accepted copies get
  the built-in block ids, so switching interface or receiving the saved copy
  never remounts a region. Regions draw only in the root: pages and the
  Builder canvas pass their own native renderers, where an app region shows
  as a placeholder. **Customise app layout in Builder** opens it; each region
  is a locked block that moves with ↑/↓ and is restored by **Reset to
  default**. Blocks a viewer adds beside the regions draw too, but
  their Actions do not run there yet.
- **Navigation host.** `Shell/AppNav.tsx` (drawn by the `nav` region) draws
  `ShellNavHost.tsx` with the chosen Builder navbar, or in the desktop app the
  classic `Nav`, which sits inline in the window titlebar. The preference is in
  `Nav/navVariant.ts` / `useNavVariant.tsx`: the Builder style
  `thingtime.settings.nav.variant`, saved with the interface mode
  `thingtime.settings.interface.mode`. `resolveNavPreference` is the one rule:
  the mode is always `builder`, and the navbar is the saved Builder style, or
  Halo (`DEFAULT_BUILDER_NAV_VARIANT`) when none is saved. A saved `native`
  mode (the old default, which sync copied to every device) or `classic` style
  gets Halo, on the device and in the account's synced config. The native code
  stays in the repo: the desktop app draws it, and pages show their native
  layout until the Builder module arrives. The chosen navbar is cached in
  `tt-nav-variant` for the first paint. Every Builder rebuild of a native
  surface reads the same mode together with `useElectronDesktop`; do not add a
  second switch.
  **Same on all my devices** (Settings → Appearance → Navigation style,
  `Nav/InterfaceSyncHost.tsx` + `interfaceSync.ts`) is on by default (owner
  decision, `DECISIONS.md` "User preferences"). The account's mode (always `builder`) and Builder
  style live in one private `settings-config` Thing (`surface: 'interface'`,
  api.things 1.70.0, fenced with `expectedUpdatedAt`). Every pick stamps
  `settings.interface.chosenAt` on this device and is written there with the
  stamp. On load a following device runs `interfaceLoadStep`: it saves its
  own choice when none is saved yet (an account from before the default
  changed) or its own is newer, and otherwise takes the saved one with its
  stamp. Ranking: a stamped choice, then a picked style with no stamp (chosen
  before stamps existed), then the built-in default; a tie keeps the saved
  one, so the first device to load wins. Turning the switch off sets the
  local `settings.interface.sync` to `device`: this device keeps its own
  choice and leaves the saved one for the others. Turning it on again makes
  this device's style the account's, as a new choice. Racing devices settle
  on the oldest config. Signed-out, temporary and desktop-app sessions neither
  follow nor write.
  The host renders a block document through `WebpageBlocksRenderer`
  (`shellNavDocument.ts`): the built-in Component first, with no request, then
  the viewer's own page `thingtime-nav-<style>` when one exists. A page counts
  only when the viewer wrote it; the seeded copy is ignored.
- **Insets.** A template marks the regions that cover the page with
  `data-user-shell-inset="top"` or `"bottom"`. `shellInsets.ts` measures them
  into `--tt-shell-inset-top` and `--tt-shell-inset-bottom`; a hidden region
  reserves nothing. The top regions of all three styles are 52 px, the height
  sticky page headers already assume. Wrappers between the fixed layer and the
  authored root fill the layer and pass clicks through; each bar sets
  `pointer-events: auto` itself. The navbar module loads lazily (requested at
  boot when the cached navbar is a Builder style), so `AppNav.tsx` reserves the
  space first from the last measure cached in `tt-shell-insets`, else from
  `defaultShellFrame` (52 px top, plus Orbit's phone dock), and sets
  `tt-shell-drawer-control` on the root so the floating drawer button never
  flashes. If a built-in template's bar height changes, change
  `defaultShellFrame` with it.
- **Classic behaviours a Builder navbar keeps.** `ShellNavHost.tsx` opens the
  page menu on ArrowDown from a control with `aria-haspopup="menu"`, and shows
  the desktop drawer hover preview under a control that sends `drawer.toggle`
  (`useDrawerHoverPreview` in `Nav/Drawer/DrawerTrigger.tsx`, shared with the
  classic button).
- **Slots.** An authored element with `data-user-shell-slot="logo"` draws the
  viewer's saved navigation logo (`NavLogoMark`, the `nav-logo` settings
  document below) in place of its children. `Shell/shellContext.tsx` holds the
  closed slot list and `ShellSlotContext`; `ShellProvider` provides it; one
  `ShellSlot` in `Kinds/HtmlThingRenderer.tsx` serves both the Component
  template path and the element block path. The children are the fallback:
  outside the app, for an unknown slot name, and in Builder Edit, so the slot
  stays an ordinary selectable block. Slot content renders under no slots (a
  logo cannot hold itself) and `gatherFormFields` skips it, so the viewer's
  logo is never in a template scope or an Action input. Tests:
  `Shell/shellSlot.test.ts` (`test:nav`).
- **Settings.** `Settings/NavStyleSettings.tsx` (Settings → Appearance →
  Navigation style) switches the style. **Customise in Builder** installs the
  app with `onlyMissing` (never a full install, which would overwrite an edited
  page) and opens the viewer's `thingtime-nav-<style>` page in the Builder.
  **Customise app layout in Builder** does the same for `thingtime-app`,
  **Customise drawer in Builder** for `thingtime-drawer`,
  **Customise Thing page in Builder** for `thingtime-thing`,
  **Customise profile page in Builder** for `thingtime-profile`,
  **Customise Things page in Builder** for `thingtime-things`,
  **Customise feed in Builder** for `thingtime-feed`,
  **Customise Messages in Builder** for `thingtime-messages`,
  **Customise notifications in Builder** for `thingtime-notifications`,
  **Customise search in Builder** for `thingtime-search`,
  **Customise schemas in Builder** for `thingtime-schemas`,
  **Customise Components page in Builder** for `thingtime-components`,
  **Customise Lopu page in Builder** for `thingtime-lopu`,
  **Customise passwords page in Builder** for `thingtime-passwords`, and
  **Customise docs home in Builder** for `thingtime-docs`.
- **Builder drawer.** In Builder Thingtime (interface mode `builder`, not the
  desktop app) the drawer panel and the drawer hover popup draw
  `schemas/thingtimeApp/drawerComponent.ts` (classes `ttd-`) in place of the
  native body. `Nav/Drawer/DrawerBody.tsx` is the seam, used by `NavDrawer.tsx`
  and `DrawerTrigger.tsx`: it loads `Shell/ShellDrawerHost.tsx` lazily and
  shows the native `DrawerContent` until that chunk is ready. The panel itself
  (position, width, resize handle, scrim, scroll lock, popup timing) is native
  in both modes.
  - **One menu model.** `Nav/Drawer/drawerModel.ts` (pure) and
    `useDrawerMenu.tsx` (state and click handlers) hold what the drawer shows
    and does; the native `DrawerContent` and the Builder host both use them.
    Change drawer behaviour there, never in one body only.
  - **Data.** `Shell/shellDrawerScope.ts` turns that model into
    `shell.drawer.*`: `top` rows (with the Messages count and Lopu activity),
    `more`, `level` (crumbs, Back), `sections` (groups and their items),
    `account` (the footer's label and link) and `builder` (the page-layout
    toggle). Only the drawer host fills these; a navbar reads empty defaults.
  - **Commands.** `drawer.open-item`, `drawer.select`, `drawer.group.toggle`,
    `drawer.more.toggle`, `drawer.reorder`, `settings.open`, `account.open` and
    `page-builder.toggle` in `shellCommands.ts`. `ShellDrawerHost` runs them
    through the native handlers, so the close-on-click settings, the popup
    dismissal and the saved ordering behave as in the native drawer.
    `drawer.reorder` accepts only an exact permutation of the current list.
  - **Slots.** `drawer-status` (marketing publication status),
    `drawer-custom-top` and `drawer-custom-level` (the viewer's own items),
    `drawer-editor` (the Things editor section), `account-avatar`, and `icon`
    (draws the app's `Icon` for `data-user-icon` at `data-user-icon-size`, so a theme's
    line-icon style applies).
  - **Document.** `Shell/useShellDocument.tsx` and `shellNavDocument.ts` load
    the code-defined Component first, then the viewer's own page
    `thingtime-drawer`, as for a navbar. Deleting that page restores the
    built-in drawer; an archived page still resolves and stays in use.
  - **One request.** The hosts of the shell never fetch their page themselves.
    `Builder/webpageReads.ts` puts the reads of one moment into one
    `/api/v1/webpages/resolve?ids=`, equal ones once, for one viewer and one data
    plane. `AppLayoutHost` asks ahead for the pages of the navbar, the drawer and
    its menu, because their modules arrive later. A new page of the shell belongs
    in that list and loads through `useShellDocument`.
  - **Layout in the popup.** `ShellDrawerHost` makes every wrapper between the
    host and the authored root a flex column. The execution `fieldset`
    (`Builder/ContentExecutionHold.tsx`) is `display: contents` everywhere, so
    it needs no rule here.
  - **Attributes.** `Kinds/htmlRenderPolicy.ts` drops any attribute it does not
    allow. A template marks state with `aria-*`, `data-user-*` or a class;
    `drawerComponent.test.ts` fails on any other attribute or `[attr]` selector.
- **Builder Thing page.** In Builder Thingtime (not the desktop app, the admin
  migration diagnostic or a loaded diagnostic) `/thing/:id` draws
  `schemas/thingtimeApp/thingPageComponent.ts` (classes `ttt-`) around the
  native panels. `routes/thing.tsx` is the seam: it builds each part once,
  shows the native layout in the desktop app, and elsewhere loads
  `Shell/ShellPageHost.tsx` lazily with the native layout as the Suspense
  fallback.
  - **Data.** `shell.thing.*` (`ShellThingScope` in `shellScope.ts`): the
    header (`kind`, `title`, `back`), `loading`, `error`, `ready`, the summary
    (`name`, `id`, `author`, `kinds`, `audience`, `owner`, `seeded`, `open`),
    the Views card (`views`), `wide`, `preview`, `post.href`, and `has.<part>`
    for every slot. No raw Thing data or link key is in the scope; the data
    view is a slot. `ShellPageScopeContext` carries it; a navbar or drawer
    reads the empty default. While editing in the Builder a template outside
    a Thing page reads `EXAMPLE_SHELL_THING`, so every section is on the canvas.
  - **Commands.** `thing.copy`, `thing.retry`, `thing.view.toggle {view:
    preview|data}` and `thing.go {to: back|page|post}`. The host resolves each
    destination; a template never names a URL.
  - **Slots.** `thing-fork`, `thing-transfer`, `thing-menu`, `thing-metadata`,
    `thing-storage`, `thing-paths`, `thing-file-location`, `thing-attachment`,
    `thing-file-preview`, `thing-post`, `thing-preview`, `thing-data`,
    `thing-scheduled` and `thing-comments`. The host fills each with an empty
    anchor and portals the native part into it from outside the trusted page
    surface: a stranger's preview markup then never runs shell commands, and
    each part keeps the native page's contexts.
  - **Parity.** The template copies the Chakra values (Card, Button, Badge,
    Switch, Spinner, Heading line heights below and from `md`). Its rules
    match only `ttt-` classes, so they never reach native slot content;
    `thingPageComponent.test.ts` checks this, the commands, the slots and the
    render policy.
- **Builder profile page.** In Builder Thingtime (not the desktop app)
  `/profile` and `/profile/:username` draw
  `schemas/thingtimeApp/profilePageComponent.ts` (classes `ttp-`) around the
  native parts. `Profile/ProfilePage.tsx` is the seam: it builds each part once,
  shows the native layout in the desktop app, and elsewhere loads
  `Shell/ShellPageHost.tsx` (`page="profile"`) lazily with the native layout as
  the Suspense fallback. The Edit profile modal stays outside the host.
  - **One block per section.** The page is five Component blocks, in
    `THINGTIME_PROFILE_SECTIONS` order: `profile-status` (signed out, not
    found, loading), `profile-header` (banner, avatar, name, bio, counts,
    actions), `profile-activity`, `profile-composer` and `profile-posts`.
    `profilePageBlocks` builds the same list for the built-in document
    (`shellNavDocument.ts`) and the app suite, so a block added in the Builder
    sits above, below or between sections and spans the full width. Each
    section centres itself in the 712px column (`.ttp-section`) and draws
    nothing unless its state applies. The page frame (navigation clearance,
    page colour, full height) is `frame()` in `ProfilePage.tsx`, shared by
    both layouts. A copy saved before 22 December 2026 keeps its single
    `profile` Component until **Reset to default**.
  - **A shared profile page lends no account authority.** It shares the
    page and what the page names: its Components, its Actions and a data
    Thing an Action reads by id (the shared-composition rule of every `/p/`
    page). A list or search on it runs as nobody, so the owner's other
    private rows never reach a visitor, and nothing on it writes. The switch
    text says so; `profileCustomPage.integration.test.ts` checks a visitor
    and a signed-out reader.
  - **Shown to visitors when the owner shares it.** The audience of the
    owner's saved profile page is the only switch: Settings → Appearance →
    **Show my customised profile to visitors** (`NavStyleSettings.tsx`) sets
    it to public or owner-only with the same bulk share call as the Builder
    share dialog. `GET /api/v1/users/profile` then answers `customPageId`
    (`visibleProfilePageId` in `api/utils/webpages/webpages.ts`: the canonical
    `canViewInherited` check for this viewer, `null` for no page, a private
    page, a hidden-link page or a held page). `Shell/useOwnerProfileDocument.tsx`
    loads that id through `/api/v1/webpages/resolve`, accepts it only when the
    profile's owner wrote it (`acceptOwnerProfile`), and caches it per viewer
    and owner (`tt-shell-profile-of:`). `ProfilePage.tsx` passes it to
    `ShellPageHost` as `foreign`, in every interface mode except Electron.
    A foreign page is never trusted (`ShellTrustContext` false), runs in the
    shared `/p/<id>` runtime (sources, Actions and media authorised through
    the page, read only, no suite state), and gets only
    `visitorProfileHandlers` (no edit, log out or resend). The viewer can
    turn it off with **Show other people's profile layouts**
    (`settings.interface.profileLayout`: `owner` | `mine`). Revoking shows on
    the next read. Tests: `profileCustomPage.integration.test.ts`,
    `shellNavDocument.test.ts`, `shellCommands.test.ts`, `navVariant.test.ts`.
  - **One host.** `ShellPageHost` serves every rebuilt page (Thing page,
    profile, Things library, feed, Messages, the notification history, search, the schemas page, the Lopu page, the passwords page, the docs home, each settings category): `page` picks the saved
    page key, cache key, built-in Component and slot names. A new page adds one
    row to its `PAGES` table, a scope in `shellScope.ts`, slot names in
    `shellContext.tsx` and commands in `shellCommands.ts`. A slot repeated by
    `ttEach` carries `data-user-shell-key`; the host fills each instance from
    `keyedParts[name](key)`.
    The host renders again for every batch of slots that appears, so it keeps
    the page's blocks between renders and remembers the scope only when it
    changes: a long list draws in steps, and each step would repeat that work.
  - **Clicks inside a native part.** `ShellPageHost` draws parts through
    portals, so React bubbles their clicks through the host, not through the
    blocks around the slot. A plain click inside a part (text, a picture)
    reaches the Builder control the slot sits in (`shellPartClicks.ts`); a
    link, button or field inside the part keeps its own click. This is what
    lets a row template keep a native body and still open on any click.
  - **Dark buttons.** An ink-filled block's `:hover` and `:active` use
    `--tt-text` (85% and 75%), matching Chakra's merged solid hover on native
    buttons. `schemas/thingtimeApp/darkButtonHover.test.ts` checks every
    Thingtime app Component, so a new page gets the check for free.
  - **Data.** `shell.profile.*` (`ShellProfileScope`): exactly one of
    `anonymous`, `missing`, `loading` and `ready`; `username`, `name`,
    `identity`, `email`, `bioPlaceholder`, `meta`, `share`, `worn` (the theme
    chip), `claim` (a temporary profile's log-in link), `self`, `resend`,
    `filters` and `has.<part>`. The editor shows `EXAMPLE_SHELL_PROFILE`.
  - **Editor data.** `useCanvasShellScope` (`Shell/shellPageMemory.ts`) gives
    the Builder canvas the example Thing page, profile and Things library, for a Component's
    template (`liveComponent.tsx`) and for expanded page blocks
    (`WebpageBlocksRenderer.tsx`). With **Show my data on the canvas**
    (`Builder/SuitePageControls.tsx`) on, it gives the last Thing page,
    profile and Things library this viewer opened in Builder mode in this tab instead:
    `ShellPageHost` remembers each loaded scope in memory only.
  - **Your copy.** A viewer's saved copy of an app page shows **Reset to
    default** in the Builder page panel. It reinstalls that page and the
    Components it draws (`installSuiteOnServer(key, { pages: [pageKey] })`).
    Built-in updates never overwrite a copy. When the built-in version differs
    from the one the copy was made or last reset from
    (`metadata.builtinRevisions` on the app folder, `suitePageRevision`), the
    panel also says **A newer built-in version of this page is available.**
  - **Commands.** `profile.edit`, `profile.logout`, `profile.resend`,
    `profile.share`, `profile.theme`, `profile.filters.toggle` and
    `profile.go {to: login|register|feed|settings}`, each run by the native
    handler.
  - **Slots.** `profile-banner`, `profile-avatar`, `profile-bio`,
    `profile-relationships`, `profile-heatmap`, `profile-filters`,
    `profile-composer` and `profile-posts`.
  - **Parity.** The template copies the Chakra values (Button sm and xs, the
    outline variant's `border: 0px solid`, the rainbow buttons and title).
    Gradient text needs `-webkit-background-clip` and
    `-webkit-text-fill-color`; `componentStyleRules.ts` allows only those two
    vendor properties. `profilePageComponent.test.ts` checks the rules, states,
    commands, slots and render policy.
- **Builder Things page.** In Builder Thingtime (not the desktop app) the main
  `/things` library view draws `schemas/thingtimeApp/thingsPageComponent.ts`
  (classes `ttk-`) around the native parts. `Things/ThingsPage.tsx` is the
  seam: it builds each part once, wraps the native JSX in
  `renderLayout(withOverlays)`, and elsewhere loads `ShellPageHost`
  (`page="things"`) lazily with the native layout as the Suspense fallback.
  Dialogs, drawers and context menus (`overlays`) render once, outside the
  host. Device sync and device pages, the Builder library (`builderMode`) and
  the location picker stay native.
  - **Data.** `shell.things.*` (`ShellThingsScope`): `title`, `archive`
    (`visible`, `on`, `label`), `busy`, `transfer` (`import`, `paste`,
    `download`), `folderArchive`, `view` (`grid`, `list`, `columns`,
    `columnsAvailable`), `display` (`names`, `previews`), `kinds` (one entry
    per kind filter, repeated with `ttEach`), `clipboard`, `selection`,
    `mail`, `search` (`active`, `status`), `loading`, `empty`, `more` and
    `has.<part>`. The editor shows `EXAMPLE_SHELL_THINGS`.
  - **Commands.** `things.archive.toggle`, `things.import`, `things.paste`,
    `things.download`, `things.download.folder`, `things.view {view}`,
    `things.display {mode}`, `things.kind {id}`, `things.clipboard.clear`,
    `things.selection {action: move|share|copy|cut|delete|clear}`,
    `things.more` and `things.go {to: files|mail}`, each run by the native
    handler after checking its input.
  - **Slots.** `things-settings`, `things-create`, `things-search`,
    `things-sort`, `things-group`, `things-breadcrumbs` (drop targets),
    `things-tree`, `things-pinned` and `things-content` (the grid, list or
    columns view).
  - **Background menu.** The element marked `data-user-things-background`
    (pinned Things and the views) opens the native background context menu on
    a right-click; the folder tree does not.
  - **Parity.** The search **Load more** shows "Loading more results…" in place
    of Chakra's spinner. `thingsPageComponent.test.ts` checks the rules,
    commands, slots, the kind list, the background marker, the example data and
    the render policy.
- **Builder field rows.** Password entries and Thing data are drawn by
  `<Thingtime mods={{ layout: 'fields' | 'nested' }}>`. The built-in rows
  (`Thingtime/ThingFields.tsx`, `ThingNested.tsx`) stay the default. A viewer's
  own page `thingtime-fields` or `thingtime-nested` replaces them; its starting
  point is `schemas/thingtimeApp/fieldRowsComponents.ts` (classes `ttfr-`).
  - **Seam.** `Thingtime/OwnRows.tsx` (`WithOwnRows`) loads `OwnRowsProbe.tsx`
    lazily and hands the layout `{document, Host}` only when a saved copy
    exists, so nobody else loads `ShellPageHost` for a row. It is off inside
    Builder editing and in the desktop app. It never swaps rows while someone
    is typing. `BlockErrorBoundary` puts the built-in rows back if a copy fails.
  - **Data.** `shell.fields` and `shell.nested`
    (`Shell/shellFieldRowsScope.ts`, filled by `Thingtime/fieldRowsScope.ts`):
    names, types and which controls apply. **No saved value is ever in either
    scope or in a command's input**; `fieldRowsScope.test.ts` fails if one is.
    Titles, chips, link addresses and values are drawn only in slots.
    `shell.nested.rows` is the open tree flattened, one entry per visible row.
  - **Commands.** `fields.copy`, `fields.reveal`, `fields.menu`,
    `fields.remove`, `fields.json`, `fields.add`, `fields.add-section`,
    `fields.reorder`, `nested.toggle`, `nested.menu`, `nested.add`,
    `nested.indent`, `nested.expand` and `nested.collapse`. They call the same
    functions as the built-in buttons, so reveal, masking, validation and saving
    are one path. `useRowMenu` opens one native menu at the pressed button.
  - **Slots.** `FIELDS_SLOT_NAMES` and `NESTED_SLOT_NAMES` in
    `Shell/shellContext.tsx`, keyed by the row's id.
  - **Customise.** Settings → Appearance → **Customise password entries in
    Builder** and **Customise Thing data in Builder**.
  - **Tests.** `fieldRowsComponents.test.ts`, `fieldRowsScope.test.ts` and
    `test:field-rows:browser` (pixels, every control, typing speed).
- **Builder feed page.** In Builder Thingtime (not the desktop app) the home
  feed (`/feed`) draws `schemas/thingtimeApp/feedPageComponent.ts` (classes
  `ttf-`) around the native parts. `Feed/Feed.tsx` is the seam: it builds each
  part once, keeps the native JSX in `renderNative(withHelp)`, and elsewhere
  loads `ShellPageHost` (`page="feed"`) lazily with the native layout as
  the Suspense fallback. The shortcut help modal stays outside the host.
  Pagination, refresh, optimistic posts, reaction overlays, engagement and view
  reporting are the same code in both modes: `FeedBuilderLayout` (in
  `Feed.tsx`) only rewires the sentinel and the per-card observers.
  - **Each post is the native card.** The template repeats
    `[data-user-shell-slot="feed-post"][data-user-shell-key="{item.id}"]` with
    `ttEach` over `shell.feed.posts` (ids only). `ShellPageHost` gives each
    keyed slot its own anchor (`keyedParts['feed-post'](id)`) and portals the
    native `PostRow` from `Feed/PostList.tsx` into it. `PostCard` is unchanged
    and renders in the feed's React tree, never under the host's trust context.
  - **Data.** `shell.feed.*` (`ShellFeedScope`): `eyebrow`, `shared`
    (`visible`, `intro`, `name`, `trained`, `busy`), `tag` (`visible`,
    `intro`, `tag`), `scope` (`on`, `disabled`, `title`), `posts`, `empty`
    (`visible`, `text`), `more` and `has.<part>`. The editor shows
    `EXAMPLE_SHELL_FEED`, which turns every part on so each placeholder can be
    selected.
  - **Commands.** `feed.shared.branch`, `feed.shared.dismiss`,
    `feed.tag.clear`, `feed.scope.toggle` and `feed.more`, each run by the
    native handler.
  - **Slots.** `feed-algorithm`, `feed-filters`, `feed-local`,
    `feed-advanced`, `feed-composer`, `feed-memories`, `feed-loading`,
    `feed-sentinel` (infinite scroll) and the keyed `feed-post`.
  - **Parity.** `feedPageComponent.test.ts` checks the rules, commands, slots,
    the keyed list order, the example data and the render policy.
    `PostList.tsx` exports `PostRow`, `SkeletonCard` and
    `useLoadMoreSentinel` so both layouts share them. The hook lives in
    `remix/app/hooks/useLoadMoreSentinel.ts`; it loads more only when the
    sentinel's live position is near the viewport, because the Builder page
    portals its rows in after the sentinel mounts. `/schemas`, Connections and
    Builder collection lists use its `sentinelShouldLoadMore` check
    (`test:hooks`).
- **Builder settings pages.** In Builder Thingtime (not the desktop app) each
  settings category draws its own page, `settings-<tab>` from
  `schemas/thingtimeApp/settingsPageComponents.ts` (classes `ttsp-`), on both
  `/settings/<tab>` and the `?settings=<tab>` popup. One table,
  `Settings/settingsPageItems.ts`, lists each category's items in order: a
  section (title, description, optional summary and anchor), a section with
  `rows`, or a bare part.
  Both the native layout and the Builder template are drawn from it, so a new
  setting is one row there plus its body in `SettingsContent.tsx`.
  - **Seam.** `SettingsContent.tsx` builds each item's body once (`entries`,
    with its `has` condition), draws the native list from the table, and in
    Builder mode loads `ShellPageHost` (`page="settings-<tab>"`) lazily with
    the native layout as the Suspense fallback. Section bodies are native parts
    in `settings-<item>` slots; the tabs, section cards, titles, descriptions,
    summaries, hairlines and the signed-out card are editable blocks.
  - **Rows.** A section with `rows` (Privacy, Builder, This Mac / This
    device, Mentions, Comments, Post width, Subspaces, Appearance, Drawer,
    Close menu after click, Media & downloads, File previews, Link previews,
    Security, Lopu) builds its rows as data (`useMentionRows()`,
    `useDrawerCloseRows()`, `useThisDeviceRows()`, `useLopuSettingRows()`
    with `useLopuDictationRows()` and so on, or inline in
    `SettingsContent.tsx`, returning `SettingsRowsSection` from
    `Settings/settingsRows.ts`). The native list draws them with
    `SettingRows`; the Builder page draws them with a keyed `ttEach` over
    `shell.settings.rows.<section>`. In each row, the label, hint and switch
    (`button role="switch"`, `settings.switch {section, id}`) are blocks.
    Another control (a select, the theme picker, Reset) fills the
    `settings-row-control` slot, and a row with no label (the media cache
    status, the passkeys list, the desktop node cards) fills `settings-row`,
    both keyed `<section>~<row>`. A row's `anchor` is its id in both layouts
    (`#view-reporting`).
    - Layout (`rows` on the item): `true` sets rows apart by the section's
      gap; `'packed'` stacks them with no gap (Privacy, Appearance, Drawer,
      Security, Lopu); `'dense'` is a heading row then compact rows with small
      switches, a `level: 1` row indented under the one before (Close menu
      after click; `.ttsp-dense*` in the template).
    - `title: true` (This Mac / This device): the title changes with the
      device, from `entry.title`; the Builder page reads
      `shell.settings.title.<item>`.
    - Pages saved before the rows: the section's own `settings-<item>` slot
      draws the whole native section (`SettingRowsSection`) for sections
      that were parts, and only the rows for those that were sections
      (`bodySlot`: their saved page draws the title around the slot). A part
      split into sections (`SETTINGS_SPLIT_PARTS`: `things` into Builder and
      This Mac) keeps its slot, drawing both sections whole.
    - Hooks run for every tab, so one that loads (the desktop node's status
      and the device list) takes `active` and loads only while its tab shows
      (`useLocalThingtimeNode(..., enabled)`).
    - To add a row, add it to the section's hook. To give another section
      rows, move its rows into a hook and set `rows` on its item. A hook
      shared with another surface can keep a render-prop wrapper over the
      rows (`LopuDictationSettings` for the voice controls).
  - **Data.** `shell.settings.*` (`ShellSettingsScope`): `tabs` (`id`,
    `label`, `href`), `has.<item>` (plus `signIn` and `adminOnly`),
    `line.<item>` (the hairline between two bare parts, from
    `settingsHairlines`), `summary.<item>`, `title.<item>` and
    `rows.<section>` (`ShellSettingsRow`: `key`, `label`, `hint`, `switch`,
    `checked`, `disabled`, `switchLabel`, `control`, `native`, `anchor`,
    `level`). The editor shows `EXAMPLE_SHELL_SETTINGS`, which turns every
    item on and gives each rows section one row of each kind (a dense list:
    a heading, a row and a row under it).
  - **Commands.** `settings.tab {id}` (a tab is an `a[href]`, so a modified
    click opens the category in a new tab), `settings.login` and
    `settings.switch {section, id}` (flips that row's switch unless it is
    disabled).
  - **Deep links.** Anchors (`lopu`, `lopu-credits`, `secure-vault`) are
    template ids; the hash handler opens the enclosing `details.ttsp-section`
    as it does `SettingsSection`. Drawer layouts read the account's layouts only
    when their section opens, in both layouts (`DrawerLayoutsBody`).
  - **Customise.** Settings → Appearance → **Customise settings in Builder**
    opens the Appearance page. The other categories are pages of the same app.
  - **Parity.** `settingsPageComponents.test.ts` checks the rules, commands,
    tab links, slot order, anchors, hairlines, example data, block expansion,
    the render policy and the row template; `settingsRows.test.ts` checks the
    row fields, the switch and key lookup.
- **Builder Messages page.** In Builder Thingtime (not the desktop app)
  `/messages` draws `schemas/thingtimeApp/messagesPageComponent.ts` (classes
  `ttm-`) around the native Messenger parts. `Messenger/MessengerPage.tsx` is
  the seam: it builds the Lopu-chats checkbox, the list and the conversation
  once, draws the native layout in the desktop app, and elsewhere loads
  `ShellPageHost` (`page="messages"`) lazily with the native layout as the
  Suspense fallback. The dialogs (new chat, new Space, Space settings, AI apps,
  chat details) stay outside the host, so they open the same in both layouts.
  - **Data.** `shell.messages.*` (`ShellMessagesScope`): `mode` (`slack` for
    Spaces, `messenger` for Chats), `show` (`list`, `conversation`: a phone
    shows one at a time; `chats` or `spaces` picks the list), `empty`
    (`visible`, `icon`, `text`), `chats` (`requests`, `rows` as `ShellChatRow`
    from `Messenger/chatRowFields.ts`, `empty`), `spaces` (`communities`,
    `community`, `sections` with their `channels`, `empty`, `dms`, from
    `Messenger/spaceRowFields.ts`) and `has.<part>` (`has.list` is the legacy
    whole list). The editor shows `EXAMPLE_SHELL_MESSAGES`, which turns every
    part and both lists on and has one row of each kind.
  - **Commands.** `messages.mode {mode}` (the Spaces / Chats switch, with
    `aria-pressed` on the current one), `messages.ai` (opens AI apps),
    `messages.new-group`, `messages.requests`, `messages.open {id}` (a Chats
    row, channel or direct message), and in Spaces `messages.community {id}`,
    `messages.section {id}` (fold), `messages.add-channel`, `messages.new-dm`,
    `messages.create-community` and `messages.join-community`.
  - **Slots.** `messages-lopu-toggle`, `messages-search` and
    `messages-search-results` (the people search; `useInboxSearch` in
    `Messenger/InboxSidebar.tsx` is shared with the native inbox),
    `messages-chat-photo` (a person's photo in a Chats row, keyed
    `<chat id>~1` or `~2`, so it keeps its crop), `messages-chat-badges` (the
    other person's badges after a direct message's name in Chats or Spaces,
    keyed by chat id, shown when the row has a `personId`), `messages-spaces-add` (＋),
    `messages-space-settings` (⚙️), `messages-section-menu` (an admin
    section's ⋯, keyed by section id) and `messages-conversation` (the open
    chat, requests or a Space's overview). The three menus are exported from
    `Messenger/SlackSidebar.tsx`, so both layouts draw the same one.
    `messages-list` (the whole native list) is a legacy slot in
    `LEGACY_ROW_SLOT_NAMES`, still filled for pages saved before the row
    templates.
    The column card, header, switch, ✦ AI button and empty message are
    editable blocks.
  - **Chats rows.** In Chats the list is blocks: the title, New group,
    Message requests with its count, the empty message, and a keyed `ttEach`
    over `chats.rows` drawing each conversation as one button
    (`messages.open`, `aria-current` on the open one) with its avatar (a
    ChatGPT, Claude or Lopu disc, one person, two overlapping in one grid
    cell, or an empty disc), name, time, preview, 🔕 and unread dot, each its
    own block.
  - **Spaces rows.** In Spaces the list is blocks too: the community switcher
    (a keyed `ttEach`, `aria-pressed` on the one on show), the community's
    name, each section (a keyed `ttEach` whose folding title sends
    `messages.section` and whose channels are a keyed `ttEach` inside it,
    shown while open), Add channel, the no-communities message with Create
    and Join, and the direct messages. The fold state lives in
    `MessengerPage` and the native sidebar reads it too.
  - **Block menus.** A block with `data-user-shell-menu="<name>"` opens the
    page's menu of that name (`menus` on `ShellPageHost`) for its
    `data-user-shell-key`: on right-click, a touch long-press (500 ms, a move
    over 10 px cancels it, and the press blocks a drag and drops the click it
    ends with), the context-menu key or Shift+F10. A keyboard-opened menu
    focuses its first item and gives focus back on close. `useBlockMenu`
    (`Shell/BlockMenu.tsx`) does this for any page and for the native rows,
    which use it too. A menu is a `BlockMenuSpec`: items drawn by the shared
    `ThingContextMenu` (`blockMenuModel`), or a native part drawn where the
    menu opened (`node`). A channel row uses `messages-channel`
    (`channelMenu`: Rename channel; none for an AI app's channel, so the
    browser's own menu shows).
  - **Note.** Authored CSS allows only `position: static | relative`, so the
    header is a three-column grid (switch centred, ✦ AI at the right edge).
  - **Parity.** `messagesPageComponent.test.ts` checks the rules, commands and
    their inputs, the pressed state, slots, example data, block expansion and
    the render policy.
- **Builder notifications page.** In Builder Thingtime (not the desktop app)
  `/notifications` draws `schemas/thingtimeApp/notificationsPageComponent.ts`
  (classes `ttnt-`) around the native controls and rows.
  `Notifications/NotificationsPage.tsx` is the seam: it builds the search box,
  the type menu and the two day fields once, draws the native layout in
  the desktop app, and elsewhere loads `ShellPageHost`
  (`page="notifications"`) lazily with the native layout as the Suspense
  fallback.
  - **Data.** `shell.notificationsPage.*` (`ShellNotificationsPageScope`;
    `shell.notifications` is the bell's own state): `signedIn`, `categories`
    (`id`, `label`, `title`, `active`), `allCategories`, `unreadOnly`,
    `filtered`, `summary`, `marking`, `allRead`, `busy`, `dimmed`, `loading`,
    `error`, `empty` (`visible`, `icon`, `title`, `text`), `rows`
    (`ShellNotificationRow`, from `Notifications/notificationRowFields.ts`),
    `more` (`visible`, `busy`) and `has.<part>`. The editor shows
    `EXAMPLE_SHELL_NOTIFICATIONS_PAGE`.
  - **Commands.** `notifications.category {category}` (All or a category
    chip), `notifications.unread`, `notifications.reset` (Reset filters and
    Clear filters), `notifications.read-all`, `notifications.retry`,
    `notifications.more` (Load older), `notifications.open {id}` (a row),
    `notifications.settings` and `notifications.login`.
  - **Slots.** `notifications-search`, `notifications-type`,
    `notifications-since`, `notifications-until`, and the keyed
    `notifications-row-badges` (the actor's badges, shown when the row has an
    `actorId`) and `notifications-row-body` (a rich-text body). The header, chips, Unread
    only, the summary, Mark all read, the error, loading and empty messages,
    Load older, the footnote and the signed-out card are editable blocks.
  - **Row template.** A keyed `ttEach` over `rows` draws each notification:
    one button (`notifications.open`) holding the avatar (Lopu's ring, a
    photo or a letter), the type emoji, the headline, the detail line, the
    test picture, the time, the category and Unread, each its own block.
    `notificationRowFields` fills both this and the native `NotificationRow`,
    so the two read the same values. A page saved before the template keeps
    its whole-row `notifications-row` slot (`LEGACY_ROW_SLOT_NAMES`), which
    still draws the native row.
  - **Busy buttons.** Like Chakra's `isLoading`, Mark all read and Load older
    keep their label's width and show a spinner over it: the button is an
    inline grid with the hidden label and the spinner in one cell, because
    authored CSS drops `position: absolute`.
  - **Parity.** `notificationsPageComponent.test.ts` checks the rules,
    commands and their inputs, the pressed and busy states, slots and the row
    key, example data, block expansion and the render policy.
- **Builder search page.** In Builder Thingtime (not the desktop app)
  `/search` draws `schemas/thingtimeApp/searchPageComponent.ts` (classes
  `ttse-`) around the native inputs and cards. `Search/SearchPage.tsx` is the
  seam: it builds the query box, the three menus, the schema finder, the
  filter rows and the subspace, person and result cards once, draws the
  native layout in the desktop app, and elsewhere loads `ShellPageHost`
  (`page="search"`) lazily with the native layout as the Suspense fallback.
  - **Data.** `shell.searchPage.*` (`ShellSearchPageScope`): `busy`,
    `filtersOn`, `schemasOpen`, `schemaSort` (`recent`, `popular`), `schemas`
    (`key`, `name`, `title`, `active`, `community`, `meta`), `schemasEmpty`,
    `schemasMore` (`visible`, `busy`), `refine` (`visible`, `name`, `author`),
    `total` (`visible`, `text`), `view` (`standard`, `data`), `subspaces` and
    `people` (`visible`, `rows`), `results` (ids), `empty` (`visible`, `text`),
    `more` (`visible`) and `has.<part>`. The editor shows
    `EXAMPLE_SHELL_SEARCH_PAGE`.
  - **Commands.** `search.submit`, `search.add-filter`, `search.schemas`
    (open or close the schema browser), `search.clear`, `search.schema-sort
    {sort}`, `search.schema {key}`, `search.schemas-more`,
    `search.open-schemas` (the `/schemas` link), `search.view {view}` and
    `search.more` (Load more). `search.open` stays the nav's search button.
  - **Slots.** `search-query` (wrapped in its own form, so Enter still
    searches), `search-mode`, `search-kind`, `search-sort`,
    `search-schema-find`, `search-filters` (the condition rows), and
    `search-subspace`, `search-person` and `search-result`, each repeated by a
    keyed `ttEach`. The query frame, the Search button, the filter buttons,
    the schema browser and its chips, the refine header, the result count,
    the Standard/Data switch, the section labels, the empty card and Load more
    are editable blocks.
  - **Colours.** The Search button and the picked schema use Chakra's fixed
    pink, like native Search's `colorScheme="pink"`; a `shortcut:` note in
    the component names `--tt-accent` for when native moves. Pressed pills
    hover and press with the theme's text colour, as Chakra's merged solid
    hover does natively.
  - **Parity.** `searchPageComponent.test.ts` checks the rules, commands and
    their inputs, the pressed and busy states, hover and press, the query
    icon, slots and the card keys, example data, block expansion and the
    render policy.
- **Builder schemas page.** In Builder Thingtime (not the desktop app)
  `/schemas` draws `schemas/thingtimeApp/schemasPageComponent.ts` (classes
  `ttsc-`) around the native query box, Schema builder and each card's live
  parts. `Schemas/SchemasBrowsePage.tsx` is the seam: it builds the query
  box, the Schema builder, the infinite-scroll marker and each card's live
  parts once, draws the native layout in native mode, and in Builder mode
  loads `ShellPageHost`
  (`page="schemas"`) lazily with the native layout as the Suspense fallback.
  The create-a-Thing dialog (`SchemaThingForm`) mounts once outside both
  layouts. `/schemas/:key`, `/docs/schemas` and the Schema builder itself
  keep their native pages.
  - **Data.** `shell.schemasPage.*` (`ShellSchemasPageScope`): `signedIn`
    (the Show pills), `busy` (Search's spinner), `loading` (Load more's
    spinner), `view` (`name`, `feed`, `grid`, `columns`), `sort` (`newest`,
    `popular`, `oldest`), `show` (`all`, `mine`, `library`), `creating`,
    `count` (the count line), `cards` (`ShellSchemasCard`, below), `empty`
    (`visible`, `text`), `more` (`visible`) and `has.<part>`. The column
    and the card list read `data-user-view="{shell.schemasPage.view.name}"`,
    so the feed is 760px wide and the grid and columns 1180px, and the one
    card list lays itself out as a column, a grid or newspaper columns. The
    editor shows `EXAMPLE_SHELL_SCHEMAS_PAGE` (a community fork with every
    row, and a platform schema made through its own route, with Docs).
  - **Card rows.** Each card is a row template (`ttEach` over
    `shell.schemasPage.cards`, keyed by `id`). `Schemas/schemaCardFields.ts`
    turns a card source and its own state into the fields both the native
    card and the template draw: `id`, `title`, `href`, `origin`,
    `platform`, `uses`, `forked`, `author`, `authorDetail`, `time`,
    `description`, `inherits[]`, `fields[]` (the first 8 until opened),
    `fieldsMore`, `creatable`, `create` (`via`, `thingtime`, `target`,
    `crystal`), `adds[]`, `community`, `searchable` and `docsHref`. A card's
    own state (`SchemaCardUi`: the opened field list and the emoji picker)
    lives in the page per card key, so switching the interface keeps it;
    untouched cards share `INITIAL_SCHEMA_CARD_UI`. Card sources are made
    once per entry, and the live parts are memoized, so a change in one
    card does not re-render the others.
  - **Long list.** All the cards are drawn, a step at a time. The feed is a
    plain block with margins: a flex column measured every card again at each
    step. `KeepHeight` (`SchemasBrowsePage.tsx`) keeps the last height for
    this tab (`tt-schemas-height` in session storage) until the rows fill it,
    so a reload or a step back lands where the viewer was.
  - **Commands.** `schemas.submit`, `schemas.view {view}`, `schemas.sort
    {sort}`, `schemas.show {show}` (ignored signed out), `schemas.create`
    (open or close the Schema builder), `schemas.docs` (the Reference docs
    link, a client-side navigation) and `schemas.more` (Load more). On a
    card, each `{id}` checked against the cards on the page
    (`commandCard`): `schemas.open` (the title link and the card's top
    part, like native's linked region), `schemas.fields` ("+N more" and
    "show less"), `schemas.create-thing` (not the root Thing schema) and
    `schemas.search-things` (only a schema with fields). Docs is a plain
    link.
  - **Slots.** `schemas-query` (wrapped in its own form, so Enter still
    searches), `schemas-builder` (while open), `schemas-sentinel` (the
    infinite-scroll marker; the page observes whichever layout's marker is
    mounted, and the marker and **Load more** take the next page through the
    shared `claimNextPage` from `hooks/useLoadMoreSentinel.ts`), and per card, keyed by `data-user-shell-key`:
    `schemas-card-sample` (the live sample render),
    `schemas-card-reactions` (the pills and "+ react" with its emoji
    picker, community schemas), `schemas-card-library` (Add to library)
    and `schemas-card-fork` (Fork, into the Schema builder). The whole-card
    `schemas-card` slot is in `LEGACY_ROW_SLOT_NAMES`, filled only for
    Builder pages saved before the row template. The title, intro,
    Reference docs, the query frame, Search, the view/sort/show labels and
    pills, Create a Schema, the count line, the card list, every card
    field, Create a thing, Search things, Docs, the empty card and Load
    more are editable blocks.
  - **Colours.** Search and Create a Schema use Chakra's fixed pink, like
    native `colorScheme="pink"`; a `shortcut:` note names `--tt-accent`.
  - **Parity.** `schemasPageComponent.test.ts` checks the rules, commands and
    their inputs (each card command names its card), the pressed, expanded
    and busy states, the view width, slots and the card keys, the card
    template's fields and keyed lists, example data, editable text, block
    expansion and the render policy; `schemaCardFields.test.ts` checks the
    card fields for community, platform and root schemas.
- **Builder Components page.** In Builder Thingtime (not the desktop app)
  `/components` draws `schemas/thingtimeApp/componentsPageComponent.ts`
  (classes `ttco-`) around the native query box and cards.
  `ComponentsLibrary/ComponentsBrowsePage.tsx` is the seam: it builds the
  query box, the catalog importer, the scroll sentinel and each card once,
  draws the native layout in the desktop app, and elsewhere loads
  `ShellPageHost` (`page="components"`, page key `thingtime-components`)
  lazily with the native layout as the Suspense fallback. Only `/components`
  is rebuilt; `/components/:key` and its docs stay native.
  - **Data.** `shell.componentsPage.*` (`ShellComponentsPageScope`): `busy`
    (first page loading), `moreBusy`, `signedIn`, `view` (`grid`, `feed`,
    `columns`, `name`), `sort` (`newest`, `popular`, `oldest`), `scope`
    (`all`, `mine`, `library`), `lib` (one flag per library filter), `count`
    (the count line), `cards` (`ShellComponentsCard`, from
    `ComponentsLibrary/componentCardFields.ts`: `id` (the family key),
    `title`, `href`, `docsHref`, `library`, `origin`, `category`, `version`
    and `versions` (numbers; 0 hides the badge), `author`, `authorDetail`,
    `time`, `description`, `designs` (`visible`, `count`, `items` with
    `card`, `id`, `label`, `active`), `reactions` (`card`, `token`, `count`,
    `mine`), `tags` (`tag`, `attribution`), `saved` and `versionOpen`),
    `empty` (`visible` plus one flag per message), `more` (`visible`) and
    `has.<part>`. The editor shows `EXAMPLE_SHELL_COMPONENTS_PAGE`.
  - **Commands.** `components.submit`, `components.schemas` (the 💎 Schemas
    button), `components.lib {lib}`, `components.view {view}`,
    `components.sort {sort}`, `components.scope {scope}` (needs an account),
    `components.more` (Load more), and on a card (`id` is its family key)
    `components.design {id, design}` (one of the card's designs),
    `components.react {id, token}` (a reaction the card shows),
    `components.library {id}` (Add to library / In my library) and
    `components.version {id}` (open or close the save panel). Each handler
    checks its input against the native option lists or the cards on the
    page, and ignores anything else.
  - **Slots.** `components-importer` (administrators only),
    `components-query` (wrapped in its own form, so Enter still searches),
    `components-sentinel` (infinite scroll; the native page keeps the
    sentinel element in state so the observer follows it into the Builder
    page, and checks entries with the shared `sentinelShouldLoadMore` and
    `claimNextPage` from `hooks/useLoadMoreSentinel.ts`), and on each card,
    keyed by its family key, `components-card-preview` (the live preview and
    its stretched open-link), `components-card-editor` (the Args and Schema
    expanders and what they open), `components-card-react` (the "+ react"
    emoji picker) and `components-card-save` (version name, audience and Save
    to my Things). The header, the Schemas button, the search field and
    Search button, each library, view, sort and show pill, the count line,
    the card list, the three empty messages and Load more are editable
    blocks.
  - **Card row template.** A keyed `ttEach` over `cards` draws each card: the
    title link, the library, origin, version and saved-versions badges,
    author and time, the description, the designs click-through, the
    reaction pills, the tags, Add to library, Save version and Docs, each its
    own block, around the four native slots. `componentCardFields` fills both
    this and the native `ComponentCard`. Each card's own state (the shown
    design, arg values, Args and Schema open, the save panel and its fields,
    the picker) lives in `ComponentsBrowsePage` per card key
    (`ComponentCardUi`), so the native card, the template and its slots share
    it and switching the interface keeps it. A page saved before the
    template keeps its whole-card `components-card` slot
    (`LEGACY_ROW_SLOT_NAMES`), which still draws the native card.
  - **Card list.** One block for every view: `data-user-view` on the column
    and the list picks the layout (grid `repeat(auto-fill, minmax(340px,
    1fr))`, feed column, or 1/2/3 newspaper columns at Chakra's md and xl), so
    the feed's narrower column and every layout are restyled in one place.
    In columns each card is a block with `break-inside: avoid`.
  - **Parity.** `componentsPageComponent.test.ts` checks the rules, commands
    and their inputs, the library labels against `COMPONENT_LIBRARY_LABELS`,
    the pressed and busy states, pill hover and press, the view layouts,
    slots and the card key, the card row template (every field drawn, each
    card control sending its own card id, the save slot only when open),
    example data, block expansion, the query icon and the render policy.
    `componentCardFields.test.ts` checks the fields, links, byline, designs,
    reactions, tag order and `commandCard`.
- **Builder Lopu page.** In Builder Thingtime (not the desktop app) `/lopu`
  and `/lopu/:chatId` draw `schemas/thingtimeApp/lopuPageComponent.ts`
  (classes `ttlp-`) around the native conversations list and chat.
  `Lopu/LopuPage.tsx` is the seam: it builds the conversations list, the chat
  surface and the phone's conversations sheet once, draws the native layout in
  the desktop app and in voice mode (`/lopu/voice` stays native), and in Builder
  chat mode loads `ShellPageHost` (`page="lopu"`) lazily with the native
  layout as the Suspense fallback. The sheet is a dialog outside the page.
  - **Data.** `shell.lopuPage.*` (`ShellLopuPageScope`; `shell.lopu` is the
    navbar's Lopu button): `signedIn`, `status` (the model/verification
    line), `chatHref`, `voiceHref`, `sidebarOpen` and `has.<part>`. The phone
    layout follows `shell.mobile`, the native page's breakpoint. The editor
    shows `EXAMPLE_SHELL_LOPU_PAGE`.
  - **Commands.** `lopu.mode {mode}` (Chat and Voice, links with their
    hrefs), `lopu.sidebar` (show or hide the conversations column),
    `lopu.conversations` (the phone's conversations sheet), `lopu.login` and
    `lopu.register`. `lopu.toggle` stays the navbar's button.
  - **Slots.** `lopu-conversations` (desktop, while the column is open) and
    `lopu-chat` (thread, composer, model and attachment pickers, streaming).
    The eyebrow, title, status, the 🦄 avatar (ring and disc), Chat | Voice,
    the toggles, the phone header, the column frames and the signed-out
    welcome (each of its five lines, Sign in, Create an account) are editable
    blocks.
  - **Keyboard.** The native page passes the visual viewport to the phone
    layout as `--tt-lopu-page-height` and `--tt-lopu-page-bottom`, so the
    composer stays above an open keyboard; the template falls back to `100dvh`.
  - **Parity.** `lopuPageComponent.test.ts` checks the rules, commands and
    their inputs, Chat's `aria-current`, the toggle's label and pressed
    state, slots, example data, editable text, block expansion and the render
    policy.
- **Builder passwords page.** In Builder Thingtime (not the desktop app)
  `/passwords` draws `schemas/thingtimeApp/passwordsPageComponent.ts` (classes
  `ttpw-`, page key `thingtime-passwords`) around the password manager's
  native parts. `Passwords/PasswordManager.tsx` (`PasswordManagerScope`) is the
  seam: it builds each region once, draws the native layout in the desktop
  app, and elsewhere loads `ShellPageHost` (`page="passwords"`) lazily with
  the native layout as the Suspense fallback. The dialogs (new vault, vault
  settings, import and export) mount once outside both layouts. The page for
  a signed-out or temporary person stays native.
  - **It arranges, it does not copy.** Every region is already a set of
    editable layouts (`Settings/SettingsDocumentHost.tsx`), and people may
    have changed theirs. So the page only places the regions. To change what
    a region looks like, change its own layout.
  - **Data: layout state only.** `shell.passwords.*` (`ShellPasswordsScope`,
    built by `passwordsPageScope`): `unconfigured` (the server has no
    encryption key), `error` (the error text), `view` (`rail`, `entry` or
    `list`) and `has.<part>`. Any Component on the page can read this scope,
    so an entry, a draft, a username, a vault name or id, the search text and
    an import preview must never be added to it. `shellPasswordsScope.test.ts`
    fails if one is. `shellPageMemory.ts` never remembers this page, so the
    Builder canvas always shows `EXAMPLE_SHELL_PASSWORDS`.
  - **No commands.** The parts carry their own controls.
  - **Slots.** `passwords-toolbar`, `passwords-setup` (an authenticator setup
    from the native app), `passwords-verification`, `passwords-passkey`,
    `passwords-vaults`, `passwords-vault-header`, `passwords-filters`,
    `passwords-list`, `passwords-status` and `passwords-editor` (the open
    entry). The two notices, the columns and the open entry's card are
    editable blocks.
  - **Each slot appears once and never moves.** React mounts a portal again
    when its container changes, which would drop text a person has not saved.
    The columns change through `data-user-view="{shell.passwords.view}"` and
    CSS. Do not put a slot in two `ttIf` branches here.
  - **Focus and sticky.** The open entry mounts a moment after it opens, so
    `OpenedEntryFocus` sits inside the editor and moves focus once for each
    opened entry. The vault rail's `position: sticky` stays on the native
    `aside`, because page styles refuse `position`; its column stretches to
    the full row. The rail does not stick today in either layout:
    `mainFlexRoot` (`Layout/Main.tsx`) has `overflow: hidden`.
  - **Parity.** `passwordsPageComponent.test.ts` checks the rules, that no
    rule reaches a native part, that the page holds no command, the slots,
    example data, editable text, block expansion and the render policy.
- **Builder docs home.** In Builder Thingtime (not the desktop app) `/docs`
  draws `schemas/thingtimeApp/docsPageComponent.ts` (classes `ttdo-`, page key
  `thingtime-docs`). `routes/docs/index.tsx` is the seam: it draws
  `NativeDocsIndex` in the desktop app, and elsewhere loads `ShellPageHost`
  (`page="docs"`) lazily with that native layout as the Suspense fallback.
  `DocsLayout.tsx` (the docs navigation, the docs search and the phone bar) and
  every other docs page stay native. Signed-out visitors get the built-in page.
  - **All blocks.** The header, the six topic cards, the Reference map's seven
    rows and "On this page" are ordinary blocks. Each card and row is written
    out, not repeated from a list, so each is edited on its own. The page has
    no slots and no commands: every control is a link.
  - **Data.** `shell.docs` (`ShellDocsScope`): `endpoints`, `schemas`,
    `mockups`, `designSystem` and `concepts`, the live counts in the Reference
    map. The route reads the registries and passes the numbers in, because the
    registries are heavy and the shell modules must not load them. The Builder
    canvas shows `EXAMPLE_SHELL_DOCS`; the page is not remembered.
  - **Anchors.** The card ids (`api-reference`, `design-system` and the rest)
    are on the cards, so `/docs#design-system` works. "On this page" links are
    written `/docs#<id>`, not `#<id>`: `ComponentLink` follows a plain `#<id>`
    without a history entry, so Back would leave the docs home. Each card has
    `scroll-margin-top` of the navbar clearance plus 16px (`.ttdo-card`, and
    the native grid's `sx`), so a link's card stops below the navbar.
  - **"On this page" does not stick.** The native one does not either, because
    `DocsLayout.tsx` and `mainFlexRoot` (`Layout/Main.tsx`) clip their
    overflow. The native `top: 96px` still moves it down by 96px, so the
    Builder page has 96px of padding there.
  - **Copy lives in two files.** Change the native page and the Component
    together. `docsPageComponent.test.ts` fails when a text, link or card id
    differs. It also checks the rules, the counts ("entry" or "entries"),
    block expansion and the render policy.
- **Reordering a templated list (`ttReorder`).** Template schema 1.11.0. On an
  element that holds one keyed `ttEach`, `ttReorder: { action, inputs?, handle? }`
  lets a visitor hold and drag a row; the drop runs `action` once with `ids`,
  `id`, `from` and `to`. `Kinds/TemplateReorder.tsx` draws it;
  `Nav/Drawer/ReorderableList.tsx` exports the shared `useHoldReorder` that the
  native drawer lists use too. It is inert in Builder Edit and preview.
  `componentTemplate.ts` resolves the spec, `templateBlocks.ts` keeps it when a
  Component is expanded into blocks, and `sharedCompositionCore.ts` /
  `forkCompositionCore.ts` treat its Action as a stored dependency when a page
  is shared or copied. Tests: `Builder/templateReorder.test.ts`.
- **Dragging an element between sizes (`ttSnap`).** `ttSnap: { edge, at,
  handle?, disabled?, stops: [{ name, size, run }] }` on a sheet or drawer.
  `componentTemplate.ts` checks the spec (`isSnapSpec`, `$ui` steps only) and
  resolves it to the inert `data-tt-snap`; `Kinds/TemplateSnap.tsx` moves the
  element with a transform and no React state; `templateBlocks.ts` keeps it on
  an expanded block. It holds no Action, so sharing and copying need nothing.
  Tests: `Builder/templateSnap.test.ts` and `test:builder-snap:browser`.
- **A list that keeps its place (`data-tt-keep-scroll`).** A name on a
  scrolling template node or element block. `Kinds/keepScroll.ts` holds one
  position for each viewer, page and name in a module map (no page state, no
  storage) and puts it back when the element is drawn again; `useKeptScroll` in
  `Kinds/HtmlThingRenderer.tsx` attaches it on live pages only, and
  `Kinds/reveal.ts` ends a restore when an explicit scroll wins. The name is in
  `ALLOWED_PROPS`, so the Builder inspector offers it. Tests:
  `Builder/keepScroll.test.ts` and `test:builder-keep-scroll:browser`.
- **`$ui` on a link.** An `a[href]` with a `$ui` action runs the action on a
  plain click or Enter; a modified or middle click follows the `href`
  (`Actions/useTtActionClicks.tsx`, `linkOpensNatively` in `localUiAction.ts`).
- **Element presets.** `Builder/elementPresets.ts` is the palette's list of
  plain HTML elements. Column, Row and Grid are `div` presets with the layout
  in their CSS; `blockLayout` in `webpageBlocks.ts` reads both that form and
  older `container` blocks. Add a preset there, not a new block type.
- **Program editing is Builder chrome.** `webPlatform/programEditors.ts` and
  `Builder/ReusableProgramEditors.tsx` show the Web Platform program editor in
  the inspector for the selected Component; `WebPlatformSurface.tsx` draws no
  editing control on a live page. Keep editing affordances out of Component
  output.
- Tests: `test:schemas` (`schemas/thingtimeApp/*.test.ts`: every style rule
  compiles in full, every classic command is offered, each template expands
  into blocks that pass the page validator), `test:nav` (`Shell/*.test.ts`,
  `Nav/navVariant.test.ts`), `test:webpages` (`Builder/elementPresets.test.ts`)
  and `test:web-platform` (`programEditors.test.ts`). Manual checks: "Thingtime
  Builder app, Builder navigation and element presets" in `TESTING.md`.

## Shared navigation and Builder controls

`Nav/Nav.tsx` shares Back and Forward with the Electron titlebar. The
web navbar adds Refresh and exposes all three in standalone browsers and the
iOS app’s selected URL view.
Back and Forward traverse the current tab history and Refresh reloads the
current document. See the shared page shell checklist in `TESTING.md`.

Builder-authored Things carry the composable `builder-thing` schema in the
existing `thingtime` array. Shared Builder classification also recognizes legacy
canonical Builder kinds and app folders. Owner opening is separate from the
canonical permalink: webpages use `/builder?page=<id>`, other authored Things
open their own page with the Thing data editor (`/thing/<id>?edit=data`;
`/builder?thing=<id>` redirects there), and app folders use Builder folder
navigation. The
shared Thing menus expose **Open in Builder** and supported **Open live page**
destinations while Copy link/Share retain view links. See the Builder Thing
navigation checklist in `TESTING.md` for ownership, legacy data and mobile menus.
`node remix/scripts/builder-thing-navigation-acceptance.mjs` exercises the real
API with disposable accounts, replica data and browser profiles. Build the Nitro
node server first, supply `BUILDER_NAVIGATION_EVIDENCE_DIR`, and select an installed
browser with `PLAYWRIGHT_MODULE` and `CHROMIUM_EXECUTABLE`; `THINGTIME_TEST_MONGOD`
overrides the local Mongo binary. Ports 19651–19654 must be free. The runner
starts its own Vite shell and removes its test processes and private fixtures.

Agent browsers are linked from Lopu's drawer group to `/agent-browsers` and
`/agent-browsers/:taskId`. `AgentTasks/AgentNetworkSettings.tsx` shares the device
default and task checkbox controls; `AgentBrowserViewer.tsx` observes or controls
the current claim. The task board and detail pages come from the editable
`schemas/appSuites/agentTasks.ts` suite, using normal Things and Actions for
tasks, todos and progress. See [the runtime contract](../agent-browsers.md) and
the Agent browsers section of `TESTING.md` for real data, responsive layout and
live-viewer acceptance. Device-only operations use the trusted desktop bridge.

Owned Things inherit `history` from `THING_ACTIONS`. `TimelineHost` opens the
same History modal from Things, persisted entity menus and Builder definitions;
`TimelineLibrary` renders the managed Timeline folder through PageShell.
`TimelineVersionActions` previews restores/merges and presents conflict choices.
`TimelineMessages` renders note/Lopu/system bubbles in every look and the
Message tab composer (add note, Ask Lopu, remove) over `connection.notes`.
`TimelineBranches` creates named alternatives from a selected version, pulls heads,
loads an exact version and pushes a selection with a durable command queue. A
refused push stays visible on that branch; it does not turn healthy History reads
into an error. Unknown outcomes retain the original request identity.
Draft recovery uses the account-scoped `TimelineProvider` queue independently
of an open modal. See [contract and acceptance](../unified-timeline.md).
On the Mac app, `/history` also renders `MacFileHistory` ("Files on this Mac"):
Commander's on-device file record history, read newest first through the
`thingtime-desktop:file-history` bridge (`electron/lib/commander-file-history.cjs`,
which runs Commander's indexer with `serve --reader`). Nothing is uploaded;
row text comes from `macFileHistoryText.ts`. The same history is the first
Timeline source: the Mac app publishes a registry of sources
(`electron/lib/timeline-sources.cjs`, `thingtime-desktop:timeline-sources`),
History discovers them (`desktopTimelineSources.ts`) and merges their events
about device-stored Things (`store: "device:<id>"`, `remix/app/timeline/sources.ts`,
`useTimelineSources.ts`) into every look. Selecting one opens
`DeviceThingDetail.tsx` (path, size, This Thing's history, Reveal in Finder,
Open in Commander, notes and names kept on the Mac). Each source has its own
toolbar switch (`hide=`); **Source → This device** shows only them.

The compact Commander trigger opens shortcuts, recents, remote search and
commands in one surface. Builder page/component menus share `BuilderThingMenu`;
ordinary public page views do not expose floating editor controls. Admin remains
immediately below Dev and restricted to administrators. `NativeControlsEnabled`
also gates service-workspace rendering: inert catalog/preview panes cannot mount
workspace loaders, while interactive shared pages retain authorized staff access.

## House rules

`Kinds/HtmlTemplateField.tsx` keeps data-authored input, textarea and select
defaults in sync when asynchronous results arrive. It preserves visitor edits
when the current value differs from the previous default. Its opt-in browser
regression covers initial/changed defaults and dirty fields; the Web standards
browser acceptance also checks reload and repeated search through the renderer.

- Optimistic rendering: never flash a spinner when prior or cached state
  exists; paint the last-known value and reconcile.
- Every new user-facing feature gets a sensible settings surface when there is
  a real choice; popup and dedicated Settings views share category behaviour.
- Configurable images/files use the shared upload-first pattern (upload picker
  + "Use URL instead").
- Lopu has no gender; use **it**.

## Tests

- `pnpm --dir remix run test:webpages` covers block mutations and structure
  projections. `node remix/scripts/builder-nesting-acceptance.mjs` exercises
  repeated nested insertion, directional menus, ancestry, structure selection,
  save/readback/reload and responsive layouts against a disposable real API and
  replica set. It owns its browser profile, database, ports and cleanup.

- `node remix/scripts/run-select-theme-browser.mjs` builds the real shared theme
  and Character selector in a network-isolated browser fixture. Set
  `TT_QA_IMAGE` to an installed isolated runtime and `TT_QA_SECCOMP` to its
  Chromium sandbox profile, as required by the runner. It checks desktop/mobile,
  light/dark themes, native options, keyboard focus and selection, overflow,
  and real Theme Studio editing/save/reload against synthetic HTTP;
  it does not perform live-account or CI-provider mutations.

- `scripts/lopu-popovers.browser.html` mounts the real floating host, full page,
  or embedded chat with synthetic HTTP/preferences. It checks popup hit testing,
  model/list selection and scrolling, setting persistence, repeat taps, Escape
  and outside dismissal. Lopu popovers set `rootProps.zIndex` on Chakra’s
  positioner, using `DRAWER_POPUP_Z`; child content alone cannot escape a lower
  stacking context.

- Lopu network inspector: `Lopu/lopuHttpTraceCore.ts` (pure capture, masking,
  Short/Full text), `lopuHttpTrace.ts` (per-turn page store, direct-stream tee)
  and `LopuNetworkInspector.tsx` (the ⓘ and its popover). `aiTaskTransport.ts`
  emits `http` frames only for an `AiTaskRequest` with `trace`; `lopuChatStore`
  begins/ends/drops traces with the turn. The open panel lives in a module store
  so it survives the ⓘ moving from "Thinking…" to the meta line; closed panels
  ignore pointers (Chakra's mid-animation close leaves `visibility: visible`).
  Coverage: `lopuHttpTrace.test.ts` and
  `npm --prefix remix run test:lopu-network-inspector:browser`.
- `scripts/lopu-dictation.browser.html` exercises the real Lopu voice surface
  with synthetic speech/HTTP: live composer revisions, stop/resume, edits,
  mode switches, stale callbacks, recognition failure and rejected-send recovery.
  `composerDictation.test.ts` covers draft merging and the shared input limit.
  `dictationSilence.ts` owns a logical recording's configurable five-second send
  window and ten-second Hear me out reminder, surviving native recognizer
  restarts. Desktop speech bridge 1.1.0 uses continuous native capture for the
  composer while retaining the legacy/private-page utterance boundary.
  `LopuDictationSettings` shares controls across Settings → Lopu and
  the voice gear; chat settings exposes the same Hear me out preference.
  Timers submit the current composer draft through `externalSubmitDraftRef`,
  never cached recognition text. Stop/edit/owner/chat/mode changes cancel them.
  Hear me out uses Mac/browser device dictation; native iOS recording refuses
  this mode instead of silently auto-sending. Dedicated Transcribe/Direct voice
  retain their flows while it is off.
- `npm --prefix remix run test:nav`, `test:lopu-ui`, `test:things` (menu
  models), `test:feed` (card contracts). Menu/layout behaviour is verified in a
  live browser at desktop and 375 px widths (`TESTING.md` "Shared page shell",
  "Things page", attachment/media sections).

## Compact file browser

`FilesystemThingsBrowser` reuses Things views, `ThingActionMenuButton` and
`ThingContextMenu` for file/folder actions. The optional `compact`, `itemHref`,
`itemMenuFor` and `menuZIndex` view handlers support narrow drawers and the
expanded transfer dialog without changing the ordinary library defaults.
Popup menus use the shared transfer layer constants; keyboard copy/cut/paste
only intercepts events inside the browser and leaves editable inputs alone.


## Native mobile device setup

`components/Devices/MobileDeviceSetupCard.tsx` is shared by Things and Things
settings. `mobileDeviceBridge.ts` negotiates the explicit native capability and
fences responses by request, account and origin. iOS implements the bounded
bridge in `iOS/Thingtime/Devices/`; Android uses `android/app/src/main/java/com/thingtime/mobile/`. Native credentials never reach the renderer.
Run `test:devices` and the opt-in iOS/Android mobile-device acceptance scripts. See
[full mobile and sync scope](../mobile-file-sync.md).
## Incoming mail

See [incoming-mail.md](incoming-mail.md) for Email settings, IMAP/POP3, private cloud storage, the paired local connector, offline reading and proxy inbox views.

## Settings sections

`SettingsSection.tsx` is the shared, initially collapsed disclosure card for
personal settings (page and popup) and admin configuration. It keeps children
mounted, exposes a title/description/summary, and opens enclosing cards for
fragment links. `SettingRow` gives labels a readable wrapping basis before
controls move to the next line. Admin categories live in `adminRoutesCore.ts`:
AI Providers, Lopu, Platform, and Access & limits replace System; legacy System
links resolve to AI Providers or to Lopu for Lopu anchors. Each personal
settings category's items and their order come from
`Settings/settingsPageItems.ts`, shared by the native layout and the Builder
settings pages. Browser regression:
`/scripts/settings-sections.browser.html`; route coverage: `test:admin-integrations`.

## Native Commander controls

`Commander/hosts/macos/Sources/Commander/Windows/LauncherPanelController.swift`
owns the launcher's native edge/corner resize gesture. Passive cursor and tracking
events must preserve that gesture; release, deliberate input and lifecycle changes
end it. `CommanderLauncherContentView.swift` places eight native resize handles
above WebKit; their bounded, minimally painted regions keep the transparent outer half in WindowServer's
input surface as well as AppKit hit testing. Separate always-active movement tracking supports non-key pinned
panels; panel motion dispatch selects the existing native handle cursor without rebuilding region geometry.
Central content retains WebKit cursors, and disabling custom resizing hides both input and painted handles.
`CommanderWebView.swift` supplies anchored frame geometry. Regression coverage is
in `CommanderWebViewTests.swift`, with native hover/drag acceptance in
`Commander/docs/TESTING.md`.

The native launcher emits reopen and command shortcut events into its retained
web view. `useCommander.ts` gives each command view opening a fresh session;
`App.tsx` uses it to mount a new `EmojiPicker` with a blank search while retaining
locally saved preferences. `useCommander.test.tsx` covers a same-batch reopen.

The desktop launcher gear reuses `builtin:settings` / `open-settings` in
`Commander/apps/desktop-ui/src/components/Launcher.tsx`. `ProcessesPanel.tsx`
and `processModel.ts` share sorting, averaging, filters and local view preferences
between Activity and `ProcessesWindow.tsx`. `useSystemMetrics.ts` polls the native
bridge without overlapping requests. `SystemMetricsService` and
`ProcessUsageHistory` share sampled history across native windows, with stable
process identities and explicit coverage. `CommanderUtilityWindow` implements
maximize/restore; `SettingsWindowController` hosts Settings and Processes, and the
native bridge applies Keep above only to the requesting utility window. Checks:
Commander TypeScript/Vitest and Swift tests, plus TESTING.md's native launcher
checklist on the installed signed app.

## Editable private settings

`Settings/SettingsDocumentHost.tsx` composes the ordinary Builder drawer/chrome
with authored `WebpageBlock[]`. Account layouts use private keyed webpages through
`settingsDocument.client.ts` and existing Things revision fences. Device recovery
uses the same document format with origin/authority scoped local storage and Web
Locks. Neither adapter captures form DOM or runtime credential state.

`desktopSettingsDocuments.ts` defines the runtime, endpoint and previous-workspace
recovery controls as editable intrinsic blocks. `useDesktopSettingsAdapter.ts`
provides public bindings and a bounded transient native-operation map. Sensitive
hosts reject external sources, native/component blocks and persisted password/file
values before rendering; normal Builder insertion and source editing follow the
same restrictions. Scope changes abort transient controls and fence late results.

## Password manager navigation

`Nav/Drawer/drawerMenu.tsx` exposes an authenticated Password manager entry for
`/passwords` and `/settings/passwords`. The shared `Settings/settingsTabs.ts`
category supports full-page/popup navigation, reload and the legacy
`#password-manager` anchor. `PasswordManagerSettings.tsx` composes an editable
settings document with `PasswordPasskeySetup`; its explicit Thingtime sign-in
passkeys link targets `/settings/security#account-passkeys`. Browser approval at
`/passwords/provider` uses the same safe editable-document and transient-control
hosts; passwords and signing keys never enter layout blocks. Check keyboard,
Back, nested Builder selection, narrow/mobile widths and full-page scroll in the
real browser. See [password manager](../password-manager.md#browser-passkeys-and-settings).


## Automatic page titles and social previews

`app/utils/pageTitle.ts` and the server's shared social resolver use
`automaticRoutePreview.ts`. `scripts/generate-route-previews.mjs` discovers the
real eager/lazy/nested/index route tree from `app/routes.tsx` without importing
pages. Vite watches route/module changes; Vite and Nitro builds regenerate the
portable `automaticRoutePreviews.generated.json`. New ordinary routes receive
safe pattern-derived copy and a branded image automatically. Parameter values,
queries/fragments and wildcard/unknown paths do not supply metadata text.

Optional literal `socialPreview` exports customize display copy/card variant;
`pageTitle` is the document-title label, independent of the share headline.
No backend page-metadata registry is maintained. For saved `/p/:id` and `/t/:id`
pages, supported anonymous public headings/prose/managed images supply defaults;
existing saved `name`/`description` fields override them. The extractor does not
execute Actions, sources or client JavaScript, infer private bindings, or expose
system `siteRoute` layouts. Access/indexability and attachment ACLs remain in
the canonical server paths. Run `test:social-previews`; see
[the metadata contract](../seo-social-metadata.md) and TESTING's social-unfurl
checklist. Live rendered/crawler acceptance remains a separate check.

### Customised link previews

`Sharing/SharePreviewHost.tsx` supplies the shared modal opened by the canonical
`share-preview` Thing verb, Things library menus, profile links and generated
invite links. `sharePreviewBlocks.ts` is an individually editable settings
layout with repeated theme/layout choice templates; `TransientBlockHost` binds
only public metadata and ephemeral presentation/copy actions. Themes and layout
travel as `previewTheme`/`previewLayout` on the copied destination. Existing
navigation/access parameters remain intact; anonymous metadata lookups exclude
unrelated queries and fragments and require `api.social-previews` 1.2.0.
The live card loads the server's actual `/social-card` PNG and retains its
previous image during refresh. Account, data-plane, route and request changes
fence responses and close obsolete dialogs. Run `test:things` for menu, link and
editable-document contracts, then browser acceptance for desktop/mobile,
selection, copy, error/retry, save/reload and nested Builder edits.

## URL names

`url-name` is a Thing verb for the owner of one Thing. Every menu calls
`openUrlNames` in `Sharing/urlNames.client.ts`, and `Sharing/UrlNamesHost.tsx`
(the `url-names` region of the app layout) shows the one dialog. The Builder's
page settings show the same `Sharing/UrlNameControl.tsx` inline.
`Sharing/useThingAddress.ts` reads the reference of `/p`, `/t` and `/thing`, and
changes the owner's address bar to `<username>/<name>` without reading the Thing
again. Read a pasted or saved link with `parseThingAddress` (`urlNameRules.ts`),
never with a new pattern. Tests:
`test:url-names` and `test:url-name-address:browser` (the new address is not a
navigation, so page state and a running setup stay). See [URL names](../url-names.md).

## Don't show again

Every toast, bell row and `/notifications` row offers "Don't show again" to a
signed-in viewer. `schemas/notificationMutes.ts` is the one place that says what a
message is (`noticeIdentity` for a toast, `notificationIdentity` for a saved
notification) and whether a mute covers it (`isMuted`); the browser and the server
both use it. A press dispatches `dontShowAgain`
(`Notifications/notificationMutes.client.ts`). `Notifications/NoticeMuteHost.tsx`
(the `notice-mutes` region of the app layout) turns a message from the app off at
once with Undo, and asks with tick boxes for one from a person
(`noticeMuteCopy.ts`). The list is in the synchronous cache per account and origin,
so `useLopu` checks it when a message fires; a hidden one is still saved to history.
Settings → Notifications → **Turned off** is `Settings/TurnedOffNotifications.tsx`.
Pass `type: 'toast:<name>'` to `lopu()` when the title holds a name or other changing
words. A Builder notifications row reads `canTurnOff` and `turnedOff`, and runs the
shell command `notifications.turn-off`. Tests: `test:notifications` and
`test:notification-mutes:browser`.

A viewer's saved copy of the notifications page keeps the row its template had
when it was saved, so a copy from before 25 December 2026 has no link in its
Component. `schemas/thingtimeApp/savedPageAdditions.ts` holds what a newer build
added to an app page's template, one row per page key;
`withNotificationsTurnOff` (`notificationsPageComponent.ts`) adds the link as the
same ordinary elements the built-in row has. `Shell/ShellPageHost.tsx` draws the
copy with the addition and writes nothing. `Builder/useWebpage.ts` opens it the
same way, lists it in `repaired` (the "Added since your copy was made" note) and
writes it to the Component only when the owner saves
(`componentWritesWithAdditions`). A copy that has the link, or what is left of the
row after its owner deleted the link, gets nothing. To add a part to another app
page's template later, add a row there instead of editing saved Things. Tests:
`test:schemas`, `test:webpages` and `test:notifications-saved-page:browser`.

A push banner cannot run that press, so it carries a link:
`/notifications?dontShowAgain=<notification id>` (`dontShowAgainPath` in
`utils/notificationDestination.ts`). `NotificationsPage.tsx` reads the id among the
viewer's own notifications (`api.notifications-list` 1.13.0, `id=`), takes it out of
the address, and passes `dontShowAgainFromLink` (`notificationRowFields.ts`) to the
same host with `confirm: true`. The host then always asks, also for a message from
the app, because anyone can send a link. `apns.ts` puts the link and the category
`thingtime.notification` in every push; the iPhone app registers the category with
one action (`ThingtimeNativeNotifications.swift`). Test:
`test:dont-show-again-link:browser`.

## Copy this app

`copy-app` is a Thing verb for pages and app folders (`isCopyableApp`). Every
menu calls `openCopyApp` in `Builder/copyApp.ts`, and `Builder/CopyAppHost.tsx`
(the `copy-app` region of the app layout) shows the one dialog. `LiveWebpage`
adds the verb to the navigation logo's page menu. Tests:
`Builder/copyApp.test.ts` in `test:webpages`. See
[Copy a whole app](../copy-an-app.md).

## Share preview customisation

`Sharing/SharePreviewHost.tsx` hosts one shared modal from `share-preview`
context-menu actions. `sharePreviewBlocks.ts` is its individually editable
Settings document; `TransientBlockHost` supplies only temporary selection and
copy/share controls. `sharePreviewLink.ts` preserves the exact same-origin
navigation destination, including fragments, while the anonymous metadata
lookup omits unrelated values. The server PNG is the displayed preview.
`sharePreviewLink.test.ts` covers link preservation/refusal;
`scripts/share-preview-acceptance.mjs` covers disposable real API and browser
acceptance. See `docs/seo-social-metadata.md` for template/capability contracts.

Builder rich text inside responsive viewport documents loads the same Editor.js
library and standard tools in the holder's document via the fixed bundled
`Editor/editorJsRuntime.entry.ts` module. `editorJsRuntime.ts` shares a load per
document and permits recovery after load failure; it does not start another app
or API runtime. Selection, tool panels, keyboard guards and cleanup use the
owning document. `Builder/authoredControlOwnership.ts` follows actual same-origin
iframe ancestry for React portal controls while refusing unrelated documents.
The real API regression is `npm --prefix remix run test:authored-controls:browser`
(requires a built node-server handler, mongod and isolated Playwright/Chromium).

Authored `tt-menu` lifetime follows its owned popup/target DOM elements, not
React children reference identity. Same-record source refreshes reconcile
conditional triggers and item roles without hiding the popup or moving focus.
A payload-free local activation acknowledgement in
`Builder/componentControlActivation.ts` from the existing Action handler dismisses the owning menu only after native validity and awaited rich
snapshots succeed. Native submit dismisses on its valid submit event. Invalid
fields retain their menu and validation focus; click propagation is irrelevant.
Actual slot replacement, disable and unmount end the binding. `scripts/routes-map.browser.mjs` covers same-popup refresh, conditional controls, replacement/disable,
keyboard focus and iframe ownership; the real API authored-control fixture
retains ordinary/rich form submission coverage.

## Shared pages whose sources need the owner's account

On a `/p/` page the viewer does not own, a live Component whose source comes
back `not-installed` (`Builder/sourceFailure.ts`: the server prepares browser
Actions only for their owner) shows one quiet line and a **Copy to my Builder**
button under that Component (`Builder/SharedSourceCopyPrompt.tsx`, wired in
`ComponentBlockView` in `WebpageBlocksRenderer.tsx`). The button opens the
page's own copy dialog (`useCopyPage` through `runtime.install`).
`showsSharedCopyPrompt` decides when: not for owners, seeded suites (reserved `webpage-` ids; `runtime.source` is `system` for every unowned page), Builder
editing, other states, or a template whose render mentions `not-installed`
(it draws its own message). Unit test: `sourceFailure.test.ts`.

## Inert previews during reviewed creation

`Builder/ContentExecutionHold.tsx` composes the server-derived `executionHeld`
flag through Components, Webpages and nested renderers. Held content stays
readable; source Actions, local/pseudo controls, native/upload mounts, pending
confirmation and delayed native callbacks remain disabled until release.
`liveComponent`, `PageActionSurface`, the shared action-click hook, detail
surfaces and the HTML/Chakra renderers share the same inherited gate; a child
cannot release an ancestor hold. The server independently checks immutable
completion before both server and browser Action admission.
Run `test:content-execution:browser` for synthetic API desktop/mobile, scroll,
nested controls, live release and retained draft checks; the separate
`test:backups:ordinary-restore` proves real-replica projection/receipt behavior.
A projected folder `creationProgress` is not a finished restore dashboard,
folder badge or installed-app acceptance.


## Detail-page Schema revalidation

`routes/thing.tsx` binds a live Schema template to origin, viewer/data plane,
Thing, Schema, link and root-identity generation. A separate refresh generation
invalidates execution before an async read starts, retains only the same-scope
template on transient failure, and aborts/ignores stale reads. Refusal clears the
template. The unscoped list-template cache cannot establish this provenance.
`ContentExecutionScope` blocks activation/native callbacks quietly;
`ContentExecutionBoundary` preserves actual restoring ancestry and stable fields.
The parent page runtime remains stable during verification to retain drafts.
Run `test:content-execution:browser` and the real compiled
`test:content-execution:route` fixture; see the Schema checklist in `TESTING.md`.

Device contact badges use `Devices/deviceStatusPresentation.ts` across cards,
lists, details, connector status and desktop node controls. Offline/stale contact
and the queue-compatible `degraded` enum render as one neutral “Last seen …”
label. Only `lastSeenAt` supplies contact time; missing/invalid times remain
unknown. Pairing, approval, permission, compatibility and concrete errors keep
their independent safety meanings. Run `deviceStatusPresentation.test.ts` with
the device component tests; machine status contracts and action admission stay
unchanged.

### Shared HTML and CSS inspector

`app/components/ElementInspector/` supplies the Builder and image editor with
editable property and attribute rows, typed value choices and CSS source. Its
lazy catalog is a projection of the existing standards pipeline. See
[the inspector contract](../web-standards-builder.md#html-and-css-inspector)
and the Builder element inspector checklist in `TESTING.md`.

## Password workspace editing

`PasswordWorkspaceControls` uses private settings documents for the toolbar,
filters, loading/results controls, entry heading/actions, the entry Edit/Cancel
bar (`entry-mode`) and authenticator input.
`PasswordPreviewList` retains its existing separately editable card template,
metadata identity, icon lifecycle and focus return. `PasswordEntryEditor` no longer
keeps a block template of its own: the entry fields are drawn by the shared
`ThingFields` renderer from the `password-manager-entry` schema (see the
**Field rows** design-system page), so a saved `password-entry-editor` layout is
not read. Values stay in the controlled draft and never enter Builder scope.
Generic Actions and Builder history never receive the decrypted draft.
`PasswordPanelDocument` applies the same boundary to source history/raw originals
and attachment upload, download, retry, and removal templates.
`settingsDocumentBlocks` refuses saved values on marked private controls.

`passwords/structuredFields.ts` changes only existing, typed own leaves. Unknown
properties, arrays, source paths and attachment/archive links survive; unsafe
numbers, duplicate object keys and unsupported structures retain raw JSON without
lossy conversion. Explicit field ordering/labels/sections/types remain entry data.
The current password API, verification policy, generator, passkey setup and file
transport remain authoritative. Import/export content uses editable transfer blocks
inside the existing accessible modal.

Run `pnpm --dir remix test:passwords` and
`pnpm --dir remix test:passwords:editor-ui`. The browser fixture owns its Chromium
process and synthetic identity; it tests actual components and Builder persistence,
not a real vault, device authenticator or provider. Keep live encrypted API/file
and native-provider acceptance separate.

## Quiet surfaces

`remix/app/theme/quiet.ts` is the one definition of the low-chrome recipes for
sheets, settings and lists: `QUIET` (region, rows, hairline, disclosure and
chevron, button weights, field, chip) as kebab-case declarations a
`WebpageBlock` `css` field takes unchanged, `quietStyle`/`quietSx` for React,
`quietStateRules` and `QUIET_MARKER_RULE` for a Component's `tt-style`, and
`QUIET_BUDGET`. Import these instead of redefining `surface`, `control` or
`badge` in a block file. Rules and the old-local to recipe map are in
[quiet surfaces](../design/QUIET_SURFACES.md).

The design-system entries `quiet-surfaces`, `disclosure-rows`, `button-weights`,
`list-rows`, `field-rows` and `fields-and-dropdowns` live in
`routes/docs/design-system/entries/quiet.tsx` with their stories beside it.
`quietStoryKit.tsx` holds `PhoneFrame` and `auditSurface`, which count bordered boxes, frame depth, text inset and native carets from the
rendered DOM. Run `test:theme` (includes `app/theme/quiet.test.ts`) and
`test:quiet-surfaces:browser` (`scripts/quiet-surfaces.browser.mjs`, real
stories in Chromium at desktop, mobile and Midnight; synthetic page, no API).

The same look reaches every screen through three entry points, all reading
`quiet.ts`: the Chakra theme (`Providers/Chakra/Components/Button.tsx`,
`Select.tsx`, `quiet.ts`: `outline` renders the quiet wash, `solid` the ink
primary, `ghost` plain; Input, Textarea, Select and Badge have no border),
the React components in `components/Quiet` (`QuietRegion`, `QuietSection`,
`QuietRow`, `QuietRowAction`, `QuietDisclosure`, `QuietChevron`,
`QuietButton`, `QuietChip`) and block files spreading `QUIET.*`. `theme.tsx`
also applies `QUIET_DETAILS_RULES`, so a native `<details>` gets the trailing
chevron (`data-native-disclosure` opts out). It applies `QUIET_SELECT_RULES`,
`QUIET_SELECT_PICKER_RULES` and `QUIET_TICK_RULES` the same way, so every
dropdown, its open list and every raw tick box match the Chakra ones. `theme/tokens.ts` gives each
`--tt-shadow-card|panel|popover|toast` a 1px edge so a frame with no border
keeps a boundary on dark themes. `Settings/SettingsSection` is the shared
disclosure row for settings pages. Tests: `Providers/Chakra/Components/quiet.test.ts`
and `theme/quiet.test.ts` (both in `test:theme`). The web app was swept onto
the recipes on 13 December 2026; open items are listed under Adoption in the doc.
