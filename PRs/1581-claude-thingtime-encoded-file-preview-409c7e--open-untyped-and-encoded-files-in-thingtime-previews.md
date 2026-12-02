# PR #1581 — Open untyped and encoded files in Thingtime previews

Branch `claude/thingtime-encoded-file-preview-409c7e` → `main`.

## Problem (2 December 2026)

A rich-text "Document" shared from an iPhone into a private post showed as
`Document · 1.24 KiB · File` with only a download control. Opening the
download in TextEdit showed `bplist00 … NSKeyedArchiver … NSAttributes`: the
file is an `NSKeyedArchiver` binary property list holding an
`NSAttributedString`.

Root cause: `detectedAttachmentType` keeps every upload outside a curated
image/video/audio set as opaque `application/octet-stream` (the filename never
influences it, and `file-type` cannot name text or Apple archives). A local
upload confirmed that even `text/plain` becomes `application/octet-stream` /
"File". Nothing on the client could open such bytes.

## Decision

Decode on the client, render as text only, and leave the server's opaque
storage contract unchanged (no inline MIME, no capability bump). Reuse the
PDF viewer's exact-version range reads so authorization, version pinning and
shared-media keys stay on the existing path.

## Shape

- `encodedFileCore.ts` — sniff + decoders (text encodings, JSON, RTF, binary
  and XML plists, NSKeyedArchiver incl. attribute runs, Base64, gzip/zlib, hex).
  Shared objects are parsed once and cycles become `reference` nodes, so a
  hostile plist cannot recurse forever or expand exponentially.
- `encodedFileSources.ts` — prefix cache, forward-only decompression,
  8 MiB work-on-open budget for whole-file formats; larger files offer
  "Decode whole file". Text and hex views page by 64 KiB / 4 KiB batches.
- `attachmentByteReader.client.ts` — extracted from `PdfDocument` (which now
  uses it); same fingerprint/range/ETag checks.
- `EncodedFilePreview.tsx` + `OpenFilePreviews` context; wired into
  `PostAttachments`, `ThingFilePreview`, `ThingsDialogs` quick look (attachment
  Things now preview as files), `ThingAttachmentDetail`, `/media/:id`.
- Settings → Appearance → File previews (`filePreviewPreferences.ts`).

## Debugging notes

- The typecheck caught a shadowed `info` variable that would have labelled
  every attributed string with its attribute-run node's name.
- A file smaller than the 64 KiB sniff is decoded regardless of the budget
  (it is already in memory); the budget test uses a larger JSON file.
- The browser fixture needs the same capability manifest as the PDF fixture
  (`api.mongodb-endpoint`, …) or `ThingFilePreview` refuses before fetching.
- Full `lint` failed with 3 errors from the git-ignored generated
  `public/pdfjs/wasm/quickjs-eval.js`; `remix/.eslintignore` now skips
  `public/pdfjs/`.
- Playwright for the browser scripts: `TT_PLAYWRIGHT_MODULE=<path>/playwright/index.mjs`
  (the CommonJS `index.js` has no named `chromium` export under `import()`).

## Remaining

- Deployed acceptance with the reporter's actual file on thingtime.com.
- The preview chrome is a native component, unlike the PDF toolbar's editable
  block template; making it Builder-editable would need new `tt-*` element
  grammar (see report).
