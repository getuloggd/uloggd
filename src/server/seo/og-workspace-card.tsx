import "server-only";
import type { SocialEntry } from "@/features/activity/types";
import type { ProfileSummary } from "@/features/profile/profile-types";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import type { UiLang } from "@/shared/i18n/ui-text";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { clamp, plainCard, plainOgImage, type ShareDrawing } from "./og-card";
import { readCardData, readCardProfile, type OgApi } from "./og-data";
import {
  workspaceCard as drawWorkspace,
  workspaceEyebrow,
  type WorkspaceKind,
} from "./og-person-cards";

export type { WorkspaceKind };

/**
 * The card for one of somebody's workspaces: their library, their reviews,
 * their Galeria (shots and clips, counted together).
 *
 * One reader rather than three routes with the same body: they differ in
 * which count is read and which pictures are the art. The pictures are read
 * as a signed-out visitor reads them, so a library or a gallery the visitor
 * cannot see brings none.
 *
 * A private profile keeps its card but loses its count and its art, the same
 * rule the profile card follows: hiding the existence of an account whose URL
 * somebody already has protects nothing, while the number is exactly what
 * the setting is about. A suspended account draws the plain card.
 */
const COUNTS: Record<WorkspaceKind, "library" | "reviews" | "screenshots"> = {
  library: "library",
  reviews: "reviews",
  gallery: "screenshots",
};

async function pictures(
  api: OgApi,
  kind: WorkspaceKind,
  username: string,
): Promise<string[]> {
  const who = encodeURIComponent(username);
  if (kind === "library") {
    const { data } = await api.get<{
      data: { igdb_id: number; game_slug: string | null }[];
    }>(`/profiles/${who}/library?limit=8`);
    const games = await getGamesForRows(data);
    const byId = new Map(games.map((game) => [game.id, game.coverUrl]));
    return data.flatMap((row) => byId.get(Number(row.igdb_id)) ?? []);
  }
  if (kind === "reviews") {
    const { data } = await api.get<{ data: SocialEntry[] }>(
      `/profiles/${who}/reviews?kinds=review&limit=8`,
    );
    return data.flatMap((entry) => entry.game?.coverUrl ?? []);
  }
  // The latest shots and clips without a spoiler, and never a sensitive
  // one: the mosaic is seen by people who did not choose to open anything.
  const { data } = await api.get<{ data: ScreenshotPreview[] }>(
    `/profiles/${who}/screenshots?spoilers=safe`,
  );
  return data
    .filter((shot) => !shot.sensitive && !shot.contains_spoilers)
    .map((shot) => shot.thumbnail_url ?? shot.image_url)
    .slice(0, 4);
}

export async function workspaceCard(
  kind: WorkspaceKind,
  username: string,
  lang: UiLang,
): Promise<ShareDrawing> {
  const data = await readCardData(async (api) => {
    const profile = await readCardProfile(api, username);
    if (!profile) return null;
    if (profile.is_private) return { profile, count: null, art: [] };
    const [count, art] = await Promise.all([
      api
        .get<{ data: ProfileSummary }>(
          `/profiles/${encodeURIComponent(profile.username)}/summary`,
        )
        .then((result) => result.data[COUNTS[kind]] ?? 0),
      pictures(api, kind, profile.username),
    ]);
    return { profile, count, art };
  });
  if (!data) return plainOgImage(plainCard(lang, workspaceEyebrow(kind, lang)));
  const { profile, count, art } = data;
  return drawWorkspace({
    lang,
    kind,
    profile,
    // The bio's words, read whole and then cut: Markdown would show its
    // markers on the card.
    body: clamp(markdownPlainText(profile.bio, "bio"), 130),
    count,
    pictures: art,
  });
}
