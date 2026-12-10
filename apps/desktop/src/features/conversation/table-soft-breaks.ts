// Break opportunities for long tokens inside table cells. Auto table layout sizes
// each column by its widest unbreakable token, so one checksum can starve the prose
// column beside it; `<wbr>` lowers that floor without changing the text, and unlike a
// zero-width space it leaves copied cells identical to the source.

/**
 * Tokens shorter than this keep their integrity. Twenty-four characters is roughly
 * 150px at transcript size, which any column can hold, so below it break points buy
 * no room and only split identifiers that had space to stay whole
 * (`ck_positive_amount`).
 */
const MIN_BREAKABLE_TOKEN = 24;
/** Opaque blobs (hashes, base64) get a break every this many characters. */
const BLOB_TOKEN_MIN = 24;
const BLOB_SEGMENT = 8;
/** Break after these, which browsers do not treat as break opportunities. */
const BREAK_AFTER = new Set([".", "_", "/", "\\", "@", ":", "-"]);

/** Splits a token at the points where a line may break; one element means no break. */
export function softBreakSegments(token: string): readonly string[] {
  if (token.length < MIN_BREAKABLE_TOKEN || /\s/.test(token)) {
    return [token];
  }
  const blob = token.length >= BLOB_TOKEN_MIN && /\d/.test(token);
  const segments: string[] = [];
  let start = 0;
  for (let index = 1; index < token.length; index += 1) {
    const previous = token[index - 1] ?? "";
    const current = token[index] ?? "";
    const atDelimiter = BREAK_AFTER.has(previous);
    const atCaseChange = /[a-z0-9]/.test(previous) && /[A-Z]/.test(current);
    const atBlobChunk = blob && index - start >= BLOB_SEGMENT;
    if (atDelimiter || atCaseChange || atBlobChunk) {
      segments.push(token.slice(start, index));
      start = index;
    }
  }
  segments.push(token.slice(start));
  return segments.filter(Boolean);
}
