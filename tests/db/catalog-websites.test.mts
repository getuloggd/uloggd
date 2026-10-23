import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Client, Pool } from "pg";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { isOfficialWebsiteTypeName } from "../../src/integrations/igdb/catalog-websites";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
import { catalogStatus } from "../../src/features/catalog/sync/catalog-status";
import type {
  GameWebsites,
  OfficialGamesByHost,
} from "../../src/features/catalog/server/game-websites";
import {
  readMigrations,
  applyMigrations,
} from "../../scripts/db/migration-runner";

/**
 * `catalog.game_websites` against a real PostgreSQL: the dates a link is
 * first seen and typed, kept by the games upsert in its own transaction.
 * Runs only against a local database (CATALOG_TEST_DATABASE_URL, from the
 * guarded test environment).
 */
const url = process.env.CATALOG_TEST_DATABASE_URL;
const BASE = 930_000_000;
const MIGRATION = "db/catalog/0007_game_websites.sql";

const game = (
  n: number,
  websites: Record<string, unknown>[] | undefined,
  over: Record<string, unknown> = {},
) =>
  ({
    id: BASE + n,
    name: `Website fixture ${n}`,
    slug: `fixture-websites-${n}`,
    summary: "A game.",
    cover: { image_id: "cover" },
    game_type: 0,
    updated_at: 100,
    ...(websites ? { websites } : {}),
    ...over,
  }) as unknown as CatalogDocument;

const A = "https://a.example/";
const B = "https://b.example/";
const C = "https://c.example/";

type Link = {
  url: string;
  host: string;
  igdb_website_id: number | null;
  type: number | null;
  trusted: boolean | null;
  first_seen_basis: string;
  type_since_basis: string | null;
  first_seen_at: string;
  present_since: string;
  type_since: string | null;
  type_observed_at: string | null;
  removed_at: string | null;
  version: string;
};

/** A game's links by URL, timestamps as PostgreSQL wrote them (microseconds). */
async function links(pool: Pool, n: number) {
  const { rows } = await pool.query<Link>(
    `select url, host, igdb_website_id::int, type, trusted, first_seen_basis, type_since_basis,
       to_json(first_seen_at)#>>'{}' as first_seen_at, to_json(present_since)#>>'{}' as present_since,
       to_json(type_since)#>>'{}' as type_since, to_json(type_observed_at)#>>'{}' as type_observed_at,
       to_json(removed_at)#>>'{}' as removed_at, xmin::text as version
     from catalog.game_websites where game_id = $1`,
    [BASE + n],
  );
  return Object.fromEntries(rows.map((row) => [row.url, row]));
}

const clock = async (pool: Pool) =>
  (
    await pool.query<{ at: string }>(
      "select to_json(clock_timestamp())#>>'{}' as at",
    )
  ).rows[0].at;

/** `at` fell inside [from, to]; milliseconds are enough for a write window. */
function within(at: string | null, from: string, to: string, what: string) {
  assert(at, `${what} is set`);
  const value = Date.parse(at);
  assert(
    value >= Date.parse(from) && value <= Date.parse(to),
    `${what} (${at}) is the write's time, between ${from} and ${to}`,
  );
}

/** A game as a build before website tracking left it, written long ago. */
async function storedLongAgo(pool: Pool, document: CatalogDocument) {
  const older = new PostgresCatalogRepository(pool, 3);
  assert.equal((await older.upsert([document])).written, 1);
  const { rows } = await pool.query<{ at: string }>(
    `update catalog.games set refreshed_at = refreshed_at - interval '400 days'
     where id = $1 returning to_json(refreshed_at)#>>'{}' as at`,
    [document.id],
  );
  return rows[0].at;
}

/**
 * The order every write keeps, whatever the clocks of two racing writes:
 * first seen, then the current presence, then its type, then when uloggd saw
 * that type.
 */
async function assertDatesInOrder(pool: Pool) {
  const { rows } = await pool.query(
    `select game_id, url from catalog.game_websites
     where game_id > $1 and game_id < $1 + 1000
       and not (present_since >= first_seen_at
         and (type is null or (type_since >= present_since and type_observed_at >= type_since))
         and (removed_at is null or removed_at >= present_since))`,
    [BASE],
  );
  assert.deepEqual(rows, [], "dates out of order");
}

const cleanup = (pool: Pool) =>
  Promise.all([
    pool.query(
      "delete from catalog.game_websites where game_id > $1 and game_id < $1 + 1000",
      [BASE],
    ),
    pool.query("delete from catalog.games where id > $1 and id < $1 + 1000", [
      BASE,
    ]),
  ]);

async function withCatalog(
  body: (pool: Pool, repo: PostgresCatalogRepository) => Promise<void>,
) {
  assert(["localhost", "127.0.0.1"].includes(new URL(url!).hostname));
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await applyMigrations(client, await readMigrations("db/catalog"));
  } finally {
    await client.end();
  }
  const pool = new Pool({ connectionString: url, max: 3 });
  try {
    await cleanup(pool);
    await body(pool, new PostgresCatalogRepository(pool));
    await assertDatesInOrder(pool);
  } finally {
    await cleanup(pool);
    await pool.end();
  }
}

test(
  "0007 runs twice, admits website_types and lets the runtime role keep no history away",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const sql = await readFile(MIGRATION, "utf8");
      const client = await pool.connect();
      try {
        await client.query("begin");
        // Already applied by the runner; twice more must change nothing.
        await client.query(sql);
        await client.query(sql);
        const { rows } = await client.query<{ name: string }>(
          `select indexname as name from pg_indexes
           where schemaname = 'catalog' and tablename = 'game_websites'`,
        );
        assert.deepEqual(rows.map((row) => row.name).sort(), [
          "game_websites_official_host",
          "game_websites_pkey",
        ]);
        await client.query("rollback");
      } finally {
        client.release();
      }

      const written = await repo.upsertEntities("website_types", [
        { id: 1, type: "Official Website", checksum: "fixture-0007" },
        { id: 13, type: "Steam", checksum: "fixture-0007" },
      ]);
      try {
        assert.equal(written.written, 2, "website_types passes the kind check");
        const { rows } = await pool.query<{ name: string }>(
          "select name from catalog.entities where kind = 'website_types' and id = 1",
        );
        assert(isOfficialWebsiteTypeName(rows[0].name));
      } finally {
        await pool.query(
          "delete from catalog.entities where kind = 'website_types' and payload->>'checksum' = 'fixture-0007'",
        );
      }

      const { rows: privileges } = await pool.query(
        `select has_table_privilege('uloggd_catalog', 'catalog.game_websites', 'SELECT') as can_select,
           has_table_privilege('uloggd_catalog', 'catalog.game_websites', 'INSERT') as can_insert,
           has_table_privilege('uloggd_catalog', 'catalog.game_websites', 'UPDATE') as can_update,
           has_table_privilege('uloggd_catalog', 'catalog.game_websites', 'DELETE') as can_delete`,
      );
      assert.deepEqual(privileges[0], {
        can_select: true,
        can_insert: true,
        can_update: true,
        can_delete: false,
      });
      const role = await pool.connect();
      try {
        await role.query("begin");
        await role.query("set local role uloggd_catalog");
        await assert.rejects(
          role.query("delete from catalog.game_websites where game_id = $1", [
            BASE + 1,
          ]),
          (error: { code?: string }) => error.code === "42501",
        );
      } finally {
        await role.query("rollback");
        role.release();
      }
    }),
);

test(
  "a game first written under policy 4 has its links observed, normalised and typed now",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const from = await clock(pool);
      await repo.upsert([
        game(1, [
          { id: 12, url: "https://A.example.", type: 13 },
          { id: 10, url: "https://a.example", type: 1, trusted: true },
          { id: 11, url: "ftp://a.example/file" },
          { id: 14, url: "https://b.example/page?x=1" },
        ]),
      ]);
      const to = await clock(pool);
      const rows = await links(pool, 1);
      assert.deepEqual(Object.keys(rows).sort(), [
        A,
        "https://b.example/page?x=1",
      ]);
      const a = rows[A];
      assert.equal(a.host, "a.example");
      assert.equal(a.igdb_website_id, 10, "the oldest IGDB entry speaks");
      assert.equal(a.type, 1);
      assert.equal(a.trusted, true);
      assert.equal(a.first_seen_basis, "observed");
      assert.equal(a.type_since_basis, "observed");
      within(a.first_seen_at, from, to, "first_seen_at");
      assert.equal(a.present_since, a.first_seen_at);
      assert.equal(a.type_since, a.first_seen_at);
      assert.equal(a.type_observed_at, a.first_seen_at);
      assert.equal(a.removed_at, null);
      const untyped = rows["https://b.example/page?x=1"];
      assert.equal(untyped.type, null);
      assert.equal(untyped.type_since, null);
      assert.equal(untyped.type_since_basis, null);
      assert.equal(untyped.type_observed_at, null);
    }),
);

test(
  "a type past the integer column is written as unknown, and the rest of the batch goes in",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      // One bad link once rolled back every game of its batch, on every
      // retry. A website id that large is still a bigint.
      const written = await repo.upsert([
        game(5, [{ id: 3_000_000_000, url: A, type: 3_000_000_000 }]),
        game(6, [{ id: 60, url: B, type: { id: 2_147_483_648 } }]),
        game(7, [{ id: 70, url: C, type: 2_147_483_647 }]),
      ]);
      assert.equal(written.written, 3);
      const { rows } = await pool.query(
        `select game_id - $1 as n, url, igdb_website_id::text as igdb_website_id, type
         from catalog.game_websites where game_id between $1 + 5 and $1 + 7
         order by game_id`,
        [BASE],
      );
      assert.deepEqual(rows, [
        { n: "5", url: A, igdb_website_id: "3000000000", type: null },
        { n: "6", url: B, igdb_website_id: "60", type: null },
        { n: "7", url: C, igdb_website_id: "70", type: 2_147_483_647 },
      ]);
    }),
);

test(
  "links a stored policy 3 document listed keep its date; their first type is assumed from it but observed now",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const stored = await storedLongAgo(
        pool,
        game(1, [
          { id: 10, url: "https://a.example" },
          { id: 11, url: "https://b.example" },
        ]),
      );
      assert.deepEqual(
        await links(pool, 1),
        {},
        "the build before tracking writes no links",
      );

      const from = await clock(pool);
      const result = await repo.upsert([
        game(1, [
          { id: 10, url: "https://a.example", type: 1, trusted: true },
          { id: 12, url: "https://c.example", type: 13 },
        ]),
      ]);
      const to = await clock(pool);
      assert.equal(
        result.written,
        1,
        "a newer policy replaces at the same updated_at",
      );
      const rows = await links(pool, 1);

      const a = rows[A];
      assert.equal(a.first_seen_basis, "stored_document");
      assert.equal(a.first_seen_at, stored, "dated by the stored document");
      assert.equal(a.present_since, stored);
      assert.equal(a.type, 1);
      assert.equal(a.type_since_basis, "first_typed");
      assert.equal(a.type_since, stored, "assumed: typed since it was listed");
      within(a.type_observed_at, from, to, "type_observed_at");
      assert.notEqual(
        a.type_observed_at,
        a.present_since,
        "the trustworthy age of the type is not backdated",
      );

      const c = rows[C];
      assert.equal(c.first_seen_basis, "observed");
      within(c.first_seen_at, from, to, "a new link's first_seen_at");
      assert.equal(c.type_since_basis, "observed");

      const b = rows[B];
      assert.equal(b.first_seen_basis, "stored_document");
      assert.equal(b.first_seen_at, stored);
      within(b.removed_at, from, to, "the dropped link's removed_at");
      assert.equal(b.type, null);

      // The next policy 4 write with the same type keeps every date.
      await repo.upsert([
        game(
          1,
          [
            { id: 10, url: "https://a.example", type: 1, trusted: true },
            { id: 12, url: "https://c.example", type: 13 },
          ],
          { updated_at: 200 },
        ),
      ]);
      assert.deepEqual(await links(pool, 1), rows);
    }),
);

test(
  "the same document writes nothing, and a change elsewhere in the game leaves its links alone",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const websites = [
        { id: 10, url: "https://a.example", type: 1 },
        { id: 11, url: "https://b.example", type: 13 },
      ];
      assert.equal((await repo.upsert([game(1, websites)])).written, 1);
      const first = await links(pool, 1);
      assert.equal((await repo.upsert([game(1, websites)])).written, 0);
      assert.deepEqual(await links(pool, 1), first, "no row touched");
      const renamed = await repo.upsert([
        game(1, websites, { summary: "Another summary.", updated_at: 101 }),
      ]);
      assert.equal(renamed.written, 1);
      assert.deepEqual(
        await links(pool, 1),
        first,
        "same row versions: no dead tuples",
      );
    }),
);

test(
  "a type change is observed, and a link that comes back starts a new presence",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 13 }]),
      ]);
      const typed = (await links(pool, 1))[A];

      let from = await clock(pool);
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 1 }], {
          updated_at: 200,
        }),
      ]);
      let to = await clock(pool);
      const official = (await links(pool, 1))[A];
      assert.equal(official.type, 1);
      assert.equal(official.type_since_basis, "observed");
      within(official.type_since, from, to, "type_since");
      within(official.type_observed_at, from, to, "type_observed_at");
      assert(
        Date.parse(official.type_observed_at!) >
          Date.parse(typed.type_observed_at!),
      );
      assert.equal(official.first_seen_at, typed.first_seen_at);

      from = await clock(pool);
      await repo.upsert([game(1, [], { updated_at: 300 })]);
      to = await clock(pool);
      const removed = (await links(pool, 1))[A];
      within(removed.removed_at, from, to, "removed_at");
      assert.equal(removed.type, 1, "the last known type stays as history");

      from = await clock(pool);
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 1 }], {
          updated_at: 400,
        }),
      ]);
      to = await clock(pool);
      const back = (await links(pool, 1))[A];
      assert.equal(back.removed_at, null);
      assert.equal(
        back.first_seen_at,
        typed.first_seen_at,
        "first seen is kept",
      );
      within(back.present_since, from, to, "present_since");
      assert.equal(back.type_since, back.present_since);
      assert.equal(back.type_since_basis, "observed");
      within(back.type_observed_at, from, to, "type_observed_at");

      // A link first seen without a type that gains one later was observed
      // without it: nothing is assumed about the past.
      await repo.upsert([game(2, [{ id: 20, url: "https://b.example" }])]);
      from = await clock(pool);
      await repo.upsert([
        game(2, [{ id: 20, url: "https://b.example", type: 1 }], {
          updated_at: 200,
        }),
      ]);
      to = await clock(pool);
      const later = (await links(pool, 2))[B];
      assert.equal(later.type_since_basis, "observed");
      within(later.type_since, from, to, "type_since");

      // A document that states no type clears it rather than keep it.
      await repo.upsert([
        game(2, [{ id: 20, url: "https://b.example" }], {
          updated_at: 300,
        }),
      ]);
      const cleared = (await links(pool, 2))[B];
      assert.equal(cleared.type, null);
      assert.equal(cleared.type_observed_at, null);
    }),
);

test(
  "a stored payload rewritten under policy 4 (catalog:backfill) keeps its links untyped; the first type is assumed, but only for that listing",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      // catalog:backfill writes the stored payload again under the current
      // policy: the row says 4, its links still carry no type.
      const listed = [{ id: 10, url: "https://a.example" }];
      const stored = await storedLongAgo(pool, game(1, listed));
      assert.equal((await repo.upsert([game(1, listed)])).written, 1);
      const backfilled = (await links(pool, 1))[A];
      assert.equal(backfilled.first_seen_basis, "stored_document");
      assert.equal(backfilled.first_seen_at, stored);
      assert.equal(backfilled.type, null);

      let from = await clock(pool);
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 1 }], {
          updated_at: 200,
        }),
      ]);
      let to = await clock(pool);
      const typed = (await links(pool, 1))[A];
      assert.equal(typed.type_since_basis, "first_typed");
      assert.equal(typed.type_since, stored);
      within(typed.type_observed_at, from, to, "type_observed_at");

      // The same stored link, dropped and back without a type: its new
      // listing was seen untyped under policy 4, so a later type is a change.
      await storedLongAgo(
        pool,
        game(2, [{ id: 20, url: "https://b.example" }]),
      );
      await repo.upsert([game(2, [], { updated_at: 200 })]);
      assert(
        (await links(pool, 2))[B].removed_at,
        "dropped from the stored document",
      );
      await repo.upsert([
        game(2, [{ id: 20, url: "https://b.example" }], { updated_at: 300 }),
      ]);
      const back = (await links(pool, 2))[B];
      assert.equal(back.removed_at, null);
      assert.notEqual(back.present_since, back.first_seen_at);
      from = await clock(pool);
      await repo.upsert([
        game(2, [{ id: 20, url: "https://b.example", type: 1 }], {
          updated_at: 400,
        }),
      ]);
      to = await clock(pool);
      const changed = (await links(pool, 2))[B];
      assert.equal(changed.type_since_basis, "observed");
      within(changed.type_since, from, to, "type_since");
      assert.equal(changed.type_observed_at, changed.type_since);
    }),
);

test(
  "stale, card and tombstone-blocked documents change nothing; a card's links still date the first complete write",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 1 }], {
          updated_at: 200,
        }),
      ]);
      const tracked = await links(pool, 1);

      const stale = await repo.upsert([
        game(1, [{ id: 11, url: "https://b.example", type: 1 }], {
          updated_at: 100,
        }),
      ]);
      assert.equal(stale.written, 0);
      assert.deepEqual(await links(pool, 1), tracked, "stale: untouched");

      const card = await repo.upsert(
        [
          game(1, [{ id: 11, url: "https://b.example", type: 1 }], {
            updated_at: 300,
          }),
        ],
        false,
      );
      assert.equal(card.written, 0);
      assert.deepEqual(await links(pool, 1), tracked, "card: untouched");

      await repo.tombstone("games", [BASE + 1]);
      const blocked = await repo.upsert([
        game(1, [{ id: 11, url: "https://b.example", type: 1 }], {
          updated_at: 300,
        }),
      ]);
      assert.equal(blocked.written, 0);
      assert.deepEqual(await links(pool, 1), tracked, "tombstone: untouched");

      const lifted = await repo.upsert([
        game(1, [{ id: 11, url: "https://b.example", type: 1 }], {
          updated_at: Math.floor(Date.now() / 1000) + 60,
        }),
      ]);
      assert.equal(lifted.written, 1, "a document after the deletion lifts it");
      const after = await links(pool, 1);
      assert(after[A].removed_at);
      assert.equal(after[B].removed_at, null);

      // A game only ever stored as a card was never tracked: its links are
      // dated by that card when the complete document arrives.
      assert.equal(
        (
          await repo.upsert(
            [game(2, [{ id: 20, url: "https://c.example" }])],
            false,
          )
        ).written,
        1,
      );
      assert.deepEqual(await links(pool, 2), {}, "a card writes no links");
      const { rows } = await pool.query<{ at: string }>(
        "select to_json(refreshed_at)#>>'{}' as at from catalog.games where id = $1",
        [BASE + 2],
      );
      await repo.upsert([
        game(2, [{ id: 20, url: "https://c.example", type: 1 }], {
          updated_at: 200,
        }),
      ]);
      const c = (await links(pool, 2))[C];
      assert.equal(c.first_seen_basis, "stored_document");
      assert.equal(c.first_seen_at, rows[0].at);
    }),
);

test(
  "a document from an older build after a policy 4 one is skipped and leaves the links alone",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        game(1, [{ id: 10, url: "https://a.example", type: 1 }]),
      ]);
      const tracked = await links(pool, 1);
      const older = new PostgresCatalogRepository(pool, 3);
      const result = await older.upsert([
        game(1, [{ id: 11, url: "https://b.example" }], { updated_at: 500 }),
      ]);
      assert.equal(result.written, 0);
      assert.deepEqual(await links(pool, 1), tracked);
      const { rows } = await pool.query(
        "select field_policy_version as policy from catalog.games where id = $1",
        [BASE + 1],
      );
      // The newer build's write stands, under whatever policy it writes.
      assert.equal(Number(rows[0].policy), repo.fieldPolicy);
    }),
);

/** Waits until `count` sessions of this database wait on a lock. */
async function waitForBlocked(pool: Pool, count: number) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { rows } = await pool.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`,
    );
    if (rows[0].n >= count) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.fail(`${count} writers never queued on the held row`);
}

test(
  "an older build's write in between: the stored date is the one this write replaces",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await storedLongAgo(
        pool,
        game(1, [{ id: 10, url: "https://a.example" }]),
      );

      // An older build rewrites the game (A replaced by B) and keeps its
      // transaction open while this build's write starts.
      const other = new Client({ connectionString: url });
      await other.connect();
      let rewrittenAt: string;
      try {
        await other.query("begin");
        const { rows } = await other.query<{ at: string }>(
          `update catalog.games
           set payload = jsonb_set(payload, '{websites}', '[{"id":11,"url":"https://b.example"}]'),
             refreshed_at = now()
           where id = $1
           returning to_json(refreshed_at)#>>'{}' as at`,
          [BASE + 1],
        );
        rewrittenAt = rows[0].at;
        const writing = repo.upsert([
          game(1, [
            { id: 10, url: "https://a.example", type: 1 },
            { id: 11, url: "https://b.example", type: 1 },
          ]),
        ]);
        await waitForBlocked(pool, 1);
        await other.query("commit");
        assert.equal((await writing).written, 1);
      } finally {
        await other.query("rollback").catch(() => {});
        await other.end();
      }
      const rows = await links(pool, 1);
      assert.equal(
        rows[A].first_seen_basis,
        "observed",
        "A was gone from the document the write replaced",
      );
      assert.equal(rows[B].first_seen_basis, "stored_document");
      assert.equal(rows[B].first_seen_at, rewrittenAt);
    }),
);

test(
  "two batches sharing games in opposite orders never deadlock, and the newest document wins",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        game(2, [{ id: 20, url: "https://c.example", type: 1 }]),
        game(3, [{ id: 30, url: "https://c.example", type: 1 }]),
      ]);
      // A third session holds game 2, so both batches start and queue. One
      // that took games in the order given would hold game 3 meanwhile, and
      // the two would deadlock once game 2 is free.
      const holder = new Client({ connectionString: url });
      const second = new Pool({ connectionString: url, max: 1 });
      await holder.connect();
      try {
        await holder.query("begin");
        await holder.query(
          "select 1 from catalog.games where id = $1 for update",
          [BASE + 2],
        );
        const ascending = repo.upsert([
          game(2, [{ id: 21, url: "https://b.example", type: 1 }], {
            updated_at: 200,
          }),
          game(3, [{ id: 31, url: "https://b.example", type: 1 }], {
            updated_at: 200,
          }),
        ]);
        await waitForBlocked(pool, 1);
        const descending = new PostgresCatalogRepository(second).upsert([
          game(3, [{ id: 31, url: "https://b.example", type: 13 }], {
            updated_at: 300,
          }),
          game(2, [{ id: 21, url: "https://b.example", type: 13 }], {
            updated_at: 300,
          }),
        ]);
        await waitForBlocked(pool, 2);
        await holder.query("commit");
        await Promise.all([ascending, descending]);
      } finally {
        await holder.query("rollback").catch(() => {});
        await holder.end();
        await second.end();
      }
      for (const n of [2, 3]) {
        const final = await links(pool, n);
        assert.equal(final[B].removed_at, null);
        assert.equal(final[B].type, 13, "the newest document wins");
        assert(final[C].removed_at, "the first document's link is gone");
      }
    }),
);

// ── The readers the Arcade builds on (game-websites.ts) ─────────────────

const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/db/fixtures/game-websites-probe.mts",
);
type ProbeStep =
  | { game: number }
  | { hosts: string[] }
  | { refresh: number }
  | { schema: true };

/**
 * Runs the readers in a child process, as the site runs them (see the probe):
 * against this catalogue, with the catalogue switched off, or under the
 * end-to-end harness.
 */
async function readers<T>(
  steps: ProbeStep[],
  mode: "catalogue" | "no-catalogue" | "e2e" = "catalogue",
): Promise<T[]> {
  const { stdout } = await run(
    process.execPath,
    ["--import", "tsx", "--conditions=react-server", "--no-warnings", PROBE],
    {
      env: {
        ...process.env,
        CATALOG_DATABASE_URL: url ?? "",
        ULOGGD_E2E: mode === "e2e" ? "1" : "0",
        GAME_WEBSITES_PROBE_CATALOGUE: mode === "no-catalogue" ? "off" : "on",
        GAME_WEBSITES_PROBE_STEPS: JSON.stringify(steps),
      },
      timeout: 90_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!);
}

type Listed = Extract<GameWebsites, { typesKnown: boolean }>;
function listed(answer: GameWebsites): Listed {
  assert(
    answer.available && answer.game !== null,
    "the game is in the catalogue",
  );
  return answer as Listed;
}
type Hosts = Extract<OfficialGamesByHost, { available: true }>;
function hosts(answer: OfficialGamesByHost): Hosts {
  assert(answer.available, "the catalogue answers");
  return answer as Hosts;
}

const DAY = 86_400_000;
/** `at` lies `days` before now, give or take one. */
function daysAgo(at: string | null, days: number, what: string) {
  assert(at, `${what} is set`);
  const age = (Date.now() - Date.parse(at)) / DAY;
  assert(Math.abs(age - days) < 1, `${what} (${at}) is ${days} days old`);
}
const ms = (at: string) => new Date(at).toISOString();

/**
 * `website_types` id 1 named as a test needs, and put back as it was after:
 * other suites and a real bootstrap share the row.
 */
async function withOfficialType(
  pool: Pool,
  body: (name: (value: string | null) => Promise<void>) => Promise<void>,
) {
  const { rows } = await pool.query(
    "select name, slug, payload from catalog.entities where kind = 'website_types' and id = 1",
  );
  const name = async (value: string | null) => {
    if (value === null)
      await pool.query(
        "delete from catalog.entities where kind = 'website_types' and id = 1",
      );
    else
      await pool.query(
        `insert into catalog.entities(kind, id, name, slug, payload)
         values ('website_types', 1, $1, $2, $3)
         on conflict (kind, id) do update
           set name = excluded.name, slug = excluded.slug, payload = excluded.payload`,
        [value, null, { id: 1, type: value }],
      );
  };
  try {
    await body(name);
  } finally {
    if (rows[0])
      await pool.query(
        `insert into catalog.entities(kind, id, name, slug, payload)
         values ('website_types', 1, $1, $2, $3)
         on conflict (kind, id) do update
           set name = excluded.name, slug = excluded.slug, payload = excluded.payload`,
        [rows[0].name, rows[0].slug, rows[0].payload],
      );
    else await name(null);
  }
}

const COMPANIES = {
  involved_companies: [
    { developer: true, company: { id: 1, name: "Reader Studio" } },
    { publisher: true, company: { id: 2, name: "Reader Publishing" } },
    {
      developer: true,
      publisher: true,
      company: { id: 1, name: "Reader Studio" },
    },
  ],
};

test(
  "readGameWebsites: official only under a verified type table, since when, assumed or not, and whether the types are known",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) =>
      withOfficialType(pool, async (officialTypeName) => {
        // 101: observed with its types, 300 days ago.
        await repo.upsert([
          game(
            101,
            [
              { id: 11, url: "https://store.example/app/101", type: 13 },
              {
                id: 10,
                url: "https://reader-a.example",
                type: 1,
                trusted: true,
              },
            ],
            COMPANIES,
          ),
        ]);
        await pool.query(
          `update catalog.game_websites set first_seen_at = first_seen_at - interval '300 days',
             present_since = present_since - interval '300 days',
             type_since = type_since - interval '300 days',
             type_observed_at = type_observed_at - interval '300 days'
           where game_id = $1`,
          [BASE + 101],
        );
        // 102: listed by a document stored before tracking, typed now.
        const stored = await storedLongAgo(
          pool,
          game(102, [{ id: 20, url: "https://reader-a.example/play" }]),
        );
        const from = await clock(pool);
        await repo.upsert([
          game(102, [
            { id: 20, url: "https://reader-a.example/play", type: 1 },
          ]),
        ]);
        const to = await clock(pool);
        // 103: an observed type dated before its listing (no writer does
        // that; the reader still never states it).
        await repo.upsert([
          game(103, [{ id: 30, url: "https://reader-c.example", type: 1 }]),
        ]);
        await pool.query(
          "update catalog.game_websites set type_since = present_since - interval '10 days' where game_id = $1",
          [BASE + 103],
        );
        // 104: restamped under policy 4 from its stored payload, untyped.
        await storedLongAgo(
          pool,
          game(104, [{ id: 40, url: "https://reader-d.example" }]),
        );
        await repo.upsert([
          game(104, [{ id: 40, url: "https://reader-d.example" }]),
        ]);
        // 105: one link dropped since.
        await repo.upsert([
          game(105, [
            { id: 50, url: "https://reader-e.example", type: 1 },
            { id: 51, url: "https://store.example/app/105", type: 13 },
          ]),
        ]);
        await repo.upsert([
          game(105, [{ id: 50, url: "https://reader-e.example", type: 1 }], {
            updated_at: 200,
          }),
        ]);
        // 106: deleted by IGDB. 107: only ever a card. 108: policy 3.
        await repo.upsert([
          game(106, [{ id: 60, url: "https://reader-f.example", type: 1 }]),
        ]);
        await repo.tombstone("games", [BASE + 106]);
        await repo.upsert(
          [game(107, [{ id: 70, url: "https://reader-g.example", type: 1 }])],
          false,
        );
        await storedLongAgo(
          pool,
          game(108, [{ id: 80, url: "https://reader-h.example" }]),
        );

        await officialTypeName("Official Website");
        const [observed, assumed, clamped, untyped, dropped, deleted, card] = (
          await readers<GameWebsites>(
            [101, 102, 103, 104, 105, 106, 107].map((n) => ({
              game: BASE + n,
            })),
          )
        ).map(listed);
        const [untracked, missing, invalid] = await readers<GameWebsites>([
          { game: BASE + 108 },
          { game: BASE + 999 },
          { game: 0 },
        ]);

        assert.deepEqual(observed.game, {
          id: BASE + 101,
          slug: "fixture-websites-101",
          name: "Website fixture 101",
          gameType: 0,
          deleted: false,
          coverUrl:
            "https://images.igdb.com/igdb/image/upload/t_cover_big/cover.jpg",
          developers: ["Reader Studio"],
          publishers: ["Reader Publishing", "Reader Studio"],
        });
        assert.equal(observed.typeTableVerified, true);
        assert.equal(observed.typesKnown, true);
        assert.deepEqual(
          observed.websites.map((link) => [link.url, link.igdbWebsiteId]),
          [
            ["https://reader-a.example/", 10],
            ["https://store.example/app/101", 11],
          ],
          "oldest IGDB entry first",
        );
        const [site, store] = observed.websites;
        assert.equal(site.host, "reader-a.example");
        assert.equal(site.official, true);
        assert.equal(site.trusted, true);
        assert.equal(site.firstSeenBasis, "observed");
        daysAgo(site.officialSince, 300, "officialSince");
        assert.equal(site.officialSince, site.presentSince);
        assert.equal(site.firstSeenAt, site.presentSince);
        assert.equal(site.officialSinceAssumed, false);
        assert.equal(site.typeObservedAt, site.officialSince);
        assert.equal(store.type, 13);
        assert.equal(store.official, false, "a store page is not official");
        assert.equal(store.officialSince, null);
        assert.equal(store.officialSinceAssumed, false);
        assert(store.typeObservedAt, "its type is still dated");

        const play = assumed.websites[0];
        assert.equal(play.official, true);
        assert.equal(play.firstSeenBasis, "stored_document");
        assert.equal(play.presentSince, ms(stored));
        assert.equal(
          play.officialSince,
          play.presentSince,
          "an assumed type dates from the listing",
        );
        assert.equal(play.officialSinceAssumed, true);
        within(play.typeObservedAt, from, to, "typeObservedAt");

        assert.equal(
          clamped.websites[0].officialSince,
          clamped.websites[0].presentSince,
          "never before the listing",
        );
        assert.equal(clamped.websites[0].officialSinceAssumed, false);

        assert.equal(untyped.typesKnown, false, "restamped links stay untyped");
        assert.deepEqual(
          untyped.websites.map((link) => [link.type, link.official]),
          [[null, false]],
        );
        assert.equal(untyped.websites[0].firstSeenBasis, "stored_document");
        assert.equal(untyped.websites[0].typeObservedAt, null);

        assert.deepEqual(
          dropped.websites.map((link) => link.url),
          ["https://reader-e.example/"],
          "a removed link is not listed",
        );

        assert.equal(deleted.game.deleted, true);
        assert.deepEqual(deleted.websites, []);
        assert.equal(card.typesKnown, false, "a card was never tracked");
        assert.deepEqual(card.websites, []);
        assert.equal(listed(untracked).typesKnown, false);
        assert.deepEqual(listed(untracked).websites, []);
        assert.deepEqual(missing, { available: true, game: null });
        assert.deepEqual(invalid, { available: true, game: null });

        // Without the type table saying what 1 means, nothing is official.
        await officialTypeName(null);
        const [absent] = await readers<GameWebsites>([{ game: BASE + 101 }]);
        await officialTypeName("Steam");
        const [renamed] = await readers<GameWebsites>([{ game: BASE + 101 }]);
        for (const answer of [listed(absent), listed(renamed)]) {
          assert.equal(answer.typeTableVerified, false);
          assert.equal(answer.typesKnown, true);
          assert.deepEqual(
            answer.websites.map((link) => [
              link.type,
              link.official,
              link.officialSince,
              link.officialSinceAssumed,
            ]),
            [
              [1, false, null, false],
              [13, false, null, false],
            ],
          );
        }

        // Back in order for the check every test of this file ends with.
        await pool.query(
          "update catalog.game_websites set type_since = present_since where game_id = $1",
          [BASE + 103],
        );
      }),
    ),
);

test(
  "readOfficialGamesByHost: games per host, counted once, deleted and removed left out, at most 50 listed by trustworthy age, nothing under an unverified table",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) =>
      withOfficialType(pool, async (officialTypeName) => {
        // Listings 400 days old whose type arrives only now (first_typed):
        // their official age is assumed, so it orders nothing.
        await storedLongAgo(
          pool,
          game(201, [{ id: 10, url: "https://hosts-a.example/old" }]),
        );
        await storedLongAgo(
          pool,
          game(207, [{ id: 70, url: "https://hosts-b.example/a-listed-long" }]),
        );
        await storedLongAgo(
          pool,
          game(350, [{ id: 350, url: "https://crowded.example/" }]),
        );
        await repo.upsert([
          game(201, [{ id: 10, url: "https://hosts-a.example/old", type: 1 }]),
          // Two official links on one host: one game.
          game(202, [
            { id: 21, url: "https://hosts-a.example/fr", type: 1 },
            { id: 20, url: "https://hosts-a.example/en", type: 1 },
          ]),
          // Listed, but as something else.
          game(203, [{ id: 30, url: "https://hosts-a.example/wiki", type: 2 }]),
          game(204, [{ id: 40, url: "https://hosts-a.example/gone", type: 1 }]),
          game(205, [{ id: 50, url: "https://hosts-a.example/dead", type: 1 }]),
          game(206, [{ id: 60, url: "https://café.example/", type: 1 }]),
          // The assumed-oldest link, and one whose type was seen first.
          game(207, [
            { id: 70, url: "https://hosts-b.example/a-listed-long", type: 1 },
            { id: 71, url: "https://hosts-b.example/b-observed", type: 1 },
          ]),
        ]);
        await repo.upsert([game(204, [], { updated_at: 200 })]);
        await repo.tombstone("games", [BASE + 205]);
        // Seen typed 10 days ago: older, by what uloggd observed, than the
        // type 201 and 207's first link only now received.
        const tenDaysEarlier = (where: string, values: unknown[]) =>
          pool.query(
            `update catalog.game_websites set first_seen_at = first_seen_at - interval '10 days',
               present_since = present_since - interval '10 days',
               type_since = type_since - interval '10 days',
               type_observed_at = type_observed_at - interval '10 days'
             where ${where}`,
            values,
          );
        await tenDaysEarlier("game_id = $1", [BASE + 202]);
        await tenDaysEarlier("game_id = $1 and url = $2", [
          BASE + 207,
          "https://hosts-b.example/b-observed",
        ]);
        // 350 comes last by id and by when its type was observed, however
        // old its listing: the one the cut to 50 leaves out.
        const crowd = Array.from({ length: 51 }, (_, index) => 300 + index);
        await repo.upsert(
          crowd.map((n) =>
            game(n, [{ id: n, url: "https://crowded.example/", type: 1 }]),
          ),
        );

        await officialTypeName("Official Website");
        const asked = [
          "hosts-a.example",
          "hosts-b.example",
          "HOSTS-A.example.",
          "café.example",
          "crowded.example",
          "nobody.example",
          "hosts-a.example/old",
          "",
        ];
        const [answer, tooMany] = await readers<OfficialGamesByHost | object>([
          { hosts: asked },
          {
            hosts: Array.from({ length: 51 }, (_, n) => `h${n}.example`),
          },
        ]);
        const { byHost, typeTableVerified } = hosts(
          answer as OfficialGamesByHost,
        );
        assert.equal(typeTableVerified, true);
        assert.deepEqual(Object.keys(byHost).sort(), [...asked].sort());

        const a = byHost["hosts-a.example"];
        assert.equal(a.total, 2);
        assert.deepEqual(
          a.games.map((one) => [one.id, one.url]),
          [
            [BASE + 202, "https://hosts-a.example/en"],
            [BASE + 201, "https://hosts-a.example/old"],
          ],
          "longest official by trustworthy age first, not by an assumed date; one game, one link",
        );
        const [observed, assumed] = a.games;
        assert.equal(observed.officialSinceAssumed, false);
        daysAgo(observed.typeObservedAt, 10, "an observed typeObservedAt");
        assert.equal(observed.officialSince, observed.typeObservedAt);
        assert.equal(observed.presentSince, observed.officialSince);
        assert.equal(assumed.slug, "fixture-websites-201");
        assert.equal(assumed.name, "Website fixture 201");
        daysAgo(assumed.officialSince, 400, "an assumed officialSince");
        assert.equal(assumed.officialSinceAssumed, true);
        daysAgo(assumed.typeObservedAt, 0, "its typeObservedAt");

        // A game's link is the one official longest by trustworthy age, and
        // its dates are that link's.
        const b = byHost["hosts-b.example"];
        assert.equal(b.total, 1);
        assert.deepEqual(
          b.games.map((one) => [one.id, one.url, one.officialSinceAssumed]),
          [[BASE + 207, "https://hosts-b.example/b-observed", false]],
        );
        daysAgo(
          b.games[0].typeObservedAt,
          10,
          "the chosen link's typeObservedAt",
        );

        assert.deepEqual(byHost["HOSTS-A.example."], a, "normalised");
        assert.deepEqual(
          byHost["café.example"].games.map((one) => one.id),
          [BASE + 206],
          "an IDN is matched as punycode",
        );
        const crowded = byHost["crowded.example"];
        assert.equal(crowded.total, 51);
        assert.deepEqual(
          crowded.games.map((one) => one.id),
          crowd.slice(0, 50).map((n) => BASE + n),
          "an assumed age pushes no observed game out of the 50",
        );
        for (const nothing of ["nobody.example", "hosts-a.example/old", ""])
          assert.deepEqual(byHost[nothing], { total: 0, games: [] });
        assert.deepEqual(tooMany, {
          error: "RangeError",
          message: "readOfficialGamesByHost answers at most 50 hosts",
        });

        await officialTypeName(null);
        const [unverified] = await readers<OfficialGamesByHost>([
          { hosts: ["hosts-a.example", "crowded.example"] },
        ]);
        assert.deepEqual(unverified, {
          available: true,
          typeTableVerified: false,
          byHost: {
            "hosts-a.example": { total: 0, games: [] },
            "crowded.example": { total: 0, games: [] },
          },
        });
      }),
    ),
);

test("without a catalogue the readers are unavailable, and under the harness the fixtures answer", async () => {
  const [game, byHost, refresh] = await readers<unknown>(
    [
      { game: BASE + 101 },
      { hosts: ["old-game.example.com"] },
      { refresh: BASE + 101 },
    ],
    "no-catalogue",
  );
  assert.deepEqual(game, { available: false });
  assert.deepEqual(byHost, { available: false });
  assert.equal(refresh, null);

  const [old, young, plain, real, fixtureHosts] = await readers<unknown>(
    [
      { game: 900_057 },
      { game: 900_058 },
      { game: 900_001 },
      // A catalogue game: the harness never reads the database.
      { game: BASE + 101 },
      {
        hosts: [
          "old-game.example.com",
          "young-game.example.com",
          "store.steampowered.com",
          "OLD-GAME.example.com.",
        ],
      },
      { refresh: 900_057 },
    ],
    "e2e",
  );
  const oldGame = listed(old as GameWebsites);
  assert.equal(oldGame.game.name, "E2E Game 57");
  assert.equal(oldGame.typeTableVerified, true);
  assert.deepEqual(
    oldGame.websites.map((link) => [link.url, link.type, link.official]),
    [
      ["https://old-game.example.com/", 1, true],
      ["https://store.steampowered.com/app/957057/", 13, false],
    ],
  );
  daysAgo(oldGame.websites[0].officialSince, 400, "the old official site");
  assert.equal(oldGame.websites[0].officialSinceAssumed, false);
  const youngGame = listed(young as GameWebsites);
  assert.equal(youngGame.game.slug, "e2e-game-58");
  daysAgo(youngGame.websites[0].officialSince, 5, "the young official site");
  assert.deepEqual(listed(plain as GameWebsites).websites, []);
  assert.deepEqual(real, { available: true, game: null });
  const { byHost: fixtures } = hosts(fixtureHosts as OfficialGamesByHost);
  assert.deepEqual(
    Object.fromEntries(
      Object.entries(fixtures).map(([host, entry]) => [
        host,
        entry.games.map((one) => one.id),
      ]),
    ),
    {
      "old-game.example.com": [900_057],
      "young-game.example.com": [900_058],
      "store.steampowered.com": [],
      "OLD-GAME.example.com.": [900_057],
    },
  );
});

test(
  "queueGameRefresh queues one repair per game and hour, on the queue a page's miss uses",
  { skip: !url },
  () =>
    withCatalog(async (pool) => {
      const clear = () =>
        pool.query(
          "delete from catalog.webhook_inbox where entity_id > $1 and entity_id < $1 + 1000",
          [BASE],
        );
      await clear();
      try {
        const answers = await readers<unknown>([
          { refresh: BASE + 101 },
          { refresh: BASE + 101 },
          { refresh: 0 },
        ]);
        assert.deepEqual(answers, [null, null, null]);
        const { rows } = await pool.query(
          `select endpoint, operation, entity_id::int as id, fingerprint
           from catalog.webhook_inbox where entity_id > $1 and entity_id < $1 + 1000`,
          [BASE],
        );
        const hour = Math.floor(Date.now() / 3_600_000);
        assert.equal(rows.length, 1, "once per game and hour");
        assert.equal(rows[0].endpoint, "games");
        assert.equal(rows[0].operation, "repair");
        assert.equal(rows[0].id, BASE + 101);
        assert.match(
          rows[0].fingerprint,
          new RegExp(`^repair:games:${BASE + 101}:(${hour - 1}|${hour})$`),
        );
      } finally {
        await clear();
      }
    }),
);

test(
  "the replica health sees 0007 as the runtime role, and no catalogue as no schema",
  { skip: !url },
  () =>
    withCatalog(async () => {
      // The probe a rolling deploy waits on: true here, where 0007 is
      // applied, asked through the site's catalogue pool as uloggd_catalog.
      // Twice, so the answer it keeps is the same answer.
      assert.deepEqual(
        await readers<unknown>([{ schema: true }, { schema: true }]),
        [true, true],
      );
      // Without a catalogue it throws, which the route counts as false and
      // the replica as down.
      const [none] = await readers<{ error?: string }>(
        [{ schema: true }],
        "no-catalogue",
      );
      assert.equal(typeof none?.error, "string");
    }),
);

test(
  "catalog:status counts the website history, still answers before 0007, and answers without it when it fails",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) =>
      withOfficialType(pool, async (officialTypeName) => {
        const counted = async () => {
          const { websites } = await catalogStatus(pool);
          assert(websites && !("error" in websites), "the history is counted");
          return websites;
        };
        await officialTypeName("Official Website");
        const before = await counted();
        await repo.upsert([
          game(401, [
            { id: 10, url: "https://status-a.example", type: 1 },
            { id: 11, url: "https://status-b.example", type: 13 },
          ]),
        ]);
        await repo.upsert([
          game(401, [{ id: 10, url: "https://status-a.example", type: 1 }], {
            updated_at: 200,
          }),
        ]);
        await storedLongAgo(
          pool,
          game(402, [{ id: 20, url: "https://status-c.example" }]),
        );
        await repo.upsert([
          game(402, [{ id: 20, url: "https://status-c.example" }]),
        ]);
        await storedLongAgo(pool, game(403, []));
        // Two typed links, one game.
        await repo.upsert([
          game(404, [
            { id: 40, url: "https://status-d.example", type: 1 },
            { id: 41, url: "https://status-e.example", type: 13 },
          ]),
        ]);
        // A typed link of a deleted game.
        await repo.upsert([
          game(405, [{ id: 50, url: "https://status-f.example", type: 13 }]),
        ]);
        await repo.tombstone("games", [BASE + 405]);
        // A typed link, removed since.
        await repo.upsert([
          game(406, [{ id: 60, url: "https://status-g.example", type: 1 }]),
        ]);
        await repo.upsert([game(406, [], { updated_at: 200 })]);
        const after = await counted();
        const delta = (key: keyof typeof after) =>
          Number(after[key]) - Number(before[key]);
        assert.deepEqual(
          {
            website_rows: delta("website_rows"),
            official_rows: delta("official_rows"),
            removed_rows: delta("removed_rows"),
            games_total: delta("games_total"),
            games_tracked: delta("games_tracked"),
            games_with_types: delta("games_with_types"),
          },
          {
            website_rows: 7,
            official_rows: 2,
            removed_rows: 2,
            games_total: 5,
            games_tracked: 4,
            games_with_types: 2,
          },
        );
        // Counted from the links, the same number the per-game EXISTS the
        // status used before gives.
        const { rows: perGame } = await pool.query<{ games: number }>(
          `select count(*) filter (where exists (select 1 from catalog.game_websites w
             where w.game_id = g.id and w.type is not null and w.removed_at is null))::int as games
           from catalog.games g where g.deleted_at is null`,
        );
        assert.equal(after.games_with_types, perGame[0].games);
        assert.equal(after.type_table_verified, true);
        assert(after.bytes > 0);
        await officialTypeName("Steam");
        assert.equal((await counted()).type_table_verified, false);

        // Before catalog 0007 the rest of the status still answers. One
        // connection, so every query of the status sees the table hidden by
        // a transaction that is never committed.
        const single = new Pool({ connectionString: url, max: 1 });
        try {
          await single.query("begin");
          await single.query(
            "alter table catalog.game_websites rename to game_websites_hidden",
          );
          const status = await catalogStatus(single);
          assert.equal(status.websites, null);
          assert.equal(typeof status.remaining_bytes_until_ceiling, "number");
        } finally {
          await single.query("rollback").catch(() => {});
          await single.end();
        }

        // A website count that fails (in production, one over the pool's
        // 3 s statement timeout) is reported on its own, and the rest of the
        // status still answers: thrown, the route would answer 503 for all
        // of it. Here a column the counts read is hidden the same way; the
        // other queries of the status run first on the one connection.
        const failing = new Pool({ connectionString: url, max: 1 });
        try {
          await failing.query("begin");
          await failing.query(
            "alter table catalog.game_websites rename column removed_at to removed_at_hidden",
          );
          const status = await catalogStatus(failing);
          assert.deepEqual(status.websites, { error: "unavailable" });
          assert.equal(typeof status.remaining_bytes_until_ceiling, "number");
          assert(Array.isArray(status.jobs));
          assert.equal(typeof status.community_signals.games, "number");
          assert.equal(typeof status.webhook_inbox.pending, "number");
        } finally {
          await failing.query("rollback").catch(() => {});
          await failing.end();
        }
      }),
    ),
);
