import "server-only";
import type { PoolClient } from "pg";

/**
 * The games the reader of a search has already said something about, by
 * shelf, so the catalogue can be filtered by them ("Jogados", "Na
 * biblioteca", "Não jogados", hiding ignored games).
 *
 * Each set is the library page's own filter of the same name, as the profile
 * summary counts them (`profile-read.ts`), so a chip on the search page and
 * the shelf it is named after hold the same games:
 *
 * - `played` is the COMPLETED status, the "Jogados" shelf. A game played
 *   again is still in it; paused, dropped and in-progress games have shelves
 *   of their own and are not.
 * - `library` is every game with a library row, whatever its state, which is
 *   what the library page's "all" and the profile's library count hold.
 * - `wishlist` is the flag or the status that came before it.
 * - `ignored` is `ignored_games`, the games somebody decided not to play.
 *
 * Ids are IGDB ids, ascending and without repeats.
 */
export type ViewerGameSets = {
  played: number[];
  library: number[];
  wishlist: number[];
  ignored: number[];
};

/**
 * Whose games is the transaction's own identity, never a parameter.
 *
 * `user_games` is readable by other people when its owner's library is public
 * (or for followers), so a reader that took a profile id would answer with
 * somebody else's shelves to anyone who named them, and a viewer filter is
 * only ever about the person asking. Pinned to `private.current_profile_id()`,
 * the statement can only return the caller's own rows: an anonymous request
 * has no id and gets four empty sets, and a stranger gets their own (empty or
 * not), whatever profile they had in mind. RLS still applies on top, so a
 * client switched to the wrong role reads less, never more.
 *
 * One index-only scan of the caller's rows
 * (`user_games_profile_igdb_card_state_idx` carries the status and the flags)
 * and one of their ignored games' primary key. Not capped: a filter that saw
 * only part of a library would be a wrong answer that looks right.
 */
export const VIEWER_GAME_SETS = `select
    coalesce(array_agg(g.igdb_id order by g.igdb_id)
      filter (where g.status = 'COMPLETED'), '{}') as played,
    coalesce(array_agg(g.igdb_id order by g.igdb_id), '{}') as library,
    coalesce(array_agg(g.igdb_id order by g.igdb_id)
      filter (where g.wishlist or g.status = 'WISHLIST'), '{}') as wishlist,
    coalesce((select array_agg(i.igdb_id order by i.igdb_id)
        from public.ignored_games i
       where i.profile_id = (select private.current_profile_id())), '{}') as ignored
  from public.user_games g
 where g.profile_id = (select private.current_profile_id())`;

/**
 * Reads the caller's sets through the request's own transaction: the `db`
 * of `apiRoute` (or `asOwner`, the same transaction `ownedDatabase` opens),
 * which runs as `uloggd_authenticated` with the session's or the API key's
 * owner as the identity, or as `uloggd_anon` with none. Never pass a client
 * that runs as the backend role or as a superuser: the statement would still
 * answer only for the transaction's identity, but RLS would no longer be the
 * second check.
 *
 * Whether the caller may ask at all (a session, or a key holding
 * `library.read`) is the route's decision, made before this runs. The sets
 * are the viewer's private data: an answer built from them is never stored
 * in a shared cache, and neither they nor a hash of them go into a cache key
 * or a log line.
 */
export async function readViewerGameSets(
  client: Pick<PoolClient, "query">,
): Promise<ViewerGameSets> {
  const { rows } = await client.query<ViewerGameSets>(VIEWER_GAME_SETS);
  const row = rows[0];
  return {
    played: row.played.map(Number),
    library: row.library.map(Number),
    wishlist: row.wishlist.map(Number),
    ignored: row.ignored.map(Number),
  };
}
