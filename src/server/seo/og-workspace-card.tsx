import "server-only";
import { clamp, ogResponse } from "./og-card";
import { renderableImage } from "./og-image-source";
import { cachedCardData } from "./og-data";
import type {
  ProfileResponse,
  ProfileSummary,
} from "@/features/profile/profile-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * The card for one of somebody's workspaces: their library, their reviews,
 * their Galeria (shots and clips, counted together).
 *
 * One builder rather than three routes with the same body. They differ only in
 * which table is counted and what the eyebrow says, and three copies of a card
 * is how three cards end up looking like three different sites.
 *
 * A private profile keeps its card but loses its count, the same rule the
 * profile card follows: hiding the existence of an account whose URL somebody
 * already has protects nothing, while the number is exactly what the setting
 * is about.
 */
export type WorkspaceKind = "library" | "reviews" | "gallery";

const WORKSPACES: Record<
  WorkspaceKind,
  {
    summary: "library" | "reviews" | "screenshots";
    eyebrow: (lang: UiLang) => string;
    label: (lang: UiLang) => string;
  }
> = {
  library: {
    summary: "library",
    eyebrow: (lang) => tri(lang, "BIBLIOTECA", "LIBRARY", "BIBLIOTECA"),
    label: (lang) => tri(lang, "JOGOS", "GAMES", "JUEGOS"),
  },
  reviews: {
    summary: "reviews",
    eyebrow: (lang) => tri(lang, "AVALIAÇÕES", "REVIEWS", "RESEÑAS"),
    label: (lang) => tri(lang, "AVALIAÇÕES", "REVIEWS", "RESEÑAS"),
  },
  gallery: {
    summary: "screenshots",
    eyebrow: (lang) => tri(lang, "GALERIA", "GALLERY", "GALERÍA"),
    label: (lang) => tri(lang, "MOMENTOS", "MOMENTS", "MOMENTOS"),
  },
};

export async function workspaceCard(
  kind: WorkspaceKind,
  username: string,
  lang: UiLang,
) {
  const workspace = WORKSPACES[kind];
  const eyebrow = workspace.eyebrow(lang);
  const data = await cachedCardData(
    ["workspace", kind, username],
    async (api) => {
      const profile = (
        await api.optional<ProfileResponse>(
          `/profiles/${encodeURIComponent(username)}`,
        )
      )?.data;
      if (!profile) return null;
      const [count, avatar] = await Promise.all([
        profile.is_private
          ? Promise.resolve(null)
          : api
              .get<{ data: ProfileSummary }>(
                `/profiles/${encodeURIComponent(username)}/summary`,
              )
              .then((result) => result.data[workspace.summary]),
        renderableImage(profile.avatar_url),
      ]);
      return { profile, count, avatar };
    },
  );
  const profile = data?.profile;
  if (!profile)
    return ogResponse({
      eyebrow,
      title: "uloggd",
      body: tri(
        lang,
        "Diário e comunidade de jogos.",
        "A game journal and community.",
        "Diario y comunidad de juegos.",
      ),
    });

  const { count, avatar } = data;

  return ogResponse({
    eyebrow,
    title: profile.display_name || `@${profile.username}`,
    subtitle: `@${profile.username}`,
    // The bio's words, read whole and then clamped: Markdown would show
    // its markers on the card.
    body: clamp(markdownPlainText(profile.bio, "bio"), 130),
    image: avatar,
    fallbackText: profile.display_name || profile.username,
    // Organizations are squared everywhere else in the interface, and a card
    // that rounds them would read as a different account.
    imageShape: "circle",
    stats:
      count === null
        ? []
        : [{ value: String(count ?? 0), label: workspace.label(lang) }],
  });
}
