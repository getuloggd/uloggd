import type { Client, Pool } from "pg";
import { isExactReleaseDay } from "@/features/library/release-calendar";

const HOUR = 3_600;

/**
 * Tells people a game on their wishlist is out, from the catalogue worker
 * once an hour under its lease (scripts/catalog/sync-catalog.mts).
 *
 * A game counts from noon UTC of its release day (morning in the Americas,
 * afternoon in Europe) and for a day and a half after, so a missed turn or
 * two still catches it; private.notify_wishlist_releases keeps each notice
 * to once per person and game (0152). Only a real day is announced: a
 * year's or a quarter's placeholder date is not (`isExactReleaseDay`).
 */
export async function notifyWishlistReleases(
  main: Client,
  catalog: Pool,
  nowMs = Date.now(),
) {
  const until = Math.floor(nowMs / 1000) - 12 * HOUR;
  const from = until - 36 * HOUR;
  const { rows } = await catalog.query<{
    id: string;
    name: string;
    first_release_date: string;
  }>(
    `select id, name, first_release_date from catalog.games
      where first_release_date between $1 and $2`,
    [from, until],
  );
  const releases = rows
    .filter((row) => isExactReleaseDay(Number(row.first_release_date)))
    .map((row) => ({ igdb_id: Number(row.id), name: row.name }));
  if (!releases.length) return { released: 0, written: 0 };
  const {
    rows: [{ written }],
  } = await main.query<{ written: number }>(
    "select private.notify_wishlist_releases($1::jsonb) as written",
    [JSON.stringify(releases)],
  );
  return { released: releases.length, written: Number(written) };
}
