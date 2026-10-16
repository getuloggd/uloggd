import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Client, Pool } from "pg";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import { filterColumnsOf } from "../../src/integrations/catalog-postgres/filter-columns";
import {
  FILTER_COLUMNS_CHECKPOINT,
  backfillFilterColumns,
} from "../../src/features/catalog/sync/filter-columns-backfill";
import {
  syncEmbeds,
  type ProviderEmbed,
} from "../../src/features/catalog/sync/embeds";
import { catalogStatus } from "../../src/features/catalog/sync/catalog-status";
import {
  emptyCatalogFilters,
  type CatalogSearchFilters,
} from "../../src/features/catalog/catalog-filter-definitions";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
import {
  applyMigrations,
  readMigrations,
} from "../../scripts/db/migration-runner";

/**
 * Catalogue 0008 against a real PostgreSQL: the filter columns the upsert
 * and the backfill derive, every new filter and sort as SQL, and the embed
 * registry's listing rules (fail safe, two misses, Steam matching). Runs
 * only against the local catalogue test database.
 */
const url = process.env.CATALOG_TEST_DATABASE_URL;
const BASE = 930_000_000;
/** A franchise only these fixtures belong to, so a browse sees only them. */
const OURS = 930_001;
const MIGRATION = "db/catalog/0008_filter_columns.sql";

const game = (id: number, over: Record<string, unknown> = {}) =>
  ({
    id: BASE + id,
    name: `Filter Fixture ${id}`,
    slug: `fixture-filters-${id}`,
    summary: "A game.",
    cover: { image_id: "cover" },
    first_release_date: 1_500_000_000,
    platforms: [{ id: 6, name: "PC" }],
    involved_companies: [
      { company: { id: 1, name: "Studio", slug: "studio" }, developer: true },
    ],
    websites: [{ url: "https://example.com" }],
    franchises: [{ id: OURS, name: "Filter Fixtures" }],
    game_type: 0,
    updated_at: 100,
    ...over,
  }) as unknown as CatalogDocument;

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
  const pool = new Pool({ connectionString: url, max: 2 });
  const clean = async () => {
    await pool.query(
      "delete from catalog.games where id > $1 and id < $1 + 1000",
      [BASE],
    );
    await pool.query(
      "delete from catalog.external_game_durations where game_id > $1 and game_id < $1 + 1000",
      [BASE],
    );
    await pool.query(
      "delete from catalog.community_signals where game_id > $1 and game_id < $1 + 1000",
      [BASE],
    );
    await pool.query(
      `delete from catalog.entities where kind in ('game_engines','franchises','collections')
         and id between 930000 and 930999`,
    );
    await pool.query(
      "delete from catalog.game_embeds where provider = 'spawnd'",
    );
    await pool.query("delete from catalog.sync_checkpoints where name = $1", [
      FILTER_COLUMNS_CHECKPOINT,
    ]);
  };
  try {
    await clean();
    await body(pool, new PostgresCatalogRepository(pool));
  } finally {
    await clean();
    await pool.end();
  }
}

const columnsOf = async (pool: Pool, id: number) =>
  (
    await pool.query(
      `select steam_app_id::int as steam_app_id, interface_locales, audio_locales, subtitle_locales, age_ratings
       from catalog.games where id = $1`,
      [BASE + id],
    )
  ).rows[0];

const RICH = {
  external_games: [
    { uid: "abc", external_game_source: 1 },
    { uid: "4242", external_game_source: 1 },
  ],
  language_supports: [
    {
      language: { locale: "pt-BR" },
      language_support_type: { name: "Interface" },
    },
    { language: { locale: "en-US" }, language_support_type: { name: "Audio" } },
    {
      language: { locale: "es-MX" },
      language_support_type: { name: "Subtitles" },
    },
  ],
  age_ratings: [
    { organization: { name: "CLASS_IND" }, rating_category: { rating: "12" } },
    { organization: { name: "PEGI" }, rating_category: { rating: "16" } },
  ],
};

test("0008 runs twice and adds its columns and indexes", { skip: !url }, () =>
  withCatalog(async (pool) => {
    const sql = await readFile(MIGRATION, "utf8");
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query(sql);
      await client.query("rollback");
    } finally {
      client.release();
    }
    const { rows } = await pool.query<{ name: string }>(
      `select indexname as name from pg_indexes where schemaname = 'catalog' and tablename = 'games'
           and indexname = any($1::text[])`,
      [
        [
          "games_perspectives",
          "games_engines",
          "games_steam_app_id",
          "games_interface_locales",
          "games_audio_locales",
          "games_subtitle_locales",
          "games_age_ratings",
        ],
      ],
    );
    assert.equal(rows.length, 7);
    const embeds = await pool.query(
      "select 1 from information_schema.columns where table_schema='catalog' and table_name='game_embeds' and column_name='missed_listings'",
    );
    assert.equal(embeds.rowCount, 1);
  }),
);

test(
  "the upsert writes the filter columns, and the same document fills them when they are missing",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const document = game(1, RICH);
      await repo.upsert([document]);
      const expected = filterColumnsOf(document);
      assert.deepEqual(await columnsOf(pool, 1), expected);
      assert.equal(expected.steam_app_id, 4242);
      assert.deepEqual(expected.age_ratings, ["CLASS_IND:12", "PEGI:16"]);
      // A row as 0008 leaves it before the backfill: the same document
      // written again derives them, although its payload did not change.
      await pool.query(
        `update catalog.games set steam_app_id=null, interface_locales='{}', audio_locales='{}',
           subtitle_locales='{}', age_ratings='{}' where id=$1`,
        [BASE + 1],
      );
      const again = await repo.upsert([document]);
      assert.equal(again.written, 1);
      assert.deepEqual(await columnsOf(pool, 1), expected);
      // And an equal document over equal columns is still no write.
      assert.equal((await repo.upsert([document])).written, 0);
    }),
);

test(
  "the backfill derives what the upsert would, leaves updated_at alone and resumes",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([game(10, RICH), game(11), game(12, RICH)]);
      await pool.query(
        `update catalog.games set steam_app_id=null, interface_locales='{}', audio_locales='{}',
           subtitle_locales='{}', age_ratings='{}' where id > $1 and id < $1 + 1000`,
        [BASE],
      );
      const before = await pool.query(
        "select id, updated_at from catalog.games where id > $1 and id < $1 + 1000 order by id",
        [BASE],
      );
      // A pass stopped after the first game resumes after it.
      await pool.query(
        `insert into catalog.sync_checkpoints(name,status,cursor_id) values($1,'running',$2)
         on conflict(name) do update set status='running', cursor_id=$2`,
        [FILTER_COLUMNS_CHECKPOINT, BASE + 10],
      );
      const resumed = await backfillFilterColumns(pool, { pauseMs: 0 });
      assert.deepEqual(await columnsOf(pool, 10), {
        steam_app_id: null,
        interface_locales: [],
        audio_locales: [],
        subtitle_locales: [],
        age_ratings: [],
      });
      assert.deepEqual(
        await columnsOf(pool, 12),
        filterColumnsOf(game(12, RICH)),
      );
      assert(resumed.changed >= 1);
      const done = await backfillFilterColumns(pool, {
        pauseMs: 0,
        restart: true,
      });
      assert.deepEqual(
        await columnsOf(pool, 10),
        filterColumnsOf(game(10, RICH)),
      );
      const after = await pool.query(
        "select id, updated_at from catalog.games where id > $1 and id < $1 + 1000 order by id",
        [BASE],
      );
      assert.deepEqual(after.rows, before.rows, "updated_at is not touched");
      const checkpoint = await pool.query(
        "select status from catalog.sync_checkpoints where name=$1",
        [FILTER_COLUMNS_CHECKPOINT],
      );
      assert.equal(checkpoint.rows[0].status, "completed");
      assert(done.read >= 3);
      // Run once more, nothing is left to change.
      const idle = await backfillFilterColumns(pool, {
        pauseMs: 0,
        restart: true,
      });
      const ours = await pool.query(
        "select count(*)::int as n from catalog.games where id > $1 and id < $1 + 1000",
        [BASE],
      );
      assert.equal(ours.rows[0].n, 3);
      assert.equal(idle.changed, 0);
    }),
);

test(
  "every new filter and sort reads the catalogue as the definitions say",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const now = Math.floor(Date.now() / 1000);
      await repo.upsert([
        game(20, RICH),
        game(21, {
          genres: [
            { id: 12, name: "RPG" },
            { id: 31, name: "Adventure" },
          ],
          game_engines: [{ id: 930_500, name: "Fixture Engine" }],
          player_perspectives: [{ id: 1, name: "First person" }],
          collections: [{ id: 930_777, name: "Fixture Series" }],
          game_status: 4,
          first_release_date: now - 10 * 86400,
        }),
        game(22, {
          genres: [{ id: 12, name: "RPG" }],
          game_status: 6,
          first_release_date: now + 20 * 86400,
        }),
        // Little known: one point short of normal.
        game(23, { summary: null, websites: [], involved_companies: [] }),
      ]);
      await pool.query(
        `insert into catalog.external_game_durations(game_id,source,source_id,hastily_seconds)
         values ($1,'igdb',1,3*3600),($2,'igdb',2,40*3600)`,
        [BASE + 20, BASE + 21],
      );
      await pool.query(
        `insert into catalog.community_signals(game_id,review_count,library_count,trending_score,rating_count,popularity_score)
         values ($1,2,50,1,9,1),($2,0,3,90,1,5)`,
        [BASE + 20, BASE + 21],
      );
      const tier = await pool.query(
        "select catalog_relevance_tier as t from catalog.games where id=$1",
        [BASE + 23],
      );
      assert.equal(tier.rows[0].t, 1, "the fixture is obscure");
      const search = new PostgresSearchProvider(pool);
      const ids = async (change: Partial<CatalogSearchFilters>) =>
        (
          await search.browse({
            ...emptyCatalogFilters(),
            franchises: [OURS],
            ...change,
          })
        ).rows
          .map((row) => row.id - BASE)
          .sort((a, b) => a - b);
      assert.deepEqual(await ids({}), [20, 21, 22]);
      assert.deepEqual(await ids({ includeObscure: true }), [20, 21, 22, 23]);
      assert.deepEqual(await ids({ languages: ["pt"] }), [20]);
      assert.deepEqual(await ids({ interfaceLanguages: ["pt-BR"] }), [20]);
      assert.deepEqual(await ids({ audioLanguages: ["pt"] }), []);
      assert.deepEqual(await ids({ subtitleLanguages: ["es"] }), [20]);
      assert.deepEqual(await ids({ ageRating: "CLASS_IND:12" }), [20]);
      assert.deepEqual(await ids({ ageRating: "CLASS_IND:10" }), []);
      assert.deepEqual(await ids({ ageRating: "PEGI:18" }), [20]);
      assert.deepEqual(await ids({ onSteam: true }), [20]);
      assert.deepEqual(await ids({ statuses: ["early_access"] }), [21]);
      assert.deepEqual(await ids({ hideCancelled: true }), [20, 21]);
      assert.deepEqual(await ids({ releasePeriod: "last-30-days" }), [21]);
      assert.deepEqual(await ids({ releasePeriod: "next-3-months" }), [22]);
      assert.deepEqual(
        await ids({ genres: [12, 31], genresMode: "all" }),
        [21],
      );
      assert.deepEqual(await ids({ genres: [12, 31] }), [21, 22]);
      assert.deepEqual(await ids({ perspectives: [1] }), [21]);
      assert.deepEqual(await ids({ collections: [930_777] }), [21]);
      assert.deepEqual(await ids({ hoursMax: 5 }), [20]);
      assert.deepEqual(await ids({ hoursMin: 10 }), [21]);
      assert.deepEqual(await ids({ reviewedOnly: true }), [20]);
      assert.deepEqual(await ids({ libraryCountMin: 10 }), [20]);
      // Engines travel by name and are read through the lookup table.
      assert.deepEqual(await ids({ engines: ["Fixture Engine"] }), [21]);
      // The viewer's games: theirs, any tier; nothing without them.
      const viewer = {
        played: [BASE + 23],
        library: [BASE + 20],
        wishlist: [],
        ignored: [BASE + 21],
      };
      assert.deepEqual(await ids({ played: true, viewer }), [23]);
      assert.deepEqual(await ids({ inLibrary: true, viewer }), [20]);
      assert.deepEqual(await ids({ played: true }), []);
      assert.deepEqual(await ids({ hideIgnored: true, viewer }), [20, 22]);
      assert.deepEqual(await ids({ unplayed: true, viewer }), [20, 21, 22]);
      // uloggd's own signals order the new sorts.
      const order = async (sort: CatalogSearchFilters["sort"]) =>
        (
          await search.browse({
            ...emptyCatalogFilters(),
            franchises: [OURS],
            sort,
          })
        ).rows
          .slice(0, 2)
          .map((row) => row.id - BASE);
      assert.deepEqual(await order("trending"), [21, 20]);
      assert.deepEqual(await order("votes"), [20, 21]);
    }),
);

test(
  "demos: playable ones only, by IGDB id or matched by Steam id, whatever their tier",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        game(30),
        // Little known: the Steam link is all it has beside a cover and a date.
        game(31, {
          summary: null,
          websites: [],
          platforms: [],
          involved_companies: [],
          external_games: [{ uid: "777031", external_game_source: 1 }],
        }),
        game(32),
      ]);
      const embed = (id: number, over: Partial<ProviderEmbed> = {}) =>
        ({
          spawnd_id: id,
          igdb_id: null,
          steam_app_id: null,
          name: `Demo ${id}`,
          slug: `demo-${id}`,
          description: null,
          embed_description: null,
          game_type: "demo",
          status: "published",
          released: null,
          release_date: null,
          platforms: ["windows"],
          game_url: `https://www.spawnd.gg/en/games/demo-${id}`,
          embed_url: `https://www.spawnd.gg/-/games/embed/${id}?description=true`,
          stores: {},
          wishlist_url: null,
          ...over,
        }) as ProviderEmbed;
      const first = await syncEmbeds(
        pool,
        [
          embed(1, { igdb_id: BASE + 30 }),
          embed(2, { steam_app_id: 777031 }),
          embed(3, { igdb_id: BASE + 32, status: "coming_soon" }),
        ],
        { mode: "listing" },
      );
      assert.equal(first.matchedBySteam, 1);
      assert.equal(first.changed, true);
      const search = new PostgresSearchProvider(pool);
      const demos = await search.browse({
        ...emptyCatalogFilters(),
        franchises: [OURS],
        demo: true,
      });
      const tier = await pool.query(
        "select catalog_relevance_tier as t from catalog.games where id=$1",
        [BASE + 31],
      );
      assert.equal(tier.rows[0].t, 1, "the Steam match is obscure");
      assert.deepEqual(
        demos.rows.map((row) => row.id - BASE).sort(),
        [30, 31],
        "the obscure Steam match is shown; the announced demo is not",
      );
      const withQuery = await search.browse({
        ...emptyCatalogFilters(),
        query: "filter fixture",
        demo: true,
      });
      assert.equal(withQuery.total, 2);
      // Listing the same again changes nothing, so nothing is invalidated.
      const same = await syncEmbeds(
        pool,
        [
          embed(1, { igdb_id: BASE + 30 }),
          embed(2, { steam_app_id: 777031 }),
          embed(3, { igdb_id: BASE + 32, status: "coming_soon" }),
        ],
        { mode: "listing" },
      );
      assert.deepEqual(
        [same.written, same.removed, same.matchedBySteam, same.changed],
        [0, 0, 0, false],
      );
    }),
);

test(
  "a listing with less than half the registry writes nothing; a seed never removes",
  { skip: !url },
  () =>
    withCatalog(async (pool) => {
      const embed = (id: number) =>
        ({
          spawnd_id: id,
          igdb_id: null,
          steam_app_id: null,
          name: `Demo ${id}`,
          slug: `demo-${id}`,
          description: null,
          embed_description: null,
          game_type: "demo",
          status: "published",
          released: null,
          release_date: null,
          platforms: [],
          game_url: `https://www.spawnd.gg/en/games/demo-${id}`,
          embed_url: `https://www.spawnd.gg/-/games/embed/${id}?description=true`,
          stores: {},
          wishlist_url: null,
        }) as ProviderEmbed;
      const ten = Array.from({ length: 10 }, (_, index) => embed(index + 1));
      await syncEmbeds(pool, ten, { mode: "listing" });
      const partial = await syncEmbeds(pool, ten.slice(0, 4), {
        mode: "listing",
      });
      assert.equal(partial.aborted, "untrustworthy_listing");
      const empty = await syncEmbeds(pool, [], { mode: "listing" });
      assert.equal(empty.aborted, "untrustworthy_listing");
      const counts = await pool.query(
        "select count(*) filter (where status='active')::int as active, max(missed_listings)::int as missed from catalog.game_embeds",
      );
      assert.deepEqual(
        counts.rows[0],
        { active: 10, missed: 0 },
        "nothing written",
      );
      const seeded = await syncEmbeds(pool, ten.slice(0, 2), { mode: "seed" });
      assert.equal(seeded.removed, 0);
      assert.equal(seeded.missed, 0);
      const still = await pool.query(
        "select count(*)::int as n from catalog.game_embeds where status='active'",
      );
      assert.equal(still.rows[0].n, 10);
      // Half is enough: five of ten.
      const half = await syncEmbeds(pool, ten.slice(0, 5), { mode: "listing" });
      assert.equal(half.aborted, null);
      assert.equal(half.missed, 5);
      assert.equal(half.removed, 0);
    }),
);

test(
  "catalog:status shows the discovery's last answer and the backfill",
  { skip: !url },
  () =>
    withCatalog(async (pool) => {
      await pool.query(
        `insert into catalog.sync_checkpoints(name,status,completed_at,detail)
         values('job:embeds-discover','aborted',now(),'{"aborted":"challenge","at":"/en/games/__data.json"}')
         on conflict(name) do update set status='aborted',completed_at=now(),detail=excluded.detail`,
      );
      try {
        const status = await catalogStatus(pool);
        assert.equal(status.embeds_discovery?.status, "aborted");
        assert.equal(status.embeds_discovery?.detail.aborted, "challenge");
        assert(status.filter_columns && !("error" in status.filter_columns));
        assert.equal(
          typeof status.filter_columns.games_with_steam_id,
          "number",
        );
      } finally {
        await pool.query(
          "delete from catalog.sync_checkpoints where name='job:embeds-discover'",
        );
      }
    }),
);
