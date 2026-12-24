// Tags retain complete code points, never bisecting a surrogate pair, and lone
// surrogates are dropped — stored tags must be well-formed UTF-16 so the
// client's encodeURIComponent on a stored tag can never throw during render.
// NFC normalization keeps composed and decomposed spellings of one visible
// tag (NFD 'café' pasted from macOS vs typed NFC) in a single stored bucket.
// components/Feed/hashtags.ts canonicalHashtag and Attachments/
// attachmentUiCore.ts canonicalPostTags mirror this exactly.
export const canonicalTag = (value: string): string =>
  Array.from(value.trim().toLowerCase().normalize('NFC'))
    .filter((char) => {
      const codePoint = char.codePointAt(0) ?? 0;
      return codePoint < 0xd800 || codePoint > 0xdfff;
    })
    .join('');
