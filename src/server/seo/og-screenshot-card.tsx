import "server-only";
import { contentKey } from "@/shared/utils/public-id";
import type {
  ContentResponse,
  ScreenshotRecord,
} from "@/features/activity/content-types";
import { isClip } from "@/features/screenshots/screenshot-kind";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { clamp, plainCard, plainOgImage, type ShareDrawing } from "./og-card";
import { shotCard } from "./og-content-cards";
import { readCardData } from "./og-data";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { slugTitle } from "@/shared/utils/slug-title";

/**
 * The card for a shot's link and a clip's: one card, since they are one row
 * with a different thing at the top. A clip's card is its poster (the row's
 * `image_url`) with the play mark, never a frame the card would cut from the
 * video.
 *
 * The picture is the full capture, not the 640 pixel thumbnail: the card
 * draws it edge to edge at 760x630, and the thumbnail would be stretched.
 *
 * An item marked as containing spoilers draws the game's cover in its place.
 * Everywhere else in the app that picture sits behind a deliberate tap, and
 * an unfurl is the one place someone sees it without choosing to. An item
 * marked sensitive draws neither: a cover is a fine stand-in for a spoiler
 * and the wrong instinct for adult content, since it makes the card look
 * like an ordinary post. Neither picture is fetched when it is not drawn.
 *
 * A deleted item draws the plain card, since the row survives deletion for
 * moderation and its picture must not.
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
  const data = contentKey(id)
    ? await readCardData(async (api) => {
        const shot = (
          await api.optional<ContentResponse<ScreenshotRecord>>(
            `/screenshots/${encodeURIComponent(id)}`,
          )
        )?.data;
        if (!shot || shot.deleted_at) return null;
        const game = shot.game_slug
          ? await getGameBySlug(shot.game_slug)
          : null;
        return { shot, game };
      })
    : null;

  // The row's own kind once it is read; the address's until then.
  const clip = data ? isClip(data.shot) : page === "clip";
  const eyebrow = clip ? uiText(lang).clip : uiText(lang).shot;
  if (!data) return plainOgImage(plainCard(lang, eyebrow));

  const { shot, game } = data;
  const owner = Array.isArray(shot.profiles) ? shot.profiles[0] : shot.profiles;
  if (!owner?.username) return plainOgImage(plainCard(lang, eyebrow));
  const covered = shot.sensitive
    ? "sensitive"
    : shot.contains_spoilers
      ? "spoiler"
      : null;

  return shotCard({
    lang,
    clip,
    gameName: game?.name ?? slugTitle(shot.game_slug),
    // A covered item draws nothing of its own: not the picture, and not a
    // clip's poster, which is the same column. Not even fetched.
    picture: covered ? null : (shot.image_url ?? shot.thumbnail_url),
    // The game's cover, small beside the words or in place of a spoiler;
    // never for a sensitive item.
    cover: shot.sensitive ? null : game?.coverUrl || null,
    person: owner,
    description: covered
      ? null
      : clamp(markdownPlainText(shot.description, "caption"), 140),
    covered,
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
