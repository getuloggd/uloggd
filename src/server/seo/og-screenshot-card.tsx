import "server-only";
import { getMediaUrl } from "@/features/media/media-url";
import { contentKey } from "@/shared/utils/public-id";
import type {
  ContentResponse,
  ScreenshotRecord,
} from "@/features/activity/content-types";
import { isClip } from "@/features/screenshots/screenshot-kind";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { clamp, ogImage, plainOgImage, type ShareDrawing } from "./og-card";
import { renderableImage } from "./og-image-source";
import { readCardData } from "./og-data";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * The card for a shot's link and a clip's: one card, since they are one row
 * with a different thing at the top. A clip's card is its poster (the row's
 * `image_url`), never a frame the card would have to cut from the video.
 *
 * An item marked as containing spoilers falls back to the game's cover.
 * Everywhere else in the app that picture sits behind a deliberate tap, and
 * an unfurl is the one place someone sees it without choosing to.
 *
 * A deleted item draws the generic card, since the row survives deletion for
 * moderation and its picture must not.
 *
 * The picture is the row's thumbnail (a 640 pixel WebP) when it has one:
 * the card draws it at 224 points, and the full capture (up to 1920x1080
 * AVIF) cost a third of a second more to fetch and convert for nothing. The
 * game's cover is fetched only when it is what the card shows.
 *
 * The description is Markdown (the caption dialect): the card says its
 * words, read here before they are cut, so a marker never shows and a cut
 * never leaves one open.
 */
async function card(
  id: string,
  lang: UiLang,
  page: ScreenshotKind,
): Promise<ShareDrawing> {
  const data = await readCardData(async (api) => {
    if (!contentKey(id)) return null;
    const shot = (
      await api.optional<ContentResponse<ScreenshotRecord>>(
        `/screenshots/${encodeURIComponent(id)}`,
      )
    )?.data;
    if (!shot || shot.deleted_at) return null;
    const game = shot.game_slug ? await getGameBySlug(shot.game_slug) : null;
    const covered = shot.contains_spoilers || shot.sensitive;
    const rendered = covered
      ? null
      : await renderableImage(
          getMediaUrl(shot.thumbnail_url ?? shot.image_url),
        );
    // The cover stands in for a covered item or a picture that did not
    // arrive; a sensitive item draws neither (below), so it fetches neither.
    const gameCover =
      rendered || shot.sensitive ? null : await renderableImage(game?.coverUrl);
    return {
      shot,
      gameName: game?.name ?? null,
      gameCover,
      rendered,
    };
  });

  // The row's own kind once it is read; the address's until then.
  const clip = data ? isClip(data.shot) : page === "clip";
  const eyebrow = clip ? "CLIP" : "SHOT";
  if (!data)
    return plainOgImage({
      eyebrow,
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  const { shot, gameName, gameCover, rendered } = data;
  const owner = Array.isArray(shot.profiles) ? shot.profiles[0] : shot.profiles;

  return ogImage({
    eyebrow,
    title: gameName || eyebrow,
    subtitle:
      `${uiText(lang).by} ` +
      (owner?.display_name || `@${owner?.username ?? ""}`),
    body: shot.sensitive
      ? tri(
          lang,
          "Conteúdo sensível. Abra no uloggd para ver.",
          "Sensitive content. Open on uloggd to see it.",
          "Contenido sensible. Ábrelo en uloggd para verlo.",
        )
      : shot.contains_spoilers
        ? tri(
            lang,
            "Contém spoilers.",
            "Contains spoilers.",
            "Contiene spoilers.",
          )
        : clamp(markdownPlainText(shot.description, "caption"), 140),
    // The game cover stands in for a covered item, and is dropped entirely
    // when the mark is the sensitive one: a cover is a fine stand-in for a
    // spoiler and the wrong instinct for adult content, since it makes the
    // card look like an ordinary post.
    image: shot.sensitive ? null : (rendered ?? gameCover),
    fallbackText: gameName ?? "uloggd",
  });
}

/**
 * The card, for a route to hand to `shareImage` with `plainCard` as its
 * fallback: a share card reads the catalogue, which can be rate limited or
 * briefly unreachable, and crawlers are most of this traffic, so a throw
 * comes back every few seconds. The plain card is the right answer, not a
 * five hundred.
 */
export const screenshotCard = card;
