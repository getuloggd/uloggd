/**
 * An image URL as a CSS `url("...")`, for inline style: a background, or a
 * custom property a stylesheet reads (`--profile-banner-image`).
 *
 * Inline style is written into the server-rendered `style` attribute as is.
 * React escapes the attribute for HTML, not the value for CSS, so a URL that
 * could end its quoted string (a quote, a backslash, a line break, a form
 * feed) would turn the rest of the URL into declarations of its own: a fixed
 * overlay over the whole page, say. Several of these URLs are not ours to
 * vouch for (a custom cover, a legacy screenshot address, a catalogue
 * picture), so every one goes through here.
 *
 * Only an https address or a path on this site is drawn; anything else (a
 * `javascript:` or `data:` URL, plain http, an address that does not parse)
 * answers null and the caller draws no image. The URL is normalised first,
 * which percent-encodes control characters and quotes, and whatever could
 * still end a CSS string is then written as a CSS escape.
 */
export function cssUrl(value: string | null | undefined): string | null {
  const href = drawableHref(value);
  return href === null ? null : `url("${escapeCssString(href)}")`;
}

/** The base a same-site path is read against; never drawn. */
const SAME_SITE = "https://same-site.invalid";

function drawableHref(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    // "/x" is a path here, but "//host/x" and "/\host/x" name another host:
    // reading the path against a base and keeping only paths that stayed on
    // it refuses both.
    if (value.startsWith("/")) {
      const parsed = new URL(value, SAME_SITE);
      if (parsed.origin !== SAME_SITE) return null;
      const path = parsed.pathname + parsed.search + parsed.hash;
      // Dot segments can leave a path that starts with "//" ("/..//host/x"),
      // which a browser reads as another host: refused too.
      return path.startsWith("//") ? null : path;
    }
    const parsed = new URL(value);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

/**
 * Text that goes inside a double-quoted CSS string. A quote or a backslash
 * would end or bend the string, and a control character can end it too (a
 * line break or a form feed is a newline to CSS), so each becomes a hex
 * escape. The space after the digits ends the escape and is not part of the
 * value, so a hex digit that follows cannot be read into it.
 */
export function escapeCssString(text: string): string {
  return text.replace(
    /["\\\u0000-\u001f\u007f]/g,
    (char) => `\\${char.charCodeAt(0).toString(16)} `,
  );
}
