import type {
  ContentResponse,
  DiaryRecord,
} from "@/features/activity/content-types";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import {
  clamp,
  ogImage,
  plainCard,
  plainOgImage,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { renderableImage } from "@/server/seo/og-image-source";
import { contentKey } from "@/shared/utils/public-id";
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { slugTitle } from "@/shared/utils/slug-title";

export const alt = "Sessão no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * The card for a diary entry link.
 *
 * The note is held back when the entry is marked as containing spoilers. An
 * unfurl is the one place somebody reads it without choosing to, which is the
 * whole point of the mark. Otherwise it is its words as its page reads them,
 * never its Markdown, cut after they are read so no marker is left open.
 *
 * A private entry gets the generic card rather than a broken one: the query
 * runs as an anonymous reader, so row level security simply returns nothing,
 * and that is the correct answer for a picture posted in a group chat.
 */
async function card(id: string, lang: UiLang): Promise<ShareDrawing> {
  const eyebrow = tri(lang, "SESSÃO", "SESSION", "SESIÓN");
  if (!contentKey(id)) return plainOgImage({ eyebrow, title: "uloggd" });

  const data = await readCardData(async (api) => {
    const entry = (
      await api.optional<ContentResponse<DiaryRecord>>(
        `/journal/entries/${encodeURIComponent(id)}`,
      )
    )?.data;
    if (!entry) return null;
    const game = (await getGamesForRows([entry]))[0];
    return {
      entry,
      gameName: game?.name ?? null,
      cover: await renderableImage(game?.coverUrl),
    };
  });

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

  const { entry, gameName, cover } = data;
  const author = Array.isArray(entry.profiles)
    ? entry.profiles[0]
    : entry.profiles;
  const hours = Math.floor((entry.minutes ?? 0) / 60);
  const minutes = (entry.minutes ?? 0) % 60;

  return ogImage({
    eyebrow,
    title: gameName ?? slugTitle(entry.game_slug),
    subtitle: author?.display_name
      ? `${author.display_name} · @${author.username}`
      : `@${author?.username ?? ""}`,
    body: entry.contains_spoilers
      ? tri(
          lang,
          "Esta sessão contém spoilers.",
          "This session contains spoilers.",
          "Esta sesión contiene spoilers.",
        )
      : clamp(markdownPlainText(entry.note, "note"), 130),
    image: cover,
    imageShape: "rounded",
    fallbackText: gameName ?? slugTitle(entry.game_slug),
    stats: entry.minutes
      ? [
          {
            value: hours ? `${hours}h ${minutes}min` : `${minutes}min`,
            label: tri(lang, "JOGADO", "PLAYED", "JUGADO"),
          },
        ]
      : [],
  });
}

/**
 * The card, through `shareImage`: from Redis when it is there, and the plain
 * card rather than a five hundred when the catalogue is rate limited or
 * briefly unreachable, since crawlers are most of this traffic and a throw
 * comes back every few seconds.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "entry", lang, subject: id },
    () => card(id, lang),
    plainCard(lang),
  );
}
