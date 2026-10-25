import { getMediaUrl } from "@/features/media/media-url";
import type {
  ProfileResponse,
  ProfileSummary,
} from "@/features/profile/profile-types";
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
import { readCardData } from "@/server/seo/og-data";
import { shareImage } from "@/server/seo/share-image";
import { resolveLocale } from "@/shared/i18n/dictionaries";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

export const alt = "Perfil no uloggd";
export const size = OG_SIZE;
export const contentType = OG_CONTENT_TYPE;

type Props = { params: Promise<{ lang: string; username: string }> };

/**
 * The card for a profile link.
 *
 * Counts come from head queries rather than from loading rows, since the card
 * needs three numbers and nothing else.
 *
 * A private profile still gets a card: hiding the existence of an account
 * whose URL someone already has protects nothing, while an empty card looks
 * like the site is broken. What it does not get is the counts, since those are
 * exactly what the setting is about.
 */
async function card(username: string, lang: UiLang): Promise<ShareDrawing> {
  const data = await readCardData(async (api) => {
    const profile = (
      await api.optional<ProfileResponse>(
        `/profiles/${encodeURIComponent(username)}`,
      )
    )?.data;
    if (!profile) return null;

    // Counts and pictures together. They were three stages in a row before,
    // and nothing in the second needs anything from the first.
    const [[games, reviews, followers], avatar] = await Promise.all([
      profile.is_private
        ? Promise.resolve([null, null, null])
        : api
            .get<{ data: ProfileSummary }>(
              `/profiles/${encodeURIComponent(username)}/summary`,
            )
            .then(({ data }) => [data.library, data.reviews, data.followers]),
      renderableImage(getMediaUrl(profile.avatar_url)),
    ]);
    return { profile, games, reviews, followers, avatar };
  });
  const profile = data?.profile;

  if (!profile)
    return plainOgImage({
      eyebrow: tri(lang, "PERFIL", "PROFILE", "PERFIL"),
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  const eyebrow = tri(lang, "PERFIL", "PROFILE", "PERFIL");

  const { games, reviews, followers, avatar } = data;

  return ogImage({
    eyebrow,
    title: profile.display_name || `@${profile.username}`,
    subtitle: `@${profile.username}`,
    // The bio's words: the card draws text, and Markdown would show its
    // markers. Read whole, then clamped.
    body: clamp(markdownPlainText(profile.bio, "bio"), 130),
    image: avatar,
    fallbackText: profile.display_name || profile.username,
    // No level and no check mark here. A share card is read at a glance in a
    // group chat, where the name, the picture and the three counts are what
    // carry it; two more marks crowded that and said nothing a stranger
    // seeing the link for the first time needed. The level also cost six
    // table reads of its own on every unfurl.
    // Organizations are squared everywhere else in the interface, and a share
    // card that rounds them would read as a different account.
    imageShape: "circle",
    stats:
      games === null
        ? []
        : [
            {
              value: String(games ?? 0),
              label: uiText(lang).games.toUpperCase(),
            },
            {
              value: String(reviews ?? 0),
              label: uiText(lang).reviews.toUpperCase(),
            },
            {
              value: String(followers ?? 0),
              label: tri(lang, "SEGUIDORES", "FOLLOWERS", "SEGUIDORES"),
            },
          ],
  });
}

/**
 * The card, through `shareImage`. Usernames are looked up without regard to
 * case, so the card is stored under the lower-cased one: `/u/Name` and
 * `/u/name` are one card.
 */
export default async function Image(props: Props) {
  const { lang: rawLang, username } = await props.params;
  const lang = resolveLocale(rawLang);
  return shareImage(
    { kind: "profile", lang, subject: username.toLowerCase() },
    () => card(username, lang),
    plainCard(lang),
  );
}
