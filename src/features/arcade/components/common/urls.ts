/**
 * Addresses a developer typed, made safe to show and to follow.
 *
 * Every link on a store page and in the player comes from a listing a
 * moderator approved, which is still text a developer chose. So a link is
 * drawn only when it parses as https without credentials, its host is shown
 * in ASCII (the WHATWG parser turns an international name into its `xn--`
 * form, so a look-alike letter cannot pass for a familiar host), and it opens
 * in a new tab with no opener, no referrer, no ranking credit and the mark
 * of user content.
 */

/** `rel` for every link to a developer's site. */
export const ARCADE_EXTERNAL_REL = "noopener noreferrer nofollow ugc";

export type ArcadeExternalLink = { href: string; host: string };

/** An https link from a listing, or null when it is anything else. */
export function arcadeExternalLink(
  value: string | null | undefined,
): ArcadeExternalLink | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    return { href: url.href, host: url.hostname };
  } catch {
    return null;
  }
}

/**
 * A host as the reader should see it: ASCII, lower case, with the port only
 * when there is one (the test fixtures run on loopback ports). Accepts a bare
 * host or an origin; anything that does not parse is returned with every
 * character outside printable ASCII replaced, rather than shown as given.
 */
export function arcadeAsciiHost(value: string) {
  const text = value.trim();
  try {
    return new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`,
    ).host;
  } catch {
    return text.replace(/[^\x21-\x7e]/g, "?");
  }
}
