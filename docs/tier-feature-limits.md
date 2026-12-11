# Tier feature limits

Every size, count and rate limit on components, pages, Actions, the Builder
API, exports and imports, drafts and version history is a subscription-tier
setting. Every tier (Free, Plus, Pro, Pay-as-you-go)
is **unlimited** for every one of them. Owners, creators and admins resolve
through the same system; nobody has a bypass.

The one configuration is
`remix/app/api/utils/subscriptions/featureLimits.ts`. `null` means unlimited
and every check skips it, without measuring anything. A number is enforced. `0`
means none.

## Changing a limit

| What you want | Where |
| --- | --- |
| One account, now | Admin → the account's subscription → Feature limits |
| A whole tier, without a deploy | Admin → Tiers → new version → Feature limits → publish |
| The built-in value for a tier | `TIER_FEATURE_LIMITS` in `featureLimits.ts`, then deploy |

An account value wins over its tier revision, which wins over the built-in
value. Each field is Default, Unlimited or a number. Accounts stay pinned to
their tier revision, so move them to a new one for it to apply. Changes reach
the server within 30 seconds and an open page on its next load.

To add a limit, add its field to `FEATURE_LIMIT_META`, read it where the work
happens with `exceedsLimit`, `withinLimit` or `checkFeatureLimits`, and add a
test with a finite value. Never compare with `limit` directly: TypeScript here
does not catch `size > null`.

```ts
export const TIER_FEATURE_LIMITS = {
  free: { ...everyFeatureLimit(UNLIMITED), listItems: 500 }, // example only
  // …
};
```

## Whose tier applies

- Saving: the owner of the Thing, also when a collaborator saves it.
- Drawing a page and running a shared page's Actions: the page's owner.
- Your own Action runs, copies, bulk changes and requests: you.
- Signed-out visitors and built-in Thingtime content: the Free tier.

## Settings

- **Saved components:** `componentStoredNodes`, `componentStoredBytes`, `componentStoredDepth`, `definitionNameChars`, `definitionDescriptionChars`, `definitionCategoryChars`, `argumentLabelChars`, `argumentDescriptionChars`, `argumentDefaultChars`, `argumentValueChars`, `choiceCount`, `choiceChars`, `schemaFieldDepth`, `schemaFieldDescriptionChars`, `schemaUnitChars`, `previewBackgroundChars`
- **Saved pages:** `pageBlocks`, `pageBlockDepth`, `pageStoredBytes`, `mediaUrlChars`, `mediaAltChars`, `extendedBytes`, `sourceRefreshesPerMinute`
- **Drawing:** `renderedValues`, `renderedChars`, `renderedElements`, `renderedDepth`, `listItems`, `repeatItems`, `collectionDepth`, `collectionFilters`, `collectionFilterChoices`, `selectChoices`, `mapPoints`, `styleRules`, `styleDeclarations`, `styleTextChars`
- **Page and component state:** `stateValues`, `stateValueChars`, `pageStateValues`, `sourceInputs`, `copyTextChars`
- **Saved Actions:** `actionSteps`, `actionScopes`, `actionValueEntries`, `actionValueDepth`, `actionTextChars`, `actionFunctionArgs`, `actionReferenceDepth`, `actionSearchFields`
- **Action runs:** `actionTimeMs`, `actionOperations`, `actionCallDepth`, `actionChildRuns`, `actionResultBytes`, `actionInputBytes`, `actionInputTextChars`, `actionSearchResults`, `actionSearchOffset`, `actionEachItems`, `actionComputeNodes`, `actionListItems`, `actionComputedTextChars`, `actionRequestPages`, `actionRequestItems`
- **Sharing and copying:** `sharedDependencies`, `copiedThings`, `bulkThings`, `transferThings`, `transferFiles`, `transferFileBytes`
- **Drafts and history:** `draftBytes`, `draftAttachments`, `draftNameChars`, `historyComponentLinks`
- **API requests:** `requestBytes`, `pageViewsPerMinute`, `demoReadsPerMinute`, `componentReadsPerMinute`, `schemaReadsPerMinute`, `installsPerMinute`, `actionRunsPerMinute`, `actionHistoryReadsPerMinute`, `thingWritesPerMinute`, `serviceThingWritesPerMinute`, `thingSearchesPerMinute`, `draftReadsPerMinute`, `draftWritesPerMinute`, `historyReadsPerMinute`, `historyWritesPerMinute`, `uploadStartsPerMinute`, `uploadPartsPerMinute`, `uploadCompletionsPerMinute`, `linkedMediaPerMinute`, `mediaEditsPerMinute`, `mediaDeletesPerMinute`, `mediaReadsPerMinute`, `embedReadsPerMinute`, `embedWritesPerMinute`

## What each limit used to be

| Limit | Was | Lived in |
| --- | --- | --- |
| Saved component | 2,000 values, 48 KB, 48 levels | `schemas/registry.ts` |
| Names, descriptions, labels, choices | 20–500 characters, 30 choices | `schemas/registry.ts` |
| Saved argument / default | 2,000 / 400 characters | `schemas/registry.ts` |
| Schema nesting, `extended`, media address, alt text | 6 levels, 512 KB, 2,048, 300 characters | `schemas/registry.ts` |
| Source refresh | 5 s to 1 h | `schemas/registry.ts`, `Builder/liveComponent.tsx` |
| Drawn component | 4,000 values, 256 KB, 48 levels | `ComponentsLibrary/componentTemplate.ts` |
| **Drawn elements** (silently cut the rest) | 600 elements, 24 levels | `Kinds/htmlRenderPolicy.ts`, `Kinds/ChakraThingRenderer.tsx`, `Builder/htmlToNode.ts` |
| `ttEach` / `ttRepeat` | 160 / 24 items | `componentTemplate.ts`, `Builder/templateBlocks.ts` |
| State per component instance | 32 values of 2,000 characters | `Actions/localUiAction.ts` |
| Shared page values | 32 | `localUiAction.ts`, `Builder/webpageRuntime.tsx` |
| Collections | 32 nested, 10 filters, 200 choices | `Builder/ComponentCollection.tsx` |
| Record picker, map, source inputs | 10,000 choices, 1,000 points, 32 inputs | `ComponentSelect.tsx`, `ComponentMap.tsx`, `collectionSource.ts`, `componentBrowseTypes.ts` |
| Component styles | 220 rules, 40 declarations, 800 / 300 characters | `Builder/componentStyleRules.ts` |
| Copy button, label editing, drag data | 5,000 characters, 6,000 nodes, 16 fields | `liveComponent.tsx`, `PageActionSurface.tsx`, `componentTextOverrides.ts`, `componentDragInputs.ts` |
| Saved Action | 40 steps, 12 scopes, 48 keys, 16 levels, 2,000 characters | `schemas/registry.ts` |
| Action run (default / most) | 5 / 10 s, 40 / 100 operations, 4 / 8 deep, 10 / 20 child runs | `schemas/registry.ts`, `api/utils/actions/execute.ts` |
| **Action result / input** | 64 / 256 KB, 16 / 64 KB | same |
| Browser Action | 120 s, 8 MB, 1,000,000 calculations, 10,000 items, 100 pages | `schemas/browserActions.ts`, `schemas/actionRequestPagination.ts` |
| Action search / `each` | 100 results, offset 1,000 / 20 items | `schemas/registry.ts` |
| Expressions | 20,000 calculations, 1,000 items, 20,000 characters | `schemas/actionExpressions.ts` |
| **Photos visitors may open on a shared page** | found in the first 1,600 nodes | `api/utils/actions/compositionMediaCore.ts` |
| Shared page | 128 Things, 512 references | `api/utils/actions/sharedComposition.ts` |
| Different components on one page | 120 | `timeline/componentBindings.ts` |
| App copy / bulk change / folder copy | 512 / 100 / 500 Things | `forkComments.ts`, `forkMediaCore.ts`, `things/things.ts` |
| Popular gallery results | first 500 | `components/browse.ts`, `schemas/browse.ts` |
| Request bodies | run 96 KB, draft preview 192 KB, bulk 64 KB, export 160 KB, draft save 1 MB | their routes |
| **Export and import** | 1,000 Things, 2,000 files and links, 512 MB, 16 MB manifest, 120 s | `utils/thingTransfer/format.ts`, `api/utils/things/exportTransfer.ts`, `importTransfer.ts`, chat-archive readers |
| **Post drafts** | 512 KB, 4,096 files, 160-character name, 300-character context, 30,000 values | `drafts/draftCore.ts`, `api/utils/backups/draftRecords.ts` |
| **Version history** | 2,048 component links per page version | `timeline/componentBindings.ts`, `timeline/contract.ts`, `timeline/records.ts` |
| **Formats** (patterns kept) | component and Action keys 80, argument names 40, block ids 40, block references 128, routes 120, schema field names 60, Action step keys 64, search fields 60, source inputs 40 characters | `schemas/registry.ts`, `componentBrowseTypes.ts` |
| **Large lists** | rows far away gave their DOM back, so find-in-page missed them | `Kinds/ProgressiveRows.tsx` |
| Requests per minute | page loads and runs 240, saves 60, components 120, installs and copies 12, media reads 600, and 17 more | `api/utils/rateLimit/config.ts` |

## Not tier limits

- **Runaway guards** (`remix/app/utils/workGuard.ts`) never count items,
  characters or elements. They stop one piece of work that has held a server
  process for 5 s (1 s while reading a saved page's references, 30 s for all of
  a page's lookups) or is about to use up its memory. Anyone can publish a
  component that asks for 24¹¹ rows in a few hundred bytes, so without them one
  page could stop the site for everybody. In the browser, work that cannot be
  drawn in parts pauses after 4 s with a **Keep drawing** button.
- **The platform.** These are the host's and database's, not Thingtime's:
  - MongoDB stores at most 16 MB and 100 levels per document. A draft is one
    document, so it can hold up to 16 MB; transfers and drafts accept 64 levels
    of nesting so a copy stays storable inside version history.
  - Vercel accepts 4.5 MB per request unless its larger-request setting is on,
    returns at most 4.5 MB, and ends a request at 300 s; an Action, export or
    import stops at 285 s so its outcome is saved. An export plan, an import
    manifest and a draft each travel in one request. A page version's link list
    travels in one Timeline entry of about 4 MB: about 20,000 different
    components. Components past that still save and draw; that version shows
    them as they are now, and their own history keeps every version.
  - Vercel's CDN accepts URLs up to 14 KB, so keys, references and routes
    that appear in an address can be up to 13 KB. Everything else in a format
    keeps its character pattern and has no length limit.
  - Archives over 4 GB or 65,535 files are written as ZIP64. Copying an export
    to the clipboard is bound by the browser's largest string (about 512 MB);
    downloading has no such bound.
- **Images an export fetches or inlines:** a historical live-chat avatar that
  the server downloads from another site stays within 2 MB and 4 megapixels,
  because the bytes come from an outside host. Custom emoji and avatars sent
  inline in the export plan stay within 512 KB and 2 MB, because they travel
  inside that one 4.5 MB response. Sending them through the normal file path
  would remove both; that is a follow-up.
- **Account quotas with a running cost:** storage, registered apps, access
  tokens and speed tests. They were already tier settings and are unchanged;
  components and pages still count toward storage.
- **Protection for other people:** sign-in, registration, password reset,
  messaging, posting, commenting, paid-provider and admin rates, app tokens, and
  signed-out browsing other than opening a page.

## Large pages

A live component draws about 4,000 values at once. A longer list draws its
first rows straight away, then the rest in short idle-time steps through one
page-wide queue: lists near the screen first, then in page order. Every row
stays on the page, so the browser's find-in-page and printing see all of it,
and photos still load only near the screen. A component that fits draws exactly
as before. See `Kinds/ProgressiveRows.tsx`.

The queue has the same kind of runaway guard as the server: it measures time
and memory, never rows. If background drawing has been busy for 60 s, or the
browser is low on memory, it stops filling in the background; rows still draw
as you scroll to them, and a **Show more** button draws the next step.

Measured with `npm run test:large-pages:browser` (Chrome, 360 px, synthetic
cards with photo carousels): 60 cards show 11–14 at once and all 60 are on
the page without scrolling, with 9 photos loaded. 600 cards are all on the page
after 7–11 s in a cloud container, typing a 7-letter search takes about 0.6 s
meanwhile, and the longest main-thread task was 64–77 ms (149 ms while another
job was using the CPU).

Live filters, `tt-carousel` and image `preload` are described in `/docs/builder`.
How to keep inputs, filters, sorting and long lists instant is in
[fast Builder pages](builder-performance.md).

## Tests

```sh
cd remix
node --import tsx --test app/api/utils/subscriptions/featureLimits.test.ts \
  app/components/ComponentsLibrary/*.test.ts app/components/Builder/liveFilters.test.tsx \
  app/components/Kinds/ProgressiveRows.test.ts app/utils/thingTransfer/*.test.ts \
  app/api/utils/things/*Transfer.test.ts app/drafts/*.test.ts app/timeline/*.test.ts \
  app/schemas/formatLengths.test.ts
npm run test:large-pages:browser   # real browser, 360px, synthetic data
```
