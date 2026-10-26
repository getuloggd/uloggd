import type {
  ContentResponse,
  DiaryRecord,
} from "@/features/activity/content-types";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { clamp, plainCard, plainOgImage } from "@/server/seo/og-card";
import { entryCard } from "@/server/seo/og-content-cards";
import { readCardData } from "@/server/seo/og-data";
import { cardImageMetadata } from "@/server/seo/og-route";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { contentKey } from "@/shared/utils/public-id";
import { slugTitle } from "@/shared/utils/slug-title";

// Drawn on each request and kept in Redis, never prerendered by Next
// (docs/operations/share-images.md, "Never prerendered").
export const dynamic = "force-dynamic";

type Params = { lang: string; id: string };

export function generateImageMetadata({ params }: { params: Params }) {
  const lang = resolveLocale(params.lang);
  return cardImageMetadata(
    tri(
      lang,
      "Sessão de jogo no uloggd: capa, tempo jogado e autor",
      "A play session on uloggd: cover, time played and author",
      "Sesión de juego en uloggd: portada, tiempo jugado y autor",
    ),
  );
}

/**
 * The card for a session link: the game, the day, how long, and the note.
 *
 * The note is held back when the session is marked as containing spoilers or
 * as sensitive. An unfurl is the one place somebody reads it without choosing
 * to, which is the whole point of the marks. Otherwise it is its words as its
 * page reads them, never its Markdown.
 *
 * A private session draws the plain card: the read runs as an anonymous
 * reader, so row level security returns nothing, and that is the correct
 * answer for a picture posted in a group chat.
 */
export default async function Image(props: { params: Promise<Params> }) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  const eyebrow = tri(lang, "Sessão", "Session", "Sesión");
  return shareImage(
    { kind: "entry", lang, subject: id },
    async () => {
      const data = contentKey(id)
        ? await readCardData(async (api) => {
            const entry = (
              await api.optional<ContentResponse<DiaryRecord>>(
                `/journal/entries/${encodeURIComponent(id)}`,
              )
            )?.data;
            if (!entry) return null;
            return { entry, game: (await getGamesForRows([entry]))[0] };
          })
        : null;
      if (!data) return plainOgImage(plainCard(lang, eyebrow));
      const { entry, game } = data;
      const owner = Array.isArray(entry.profiles)
        ? entry.profiles[0]
        : entry.profiles;
      if (!owner?.username) return plainOgImage(plainCard(lang, eyebrow));
      const covered = entry.sensitive
        ? "sensitive"
        : entry.contains_spoilers
          ? "spoiler"
          : null;
      return entryCard({
        lang,
        gameName: game?.name ?? slugTitle(entry.game_slug),
        cover: game?.coverUrl || null,
        person: owner,
        playedOn: entry.played_on ?? null,
        minutes: entry.minutes,
        note: covered
          ? null
          : clamp(markdownPlainText(entry.note, "note"), 130),
        covered,
      });
    },
    plainCard(lang, eyebrow),
  );
}
