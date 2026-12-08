# Tier feature limits

Every size, count and rate limit on components, pages, Actions and the Builder
API is a subscription-tier setting. Every tier (Free, Plus, Pro, Pay-as-you-go)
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
- **Sharing and copying:** `sharedDependencies`, `copiedThings`, `bulkThings`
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
| Request bodies | run 96 KB, draft preview 192 KB, bulk 64 KB, export 160 KB | their routes |
| Requests per minute | page loads and runs 240, saves 60, components 120, installs and copies 12, media reads 600, and 17 more | `api/utils/rateLimit/config.ts` |

## Not tier limits

- **Runaway guards** (`remix/app/utils/workGuard.ts`) never count items,
  characters or elements. They stop one piece of work that has held a server
  process for 5 s (1 s while reading a saved page's references, 30 s for all of
  a page's lookups) or is about to use up its memory. Anyone can publish a
  component that asks for 24¹¹ rows in a few hundred bytes, so without them one
  page could stop the site for everybody. In the browser, work that cannot be
  drawn in parts pauses after 4 s with a **Keep drawing** button.
- **The platform:** MongoDB stores at most 16 MB and 100 levels per document.
  Vercel accepts 4.5 MB per request unless its larger-request setting is on, and
  ends a request at 300 s; an Action stops at 285 s so its outcome is saved.
- **Version history** keeps up to 2,048 component links per page version.
- **Formats:** ids, keys, argument names and routes keep their patterns. Export
  archives keep 1,000 Things, 2,000 files and 512 MB. Post drafts keep 512 KB.
- **Account quotas with a running cost:** storage, registered apps, access
  tokens and speed tests. They were already tier settings and are unchanged;
  components and pages still count toward storage.
- **Protection for other people:** sign-in, registration, password reset,
  messaging, posting, commenting, paid-provider and admin rates, app tokens, and
  signed-out browsing other than opening a page.

## Large pages

A live component draws about 4,000 values at once. A list that passes that draws
the rest as it comes within two screens, and rows far away give their DOM back
and hold their place. Rows in use (a focused field, open details, playing media)
stay. Nothing is dropped, and a component that fits draws exactly as before.
Trade-off: the browser's find-in-page only sees rows that are drawn; printing
draws everything. See `Kinds/ProgressiveRows.tsx`.

Live filters, `tt-carousel` and image `preload` are described in `/docs/builder`.

## Tests

```sh
cd remix
node --import tsx --test app/api/utils/subscriptions/featureLimits.test.ts \
  app/components/ComponentsLibrary/*.test.ts app/components/Builder/liveFilters.test.tsx
npm run test:large-pages:browser   # real browser, 360px, synthetic data
```
