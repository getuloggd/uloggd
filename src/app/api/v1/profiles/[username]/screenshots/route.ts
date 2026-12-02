import { z } from "zod";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { getGamesForRows } from "@/integrations/igdb/igdb";
import { readProfile } from "@/features/profile/server/api/profile-read";
import { matchesLibraryQuery } from "@/features/library/library-search";
import { segmentBefore, HANDLE } from "@/server/api/path";
import type {
  ScreenshotGalleryGame,
  ScreenshotPreview,
} from "@/features/screenshots/screenshot-types";
import { series } from "@/features/series/server/api/series";
import { slugTitle } from "@/shared/utils/slug-title";
import { plainTextField } from "@/server/api/plain-text-field";
import {
  screenshotKindColumns,
  withScreenshotKind,
} from "@/features/activity/server/api/screenshot-kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const query = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  q: z.string().trim().max(60).default(""),
  spoilers: z.enum(["all", "safe", "spoilers"]).default("all"),
  sort: z.enum(["new", "old"]).default("new"),
  game: z.string().max(100).default(""),
  kind: z.enum(["shots", "clips"]).optional(),
  // A folder's short id or uuid, or NONE for the items in no folder (the
  // root). Absent: every item, wherever it is filed.
  folder: z
    .string()
    .regex(/^(NONE|[0-9A-Za-z-]{8,64})$/)
    .optional(),
});
/** The tab a gallery is read for, as the table names the kind. */
const MEDIA_KIND = { shots: "image", clips: "video" } as const;
// The same order on every replica, whatever locale its process started in,
// and "Game 2" before "Game 10".
const byName = new Intl.Collator("en", { sensitivity: "base", numeric: true });
const label = (game: ScreenshotGalleryGame) =>
  game.name ?? slugTitle(game.game_slug);

export const GET = apiRoute({
  public: true,
  scope: "screenshots.read",
  bucket: "read",
  handle: async ({ request, identity, db }) => {
    const parsed = query.safeParse(
      Object.fromEntries(new URL(request.url).searchParams),
    );
    if (!parsed.success)
      throw new ApiFailure("invalid_request", "Invalid screenshot filters.");
    const options = parsed.data;
    return db(async (client) => {
      const profile = await readProfile(
        client,
        segmentBefore(request, 1, "username", HANDLE),
      );
      // Removed captures stay readable to moderators, for the case they
      // belong to, but they are no longer part of anybody's gallery: counted
      // here, they were tiles that opened a 404.
      const live = "profile_id = $1 and deleted_at is null";
      // The open folder (migration 0144), or the root for NONE. It narrows
      // everything below, the tabs' counts included: they count the place
      // the reader is in. An id that is not one of this gallery's folders
      // (or one the reader may not see) narrows to nothing.
      const folder = options.folder ?? null;
      const inPlace = (n: number) =>
        `($${n}::text is null or ($${n} = 'NONE' and folder_id is null)
          or folder_id = (select f.id from public.gallery_folders f
                           where f.profile_id = $1
                             and (f.public_id = $${n} or f.id::text = $${n})))`;
      // `kind` is the tab, shots or clips. It narrows everything the gallery
      // answers (the page, matching, its games, total and the spoiler
      // counts) except shot_count and clip_count, which count both kinds,
      // for the tabs themselves. Without it the gallery is both kinds, as it
      // always was.
      const mediaKind = options.kind ? MEDIA_KIND[options.kind] : null;
      const ofKind = "($2::text is null or media_kind = $2)";
      // Every game in the gallery, not only the ones on this page, so a
      // filter can offer all of them. The rows keep only an id and a slug;
      // the catalogue names them, and that name is what the list is sorted
      // by and what a search for a game is matched against.
      const played = await client.query<Omit<ScreenshotGalleryGame, "name">>(
        `select igdb_id,game_slug,count(*)::int as count from public.screenshots
          where ${live} and ${ofKind} and ${inPlace(3)} group by igdb_id,game_slug`,
        [profile.id, mediaKind, folder],
      );
      const catalogue = await getGamesForRows(played.rows);
      const names = new Map(catalogue.map((game) => [game.id, game.name]));
      const games: ScreenshotGalleryGame[] = played.rows
        .map((row) => ({
          ...row,
          name: names.get(Number(row.igdb_id)) ?? null,
        }))
        .sort(
          (a, b) =>
            byName.compare(label(a), label(b)) ||
            a.game_slug.localeCompare(b.game_slug),
        );
      const named = options.q
        ? games
            .filter(
              (game) =>
                game.name !== null &&
                matchesLibraryQuery({ name: game.name, genres: [] }, options.q),
            )
            .map((game) => game.igdb_id)
        : [];

      const pattern = options.q
        ? `%${options.q.replace(/[\\%_]/g, (char) => `\\${char}`)}%`
        : null;
      const values = [
        profile.id,
        options.spoilers === "all" ? null : options.spoilers === "spoilers",
        options.game || null,
        pattern,
        named,
        mediaKind,
        folder,
      ];
      // The slug read as words ("elden ring") finds a game the catalogue can
      // no longer name.
      const filter = `${live} and ($2::boolean is null or contains_spoilers = $2)
        and ($3::text is null or game_slug = $3)
        and ($4::text is null or description ilike $4 or game_slug ilike $4
          or replace(game_slug, '-', ' ') ilike $4 or igdb_id = any($5::int[]))
        and ($6::text is null or media_kind = $6)
        and ${inPlace(7)}`;
      // Only the owner is told who each capture is shown to. Anybody else
      // is shown only what is shown to them anyway.
      const own = identity?.profileId === profile.id;
      const [items, stats, matching] = await series(
        () =>
          client.query<
            Omit<
              ScreenshotPreview,
              "kind" | "video_url" | "duration_ms" | "description_text"
            >
          >(
            `select id,public_id,igdb_id,game_slug,image_url,thumbnail_url,thumbnail_width,thumbnail_height,
            description,contains_spoilers,sensitive,width,height,${screenshotKindColumns()},folder_id,created_at${own ? ",visibility" : ""}
          from public.screenshots where ${filter} order by created_at ${options.sort === "old" ? "asc" : "desc"},id desc limit 48 offset $8`,
            [...values, (options.page - 1) * 48],
          ),
        () =>
          client.query<{
            total: number;
            safe_count: number;
            spoiler_count: number;
            shot_count: number;
            clip_count: number;
          }>(
            `select count(*) filter(where ${ofKind})::int as total,
          count(*) filter(where ${ofKind} and not contains_spoilers)::int as safe_count,
          count(*) filter(where ${ofKind} and contains_spoilers)::int as spoiler_count,
          count(*) filter(where media_kind = 'image')::int as shot_count,
          count(*) filter(where media_kind = 'video')::int as clip_count from public.screenshots where ${live} and ${inPlace(3)}`,
            [profile.id, mediaKind, folder],
          ),
        () =>
          client.query<{ count: number }>(
            `select count(*)::int as count from public.screenshots where ${filter}`,
            values,
          ),
      );
      // The description's words for a grid's `alt` and the studio's labels,
      // which are drawn in the browser, where Markdown is not read.
      const rows: ScreenshotPreview[] = items.rows.map((row) => ({
        ...withScreenshotKind(row),
        description_text: plainTextField(row.description, "caption"),
      }));
      const ids = rows.map((row) => row.id);
      const [likes, comments] = ids.length
        ? await series(
            () =>
              client.query(
                "select * from public.get_content_likes(target_type => 'screenshot',target_ids => $1::uuid[])",
                [ids],
              ),
            () =>
              client.query(
                "select * from public.get_content_comment_counts(target_type => 'screenshot',target_ids => $1::uuid[])",
                [ids],
              ),
          )
        : [{ rows: [] }, { rows: [] }];
      const answer = {
        data: rows,
        ...stats.rows[0],
        matching: matching.rows[0].count,
        games,
        likes: likes.rows,
        comments: comments.rows,
      };
      // `games=1` adds the catalogue entry for every shot on this page. The
      // rows carry an igdb id and the gallery draws a game's name and cover, so
      // asked separately the second request cannot start until the first has
      // answered, and nothing can be drawn until both have. The page's games
      // are among the gallery's, which were looked up above.
      if (new URL(request.url).searchParams.get("games") !== "1") return answer;
      const onPage = new Set(rows.map((row) => Number(row.igdb_id)));
      return {
        ...answer,
        catalog: catalogue.filter((game) => onPage.has(game.id)),
      };
    });
  },
});
