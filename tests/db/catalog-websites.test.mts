import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Client, Pool } from "pg";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { isOfficialWebsiteTypeName } from "../../src/integrations/igdb/catalog-websites";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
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
      assert.equal(Number(rows[0].policy), 4);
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
