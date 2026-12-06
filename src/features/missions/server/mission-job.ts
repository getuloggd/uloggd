import type { Client, Pool } from "pg";

/**
 * Missões' turn in the catalogue worker, once an hour under its lease
 * (scripts/catalog/sync-catalog.mts, runMissions), on the main database as
 * uloggd_backend, the only role the functions are granted to (0160).
 *
 * 1. Genres for the genre challenges: the games finished during one that
 *    have no copied genres yet are looked up in the catalogue database,
 *    which the main one cannot read, and their genres copied across. A game
 *    the catalogue does not have is left for the next turn.
 * 2. Rewards to claim: what people reached is written down and each reward
 *    not paid yet is told once.
 * 3. The streak at risk: only between 20:00 and 22:00 in São Paulo, which
 *    the database checks itself, so an hourly turn tells it once or twice
 *    in the window and the ledger keeps it to once a day.
 *
 * Every step is safe to repeat: a turn run again by another replica after
 * a lease expired writes nothing more. The genres go first and on their
 * own, so a catalogue that does not answer still lets the notices go out.
 */
export async function runMissionTurn(main: Client, catalog: Pool) {
  const genres = await copyGenres(main, catalog).catch((error: unknown) => {
    console.warn(
      `[missions] genres not copied: ${error instanceof Error ? error.message : String(error)}`,
    );
    return { due: 0, copied: 0, failed: true };
  });
  const {
    rows: [rewards],
  } = await main.query<{ written: number }>(
    "select private.notify_mission_rewards() as written",
  );
  const {
    rows: [risk],
  } = await main.query<{ written: number }>(
    "select private.notify_mission_streak_risk() as written",
  );
  return {
    genres,
    rewards: Number(rewards.written),
    risk: Number(risk.written),
  };
}

async function copyGenres(main: Client, catalog: Pool) {
  const { rows: due } = await main.query<{ igdb_id: number }>(
    "select igdb_id from private.mission_genre_games_due()",
  );
  if (!due.length) return { due: 0, copied: 0 };
  const { rows } = await catalog.query<{ id: string; genre_ids: number[] }>(
    "select id, genre_ids from catalog.games where id = any($1::bigint[])",
    [due.map((row) => row.igdb_id)],
  );
  if (!rows.length) return { due: due.length, copied: 0 };
  const {
    rows: [{ copied }],
  } = await main.query<{ copied: number }>(
    "select private.record_mission_game_genres($1::jsonb) as copied",
    [
      JSON.stringify(
        rows.map((row) => ({
          igdb_id: Number(row.id),
          genre_ids: row.genre_ids ?? [],
        })),
      ),
    ],
  );
  return { due: due.length, copied: Number(copied) };
}
