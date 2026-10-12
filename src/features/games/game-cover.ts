/**
 * A cover a player may choose for a game: an IGDB image in one of the sizes
 * and formats this app builds itself (`imageUrl` in `integrations/igdb`,
 * `.png` only for IGDB's own `nocover`), and nothing else, not another path
 * on the same host, a query, or a character outside the image id's closed
 * alphabet. The library routes refuse anything else with a reason, and the
 * database holds the same expression in `set_game_custom_cover` (0120),
 * because a chosen cover is drawn into markup and inline styles on other
 * people's pages. Both test the address with the spaces around it removed.
 * Covers saved before that rule may not match it, so whatever draws one
 * still escapes it.
 */
export const CUSTOM_COVER_URL =
  /^https:\/\/images\.igdb\.com\/igdb\/image\/upload\/t_(?:cover_big|1080p|logo_med|thumb|original)\/[A-Za-z0-9_-]{1,64}\.(?:jpg|png)$/;

export function resolveGameCover(
  defaultCover: string,
  customCover?: string | null,
) {
  return customCover || defaultCover;
}

/** IGDB thumbnails and alternate covers share the same original upload. */
export function originalGameCover(cover: string) {
  try {
    const url = new URL(cover);
    if (
      url.hostname === "images.igdb.com" &&
      ["https:", "http:"].includes(url.protocol)
    ) {
      url.pathname = url.pathname.replace(
        /^\/igdb\/image\/upload\/t_[^/]+\//,
        "/igdb/image/upload/t_original/",
      );
      return url.href;
    }
  } catch {
    // Relative assets and custom uploads retain their own source.
  }
  return cover;
}
