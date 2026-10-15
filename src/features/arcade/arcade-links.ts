/**
 * Where Arcade's pages are, and the click that opens a game.
 *
 * The four player pages (`arcade.md` 4.1 and 7) are reached only by a full page
 * load. Each player document carries a `frame-src` built for the one origin
 * it plays, and a client-side navigation would keep the previous document's
 * policy, so every way in is a plain `<a href>` built here, never `next/link`
 * or a router push (`tests/unit/features/arcade/links.test.mts` holds that).
 *
 * A click on uloggd's own Jogar is what mounts a game: the anchor leaves an
 * intent in `sessionStorage` for 15 seconds, and the player page mounts the
 * frame at once only when it finds one for its own path. A deep link without
 * it shows the page's own Jogar button, so a link somebody else wrote never
 * starts a game by itself. A plain module, so a server component can build
 * the hrefs too.
 */

const segment = (value: string) => encodeURIComponent(value);

/** The directory of listed games. */
export function arcadeDirectoryHref(lang: string) {
  return `/${lang}/arcade`;
}

/** A game's store page, where Fechar returns a player. */
export function arcadeStoreHref(lang: string, slug: string) {
  return `/${lang}/arcade/${segment(slug)}`;
}

/** The live player of a listed game. */
export function arcadePlayHref(lang: string, slug: string) {
  return `/${lang}/arcade/${segment(slug)}/play`;
}

/** A reviewer's play of the release they hold the claim for. */
export function arcadeReviewHref(lang: string, releaseId: string) {
  return `/${lang}/moderation/arcade/play/${segment(releaseId)}`;
}

/** The owner's test of one release of their app. */
export function arcadeTestHref(lang: string, appId: string, releaseId: string) {
  return `/${lang}/developers/applications/${segment(appId)}/arcade/test/${segment(releaseId)}`;
}

/** The portal's Arcade section of an app, where a test closes to. */
export function arcadePortalHref(lang: string, appId: string) {
  return `/${lang}/developers/applications/${segment(appId)}/arcade`;
}

/**
 * The portal page of an app's development URL, where it is set and renewed,
 * and where its player closes to. An ordinary portal page, not a player.
 */
export function arcadeOverrideHref(lang: string, appId: string) {
  return `${arcadePortalHref(lang, appId)}/override`;
}

/** The owner's play of their app's development URL (`arcade.md` 7). */
export function arcadeOverridePlayHref(lang: string, appId: string) {
  return `${arcadeOverrideHref(lang, appId)}/play`;
}

/** The moderation console's Arcade view, where a review closes to. */
export function arcadeQueueHref(lang: string) {
  return `/${lang}/moderation?view=arcade`;
}

/**
 * A review a game can be played from, as the console writes it in `?item=`
 * (`queue-filters.ts`): a release, or an app's re-review. A listing review
 * has no game to play.
 */
const REVIEW_ITEM =
  /^(release|rereview):[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The review a reviewer's play page was opened from, read from its own
 * `?item=`, or null for anything else. It goes into an address as it is, so
 * nothing outside the pattern passes.
 */
export function arcadeReviewItem(value: unknown) {
  return typeof value === "string" && REVIEW_ITEM.test(value)
    ? value.toLowerCase()
    : null;
}

/**
 * Where a reviewer's Fechar returns: the console's Arcade queue, open on the
 * review the game was played from, or on the release when the page was
 * reached without one.
 */
export function arcadeReviewCloseHref(
  lang: string,
  releaseId: string,
  item: unknown,
) {
  const open = arcadeReviewItem(item) ?? `release:${segment(releaseId)}`;
  return `${arcadeQueueHref(lang)}&item=${open}`;
}

/** How long a click on Jogar counts as the reason a game mounts. */
export const ARCADE_PLAY_INTENT_MS = 15_000;

const INTENT_KEY = "uloggd:arcade:play-intent";

type Intent = { path: string; at: number };

/**
 * Called by the Jogar anchor as it is clicked, before the browser leaves.
 * The path is the anchor's own, so an intent can only ever open the page
 * that was clicked.
 */
export function rememberPlayIntent(href: string) {
  try {
    const path = new URL(href, window.location.href).pathname;
    const intent: Intent = { path, at: Date.now() };
    window.sessionStorage.setItem(INTENT_KEY, JSON.stringify(intent));
  } catch {
    // Storage refused (a private window with storage off): the player page
    // shows its own Jogar, which is one more click and nothing worse.
  }
}

/**
 * Whether this page was opened by a click on Jogar in the last 15 seconds.
 * The intent is used once: a reload, or coming back later, asks again.
 */
export function takePlayIntent(path: string, now = Date.now()) {
  try {
    const raw = window.sessionStorage.getItem(INTENT_KEY);
    if (!raw) return false;
    window.sessionStorage.removeItem(INTENT_KEY);
    const intent = JSON.parse(raw) as Partial<Intent>;
    return (
      intent.path === path &&
      typeof intent.at === "number" &&
      now - intent.at >= 0 &&
      now - intent.at <= ARCADE_PLAY_INTENT_MS
    );
  } catch {
    return false;
  }
}
