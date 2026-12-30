/** In bytes of UTF-8. File systems stop at 255, and the browser may add a number. */
const MAX_TITLE_BYTES = 200;

/**
 * The value of a `Content-Disposition` header that saves the answer as a file
 * named after a title. Titles come from other sites: what could mislead the
 * user, or is not allowed in a file name on some system, is left out.
 */
export function downloadAs(title: string, extension: string): string {
  const name = `${cleanTitle(title) || 'Export'}.${extension}`;
  // Old programs read the first name, all others the second (RFC 6266).
  const plain = name.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}"; filename*=UTF-8''${encoded}`;
}

function cleanTitle(title: string): string {
  const allowed = title
    .toWellFormed()
    // Control characters, and the ones that change the direction of the text.
    .replace(/[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/[/\\:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ');
  let kept = '';
  for (const { segment } of new Intl.Segmenter().segment(allowed)) {
    if (Buffer.byteLength(kept + segment) > MAX_TITLE_BYTES) break;
    kept += segment;
  }
  // A dot at the start hides the file; Windows drops dots and spaces at the end.
  const trimmed = kept.replace(/^[. ]+|[. ]+$/g, '');
  // Names that Windows keeps for devices, whatever the extension.
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(trimmed) ? `_${trimmed}` : trimmed;
}
