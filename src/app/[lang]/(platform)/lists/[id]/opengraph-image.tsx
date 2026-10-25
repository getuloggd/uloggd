import { getMediaUrl } from "@/features/media/media-url";
import type {
  ProfileResponse,
  ProfileSummary,
} from "@/features/profile/profile-types";
import type {
  ListResponse,
  TierlistResponse,
} from "@/features/activity/content-types";
import {
  clamp,
  ogImage,
  plainCard,
  plainOgImage,
  OG_CONTENT_TYPE,
  OG_SIZE,
  type ShareDrawing,
} from "@/server/seo/og-card";
import { coverStrip, renderableImage } from "@/server/seo/og-image-source";
import { tierlistImage } from "@/server/seo/og-tierlist-card";
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { contentKey } from "@/shared/utils/public-id";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

export const alt = "Lista no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; id: string }> };

/**
 * The card for a list link.
 *
 * A private list resolves to nothing through the ordinary client, so it draws
 * the generic card rather than its name. That is the same rule the page
 * follows, reached the same way, rather than a second copy of the check.
 */
async function card(id: string, lang: UiLang): Promise<ShareDrawing> {
  const key = contentKey(id);
  const eyebrow = tri(lang, "LISTA", "LIST", "LISTA");

  if (!key) {
    const index = await readCardData(async (api) => {
      const profile = (
        await api.optional<ProfileResponse>(
          `/profiles/${encodeURIComponent(id)}`,
        )
      )?.data;
      if (!profile?.username) return null;
      const [{ data: summary }, avatar] = await Promise.all([
        api.get<{ data: ProfileSummary }>(
          `/profiles/${encodeURIComponent(id)}/summary`,
        ),
        renderableImage(getMediaUrl(profile.avatar_url)),
      ]);
      const count = summary.lists;
      return { profile, count: count ?? 0, avatar };
    });
    if (index) {
      const name = index.profile.display_name || `@${index.profile.username}`;
      return ogImage({
        eyebrow: uiText(lang).lists.toUpperCase(),
        title: tri(
          lang,
          `Listas de ${name}`,
          `${name}'s lists`,
          `Listas de ${name}`,
        ),
        subtitle: `@${index.profile.username}`,
        image: index.avatar,
        fallbackText: name,
        imageShape: "circle",
        stats: [
          {
            value: String(index.count),
            label: uiText(lang).lists.toUpperCase(),
          },
        ],
      });
    }
  }

  const data = key
    ? await readCardData(async (api) => {
        const list = (
          await api.optional<ListResponse>(`/lists/${encodeURIComponent(id)}`)
        )?.data;
        if (!list) return null;
        const owner = Array.isArray(list.profiles)
          ? list.profiles[0]
          : list.profiles;
        const avatarUrl = getMediaUrl(owner?.avatar_url);
        if (list.kind === "TIERLIST") {
          // The board and the author's picture side by side (the picture used
          // to be awaited first), then the covers: at most 24, fetched
          // together at the size drawn and put together a row at a time, so
          // the renderer fetches nothing itself. The author is drawn at 48
          // points here.
          const [{ data: tier }, avatar] = await Promise.all([
            api.get<TierlistResponse>(`/lists/${list.public_id}/tiers`),
            renderableImage(avatarUrl, { width: 96, height: 96 }),
          ]);
          const rows = await Promise.all(
            tier.tiers.slice(0, 4).map(async (row) => ({
              label: row.label,
              color: row.color,
              covers: await coverStrip(
                tier.items
                  .filter((item) => item.tierId === row.id)
                  .slice(0, 6)
                  .map((item) => item.coverUrl),
              ),
            })),
          );
          return {
            list,
            avatar,
            preview: { count: tier.rankedCount, rows },
          };
        }
        return {
          list,
          avatar: await renderableImage(avatarUrl),
          preview: null,
        };
      })
    : null;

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

  const { list, avatar, preview } = data;
  const owner = Array.isArray(list.profiles) ? list.profiles[0] : list.profiles;
  const count = Array.isArray(list.items) ? list.items.length : 0;
  // The description's words, read before the cut so the cut never leaves a
  // marker open.
  const description = markdownPlainText(list.description, "caption");

  if (preview) {
    const author = owner?.display_name || owner?.username || "uloggd";
    return tierlistImage({
      title: list.name,
      body: clamp(description, 105),
      author,
      authorHandle: owner?.username ?? "uloggd",
      authorImage: avatar,
      verified: Boolean(owner?.verified),
      rows: preview.rows,
      gameCount: preview.count,
      gamesLabel: uiText(lang).games.toUpperCase(),
      emptyLabel: tri(
        lang,
        "Tierlist ainda vazia",
        "Tier list is still empty",
        "Tierlist todavía vacía",
      ),
    });
  }

  return ogImage({
    // `kind` was not selected, so every tierlist unfurled as "LIST" and every
    // ranked tierlist as "RANKING". The card has to name the thing the link
    // opens, or the preview is telling people something the page contradicts.
    eyebrow: list.ranked ? tri(lang, "RANKING", "RANKING", "RANKING") : eyebrow,
    title: list.name,
    subtitle:
      `${uiText(lang).by} ` +
      (owner?.display_name || `@${owner?.username ?? ""}`),
    body: clamp(description, 140),
    image: avatar,
    fallbackText: owner?.display_name || owner?.username || list.name,
    imageShape: "circle",
    stats: [
      {
        value: String(count),
        label: uiText(lang).games.toUpperCase(),
      },
    ],
  });
}

/**
 * The card, through `shareImage`. A list's address is its public id; a
 * username in its place is that person's shelf of lists, a different card
 * kept for less time, told apart from the address alone.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, id } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    contentKey(id)
      ? { kind: "list", lang, subject: id }
      : { kind: "lists-shelf", lang, subject: id.toLowerCase() },
    () => card(id, lang),
    plainCard(lang),
  );
}
