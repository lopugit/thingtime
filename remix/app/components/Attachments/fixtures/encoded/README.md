# Encoded file preview fixtures

Synthetic inputs for `encodedFileCore.test.ts` and the encoded-file browser
fixture. They contain no user data.

- `attributed-string.bplist` — an `NSMutableAttributedString` (with font
  attributes) archived by macOS `NSKeyedArchiver`, the same binary property
  list shape iOS uses for shared rich-text "Document" files.
- `attributed-string.plist` — the same archive converted with
  `plutil -convert xml1`.
- `dictionary.bplist` — an archived `NSDictionary` holding a string, array,
  number, boolean, date and data.
- `note.rtf` — `textutil -convert rtf` output for a short UTF-8 note.
