import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback } from "./harness.mts";
import {
  YEAR_LIBRARY,
  yearLibraryParameters,
} from "../../src/features/stats/server/api/year-library";

/**
 * "Played in YEAR" counts games played, not rows touched.
 *
 * The year route listed every library row added or edited in the year, and
 * the page and the share card counted all of them as played: a wishlist
 * entry, a backlog entry and a game rated again were each a game played that
 * year, and a wishlisted game could become the game of the year. The rows are
 * still listed (the page counts additions), and each now says whether it is
 * a game played in the year.
 */

const skip = hasDatabase ? false : "DIRECT_URL is not set";

test(
  "only a game finished, started, added played or being played counts",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const owner = await makeProfile(tx, { role: "USER" });
      const add = (
        game: number,
        fields: {
          status: string;
          playing?: boolean;
          wishlist?: boolean;
          backlog?: boolean;
          started?: string | null;
          completed?: string | null;
          created: string;
          updated: string;
        },
      ) =>
        tx.query(
          `insert into public.user_games
           (profile_id, igdb_id, game_slug, status, playing, wishlist, backlog,
            started_at, completed_at, created_at, updated_at)
         values ($1, $2::int, 'game-' || $2::int, $3::public."GameStatus", $4, $5, $6,
                 $7::date, $8::date, $9::timestamptz, $10::timestamptz)`,
          [
            owner,
            game,
            fields.status,
            fields.playing ?? false,
            fields.wishlist ?? false,
            fields.backlog ?? false,
            fields.started ?? null,
            fields.completed ?? null,
            fields.created,
            fields.updated,
          ],
        );

      // Added to the wishlist and to the backlog during the year: moved, not played.
      await add(1, {
        status: "WISHLIST",
        wishlist: true,
        created: "2025-04-01T10:00:00Z",
        updated: "2025-04-01T10:00:00Z",
      });
      await add(2, {
        status: "BACKLOG",
        backlog: true,
        created: "2025-05-01T10:00:00Z",
        updated: "2025-05-01T10:00:00Z",
      });
      // Finished in 2019, rated again in 2025: moved, not played in 2025.
      await add(3, {
        status: "COMPLETED",
        completed: "2019-06-01",
        created: "2019-01-01T10:00:00Z",
        updated: "2025-06-01T10:00:00Z",
      });
      // Finished in the year.
      await add(4, {
        status: "COMPLETED",
        completed: "2025-07-01",
        created: "2024-01-01T10:00:00Z",
        updated: "2025-07-01T10:00:00Z",
      });
      // Started in the year.
      await add(5, {
        status: "DROPPED",
        started: "2025-02-01",
        created: "2024-01-01T10:00:00Z",
        updated: "2025-03-01T10:00:00Z",
      });
      // Added in the year already played, with no dates (an import does this).
      await add(6, {
        status: "COMPLETED",
        created: "2025-08-01T10:00:00Z",
        updated: "2025-08-01T10:00:00Z",
      });
      // Marked as being played and last changed in the year.
      await add(7, {
        status: "BACKLOG",
        playing: true,
        created: "2023-01-01T10:00:00Z",
        updated: "2025-09-01T10:00:00Z",
      });
      // Nothing happened to it in the year at all: not listed.
      await add(8, {
        status: "COMPLETED",
        completed: "2020-01-01",
        created: "2020-01-01T10:00:00Z",
        updated: "2020-01-01T10:00:00Z",
      });

      await tx.become("authenticated", owner);
      const rows = await tx.query<{
        igdb_id: number;
        added: boolean;
        played: boolean;
      }>(YEAR_LIBRARY, yearLibraryParameters(owner, 2025));
      const byGame = new Map(rows.map((row) => [row.igdb_id, row]));

      assert.deepEqual(
        [...byGame.keys()].sort((a, b) => a - b),
        [1, 2, 3, 4, 5, 6, 7],
      );
      const played = rows
        .filter((row) => row.played)
        .map((row) => row.igdb_id)
        .sort((a, b) => a - b);
      assert.deepEqual(played, [4, 5, 6, 7]);
      // Added still says what it said: the wishlist entry was added that year.
      assert.equal(byGame.get(1)?.added, true);
      assert.equal(byGame.get(3)?.added, false);
      // Always a boolean, never null: a missing date is not a maybe, and a
      // null would sort first.
      assert.ok(rows.every((row) => typeof row.played === "boolean"));
      // Played rows come first, so a cap would cut wishlist entries before them.
      assert.ok(rows.slice(0, 4).every((row) => row.played));
    });
  },
);
