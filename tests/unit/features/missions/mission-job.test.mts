import assert from "node:assert/strict";
import test from "node:test";
import type { Client, Pool } from "pg";
import { runMissionTurn } from "@/features/missions/server/mission-job.ts";

/**
 * The worker's Missões turn, against stand-in databases: what it asks the
 * main database and the catalogue, and that a catalogue that does not
 * answer still lets the notices go out.
 */

function main(due: number[]) {
  const calls: { sql: string; values?: unknown[] }[] = [];
  const client = {
    query: async (sql: string, values?: unknown[]) => {
      calls.push({ sql, values });
      if (sql.includes("mission_genre_games_due"))
        return { rows: due.map((igdb_id) => ({ igdb_id })) };
      if (sql.includes("record_mission_game_genres"))
        return {
          rows: [{ copied: (JSON.parse(String(values?.[0])) as []).length }],
        };
      if (sql.includes("notify_mission_rewards"))
        return { rows: [{ written: 2 }] };
      if (sql.includes("notify_mission_streak_risk"))
        return { rows: [{ written: 3 }] };
      throw new Error(`unexpected: ${sql}`);
    },
  };
  return { client: client as unknown as Client, calls };
}

test("copies the genres the catalogue has, then sends both notices", async () => {
  const db = main([101, 102]);
  const asked: unknown[] = [];
  const catalog = {
    query: async (_sql: string, values: unknown[]) => {
      asked.push(values[0]);
      return { rows: [{ id: "101", genre_ids: [12, 31] }] };
    },
  } as unknown as Pool;
  const report = await runMissionTurn(db.client, catalog);
  assert.deepEqual(asked, [[101, 102]]);
  const record = db.calls.find((call) =>
    call.sql.includes("record_mission_game_genres"),
  );
  assert.deepEqual(JSON.parse(String(record?.values?.[0])), [
    { igdb_id: 101, genre_ids: [12, 31] },
  ]);
  assert.deepEqual(report, {
    genres: { due: 2, copied: 1 },
    rewards: 2,
    risk: 3,
  });
});

test("nothing due asks the catalogue nothing", async () => {
  const db = main([]);
  const catalog = {
    query: async () => {
      throw new Error("the catalogue was asked");
    },
  } as unknown as Pool;
  const report = await runMissionTurn(db.client, catalog);
  assert.deepEqual(report.genres, { due: 0, copied: 0 });
});

test("a catalogue that fails still lets the notices go out", async () => {
  const db = main([101]);
  const catalog = {
    query: async () => {
      throw new Error("catalogue down");
    },
  } as unknown as Pool;
  const warn = console.warn;
  console.warn = () => {};
  try {
    const report = await runMissionTurn(db.client, catalog);
    assert.deepEqual(report.genres, { due: 0, copied: 0, failed: true });
    assert.equal(report.rewards, 2);
    assert.equal(report.risk, 3);
  } finally {
    console.warn = warn;
  }
});
