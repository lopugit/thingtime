# PR 1609: Make exports, drafts, version history and formats unlimited, and keep every list row on the page

Follows #1608 and includes its commits. It removes the limits that #1608 left as fixed values: export and import, post drafts, version history links and formats. It also stops long lists from giving their DOM back, so find-in-page works.

**This lifts production limits and includes #1608, so it is left for the owner to merge.** Merging this merges #1608 too.

## What changed

| Area | Before | Now |
|---|---|---|
| **Large lists** | Rows far from the screen gave their DOM back. Find-in-page and print only saw drawn rows. | Every row mounts through one page-wide, frame-budgeted queue. The whole page ends up in the document. A guard stops background filling after 60 s or on low memory (time and memory, never row count). Rows still draw as you scroll, and **Show more** draws the next step. |
| **Export and import** | 1,000 Things, 2,000 files, 512 MB | `transferThings`, `transferFiles` and `transferFileBytes` tier settings, unlimited. Checked before anything is written. Archives collect bytes into Blobs a few MB at a time, keep each file's MIME type, and switch to ZIP64 past 4 GB or 65,535 entries. Chat archive reads page through everything instead of refusing past 1,000. |
| **Post drafts** | 512 KB, 4,096 files, 160-character name | `draftBytes`, `draftAttachments` and `draftNameChars`, unlimited. Over MongoDB's 16 MB per document, the refusal says so and keeps local edits. |
| **Version history** | 2,048 component links per version. A save with more than 128 changed components failed. | Links are separate records and are all read back. Previous captures are read in batches of 128. `historyComponentLinks` (unlimited) keeps the first N if set, and the version still saves. |
| **Formats** | Keys 80, argument names 40, block ids 40, references 128, routes 120, field names 60, step keys 64 characters | Patterns kept, lengths removed. Values that travel in a URL stay within the CDN's 14 KB (13 KB after origin and query), and the refusal names that bound. |

That makes 99 tier settings. Every one is `null` (unlimited) on every tier.

API features bumped:
- `things-export` 1.18
- `things-import` 1.15.0
- `drafts` 1.2.0
- `timeline` 1.20.0

## Platform bounds that remain

These are real platform limits, named in the refusals and in [`docs/tier-feature-limits.md`](https://github.com/lopugit/thingtime/blob/claude/optimistic-turing-4uckse/docs/tier-feature-limits.md):
- **MongoDB:** 16 MB and 100 levels per document. Transfers keep nesting at 64 levels for headroom.
- **Vercel:**
  - 4.5 MB per request and response, and 300 s per function. Export preparation stops at 285 s.
  - 14 KB per URL ([URL_TOO_LONG](https://vercel.com/docs/errors/URL_TOO_LONG)).
- **Timeline:** one version entry fits in a 4 MB timeline page, which is about 20,000 component links.

## Verification

- Typecheck: `typecheck` and `typecheck:ratchet` pass (0 errors, at baseline).
- Lint:
  - Full `lint` has 0 errors.
  - `lint:files` on the changed files has no new warnings compared with #1608's head.
- Unit suites, all passing:

  | Suite | Pass |
  |---|---|
  | `test:subscriptions` | 26 + 2 |
  | `test:components` | 62 |
  | `test:editorjs` (includes `ProgressiveRows`) | 134 |
  | `test:things` | 387 |
  | `thingTransfer` + chat archive transfer | 100 |
  | `test:drafts` | 29 |
  | `test:timeline` | 256 |
  | `test:schemas` | 328 |
  | `test:api-capabilities` | 224 |

- `test:backups`: 228 pass, 1 fail. The failure is `storedReferences.test.ts` "escaped reference diagnostics flush by encoded bytes", and it fails the same way on #1608's head without these changes.
- New tests:
  - 1,500 Things and 2,500 files are accepted, and a finite limit refuses.
  - 1,203 imported writes succeed.
  - More than 1,000 chat messages and 2,000 attachments are read in full.
  - A 600 KB draft with 5,000 files is saved.
  - 3,000 version links survive split and join.
  - 25,000 long-id captures are bounded only by the page size.
  - Long keys and routes are accepted, and over-URL values are refused with the bound named.
- Real browser (`test:large-pages:browser`, Chrome, 360 px, synthetic data):
  - 60 cards show 11–14 at once, all 60 are mounted, and 9 photos load.
  - Find-in-page reaches the last card from the top.
  - 600 cards are all mounted after 7–11 s. Typing stays responsive meanwhile. The longest task was 64–77 ms on an idle machine.

## Decisions

- A finite `historyComponentLinks` keeps the first N links and still saves the version, rather than refusing the page save.
- Transfer nesting stays at 64 levels, because a Thing is wrapped in records under MongoDB's 100.
- Two image bounds stay for now: historical live-chat avatars fetched from a third-party host (2 MB, 4 megapixels), and emoji or avatars sent inline in the export plan (512 KB, 2 MB). The first is a safety bound on downloads from outside hosts. The second rides inside the plan's JSON response, which Vercel caps at 4.5 MB. Moving both to the normal file path is listed as a follow-up.

## Follow-ups (not in this PR)

- Paged export plans and staged imports, for archives larger than one 300-second request can prepare.
- Chunked draft saves past 16 MB.
- Paged timeline link transport past about 20,000 links per version.
- Send inline emoji and historical avatars through the normal file path, so they lose their 512 KB and 2 MB bounds.

## Debugging notes

- **Depth 100 was not storable.** Raising transfer nesting to MongoDB's 100 levels would let an imported crystal go past 100 once wrapped in its stored Thing record and version history, and the existing deep-nesting test caught it. Nesting stays at 64.
- **Decoded files lost their MIME type.** Blob-backed archives now carry each file's `mime` through decoding.
- **Version save with more than 128 changed components.** `recordPageComponentBindings` read every previous capture in one request, and `readTimelineEntries` refuses more than 128 ids. It now reads in batches of 128.
- **A changed component kept its old version id.** While merging captures, a reused reference could keep its previous event id. Each event is now built first, then its link is measured.
- **Chat archive fakes called `.limit()`.** The readers now page to the end, so the test fakes return cursors without `.limit()`.
- **Pre-existing failure.** `test:backups` has one failure in `storedReferences.test.ts` ("escaped reference diagnostics flush by encoded bytes"). It fails the same way on #1608's head without these changes, so it is not from this PR.
