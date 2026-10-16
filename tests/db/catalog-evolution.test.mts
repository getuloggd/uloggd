import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { Pool, Client } from "pg";
import { config } from "dotenv";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import { drainInbox } from "../../src/features/catalog/sync/webhook-inbox";
import {
  syncEmbeds,
  verifyEmbeds,
  type ProviderEmbed,
} from "../../src/features/catalog/sync/embeds";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
import {
  readMigrations,
  applyMigrations,
} from "../../scripts/db/migration-runner";

/**
 * The catalogue's write and ranking rules against a real PostgreSQL:
 * ordering, tombstones, relevance tiers, search order and the webhook inbox.
 * Runs only against a local database (CATALOG_TEST_DATABASE_URL).
 */
config({ path: ".env.local", quiet: true });
const url = process.env.CATALOG_TEST_DATABASE_URL;
const BASE = 910_000_000;

/** A complete, well-described game: every signal the tier looks for. */
const full = (id: number, over: Record<string, unknown> = {}) =>
  ({
    id: BASE + id,
    name: `Fixture ${id}`,
    slug: `fixture-evolution-${id}`,
    summary: "A game.",
    cover: { image_id: "cover" },
    first_release_date: 1_500_000_000,
    platforms: [{ id: 6, name: "PC" }],
    involved_companies: [
      { company: { id: 1, name: "Studio", slug: "studio" }, developer: true },
    ],
    websites: [{ url: "https://example.com" }],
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
  try {
    await body(pool, new PostgresCatalogRepository(pool));
  } finally {
    await pool.query(
      "delete from catalog.games where id > $1 and id < $1 + 1000",
      [BASE],
    );
    await pool.query(
      "delete from catalog.webhook_inbox where entity_id > $1 and entity_id < $1 + 1000",
      [BASE],
    );
    await pool.end();
  }
}

const row = async (pool: Pool, id: number) =>
  (
    await pool.query(
      "select name, catalog_relevance_tier as tier, deleted_at, igdb_rating_count_hint as hint from catalog.games where id = $1",
      [BASE + id],
    )
  ).rows[0];

test(
  "an older update never overwrites a newer one, and IGDB scores are hints only",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        full(1, {
          name: "New",
          updated_at: 200,
          total_rating_count: 40,
          total_rating: 91,
          hypes: 7,
        }),
      ]);
      await repo.upsert([full(1, { name: "Old", updated_at: 150 })]);
      const stored = await row(pool, 1);
      assert.equal(stored.name, "New", "out-of-order event is refused");
      assert.equal(stored.hint, 40, "rating count kept as an explicit hint");
      const legacy = (
        await pool.query(
          "select rating, total_rating, popularity, payload ? 'total_rating' as score_in_payload from catalog.games where id = $1",
          [BASE + 1],
        )
      ).rows[0];
      assert.equal(legacy.rating, null);
      assert.equal(legacy.total_rating, null);
      assert.equal(Number(legacy.popularity), 0);
      assert.equal(
        legacy.score_in_payload,
        false,
        "the IGDB score is not stored",
      );
    }),
);

test(
  "a delete tombstones; only a document updated after it brings the game back",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([full(2)]);
      assert.equal(await repo.tombstone("games", [BASE + 2]), 1);
      assert.equal(
        (await repo.byIds([BASE + 2])).length,
        1,
        "still resolves by id",
      );
      await repo.upsert([full(2, { name: "Late", updated_at: 101 })]);
      assert.notEqual(
        (await row(pool, 2)).deleted_at,
        null,
        "a late event does not resurrect it",
      );
      const after = Math.ceil(Date.now() / 1000) + 60;
      await repo.upsert([full(2, { name: "Back", updated_at: after })]);
      const back = await row(pool, 2);
      assert.equal(back.deleted_at, null);
      assert.equal(back.name, "Back");
      const search = new PostgresSearchProvider(pool);
      await repo.tombstone("games", [BASE + 2]);
      assert(
        !(await search.search("Back")).some((game) => game.id === BASE + 2),
        "tombstones leave search",
      );
    }),
);

test(
  "relevance tiers: established, obscure, placeholder, bundle and bare rows",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([
        full(10, { total_rating_count: 300, hypes: 20 }),
        full(11),
        full(12, { name: "TBA", slug: "fixture-evolution-tba" }),
        full(13, { game_type: 3 }),
        {
          id: BASE + 14,
          name: "Bare Row",
          slug: "fixture-evolution-bare",
          game_type: 0,
          updated_at: 100,
        } as unknown as CatalogDocument,
        full(15, { summary: null, websites: [], involved_companies: [] }),
      ]);
      const tier = async (id: number) => (await row(pool, id)).tier;
      assert.equal(await tier(10), 3, "well described and noticed");
      assert.equal(
        await tier(11),
        2,
        "well described, no IGDB attention: a new indie is still normal",
      );
      assert.equal(await tier(12), 0, "placeholder name is noise");
      assert(
        (await tier(13)) < (await tier(11)),
        "a bundle ranks below the same game",
      );
      assert.equal(await tier(14), 0, "no cover, date, platform or company");
      assert.equal(await tier(15), 1, "thin but real: obscure, not noise");
    }),
);

test(
  "search: a composite score, not a ladder; exact still matters, quality decides large gaps",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      const thin = (id: number, name: string) =>
        ({
          id: BASE + id,
          name,
          slug: `fixture-evolution-${id}`,
          cover: { image_id: "cover" },
          first_release_date: 1_500_000_000,
          platforms: [{ id: 6, name: "PC" }],
          game_type: 0,
          updated_at: 100,
        }) as unknown as CatalogDocument;
      await repo.upsert([
        // Comparable records: the exact name wins.
        full(20, { name: "Quarkfall", total_rating_count: 30 }),
        full(21, { name: "Quarkfall Legends", total_rating_count: 30 }),
        // A weak exact record against a far more relevant one.
        full(22, {
          name: "Ostrava",
          summary: null,
          websites: [],
          game_type: 5,
        }),
        full(23, {
          name: "Ostrava Chronicles",
          total_rating_count: 1500,
          hypes: 80,
        }),
        // Canonical name against an equivalent alias.
        full(24, { name: "Zorblax", total_rating_count: 40 }),
        full(25, {
          name: "Hollow Night",
          alternative_names: [{ name: "Zorblax" }],
          total_rating_count: 40,
        }),
        // The main game ahead of its bundle.
        full(26, { name: "Glimmerfen Saga", total_rating_count: 60 }),
        full(27, {
          name: "Glimmerfen Saga Bundle",
          total_rating_count: 60,
          game_type: 3,
        }),
        // Noise: findable typed in full, never on a partial word.
        {
          id: BASE + 28,
          name: "Vexillum Obscura",
          slug: "fixture-vexillum",
          game_type: 0,
          updated_at: 100,
        } as unknown as CatalogDocument,
        // Normal record without a cover: only by its exact name.
        full(29, { name: "Lumenkeep Rising", cover: null }),
        // Fifteen normal "Nimbrel" games and one obscure one.
        ...Array.from({ length: 15 }, (_, index) =>
          full(40 + index, { name: `Nimbrel ${index + 1}` }),
        ),
        thin(60, "Nimbrel Thin"),
        thin(61, "Solvenmark Thin"),
      ]);
      const tierOf = async (id: number) => (await row(pool, id)).tier;
      assert.equal(await tierOf(29), 2, "a normal game without a cover");
      assert.equal(await tierOf(60), 1, "an obscure game");
      const search = new PostgresSearchProvider(pool);
      const ids = async (query: string) =>
        (await search.search(query)).map((game) => game.id - BASE);

      assert.equal((await ids("quarkfall"))[0], 20, "exact wins a close call");
      const ostrava = await ids("ostrava");
      assert.equal(
        ostrava[0],
        23,
        "a far more relevant game passes a weak exact",
      );
      assert(
        ostrava.slice(0, 3).includes(22),
        "the exact record stays near the top",
      );
      assert.equal(
        (await ids("zorblax"))[0],
        24,
        "canonical before an equal alias",
      );
      assert.equal(
        (await ids("glimmerfen"))[0],
        26,
        "main game before its bundle",
      );
      assert.deepEqual(
        await ids("vexillum obscura"),
        [28],
        "noise by its full name",
      );
      assert(
        !(await ids("vexillum")).includes(28),
        "noise never by a partial word",
      );
      assert(
        !(await ids("lumenkeep")).includes(29),
        "no cover, no partial match",
      );
      assert(
        (await ids("lumenkeep rising")).includes(29),
        "no cover, exact name still finds it",
      );
      assert(
        !(await ids("nimbrel")).includes(60),
        "obscure stays out while normal games fill the page",
      );
      assert(
        (await ids("solvenmark")).includes(61),
        "obscure comes in when nothing normal matches",
      );
    }),
);

test(
  "the webhook inbox fetches updates, tombstones deletes and drops the changed cache keys",
  { skip: !url },
  () =>
    withCatalog(async (pool, repo) => {
      await repo.upsert([full(30, { slug: "fixture-old-slug" }), full(31)]);
      await pool.query(
        `insert into catalog.webhook_inbox(endpoint, operation, entity_id, fingerprint) values
         ('games','update',$1,'t-1'),('games','update',$1,'t-1b'),('games','delete',$2,'t-2')`,
        [BASE + 30, BASE + 31],
      );
      const fetched: number[][] = [];
      const invalidated: string[] = [];
      const report = await drainInbox({
        db: pool,
        repository: repo,
        fetchGames: async (wanted) => {
          fetched.push(wanted);
          return [
            full(30, {
              slug: "fixture-new-slug",
              name: "Renamed",
              updated_at: 300,
            }),
          ];
        },
        fetchCompanies: async () => [],
        invalidate: async (keys) => void invalidated.push(...keys),
        gameKeys: (game) => [
          `id:${game.id}`,
          ...(game.slug ? [`slug:${game.slug}`] : []),
        ],
      });
      assert.equal(report.claimed, 3);
      assert.deepEqual(fetched, [[BASE + 30]], "duplicate events fetch once");
      assert.equal((await row(pool, 30)).name, "Renamed");
      assert.notEqual((await row(pool, 31)).deleted_at, null);
      assert(
        invalidated.includes("slug:fixture-old-slug"),
        "the old slug key is dropped",
      );
      assert(invalidated.includes("slug:fixture-new-slug"));
      assert(invalidated.includes(`id:${BASE + 31}`));
      const pending = await pool.query(
        "select count(*)::int as n from catalog.webhook_inbox where processed_at is null and entity_id > $1 and entity_id < $1 + 1000",
        [BASE],
      );
      assert.equal(pending.rows[0].n, 0);
    }),
);

test(
  "embed registry: ids are never nulled, failures never read as coming soon, two missed listings remove, a relisted demo plays again",
  { skip: !url },
  () =>
    withCatalog(async (pool) => {
      await pool.query(
        "delete from catalog.game_embeds where provider = 'spawnd'",
      );
      const embed = (id: number, over: Partial<ProviderEmbed> = {}) =>
        ({
          spawnd_id: id,
          igdb_id: BASE + id,
          steam_app_id: null,
          name: `Demo ${id}`,
          slug: `demo-${id}`,
          description: null,
          embed_description: null,
          game_type: "demo",
          status: "published",
          released: true,
          release_date: null,
          platforms: ["windows"],
          game_url: `https://www.spawnd.gg/en/games/demo-${id}`,
          embed_url: `https://www.spawnd.gg/en/games/embed/${id}`,
          stores: {},
          wishlist_url: null,
          ...over,
        }) as ProviderEmbed;
      const state = async (id: number) =>
        (
          await pool.query(
            "select status, playable, game_id from catalog.game_embeds where external_id = $1",
            [String(id)],
          )
        ).rows[0];
      const listing = { mode: "listing" as const };
      const first = await syncEmbeds(
        pool,
        [embed(1), embed(2, { status: "coming_soon" }), embed(0), embed(3)],
        listing,
      );
      assert.equal(
        first.skippedWithoutId,
        1,
        "a row without a provider id is skipped",
      );
      await syncEmbeds(
        pool,
        [
          embed(1, { igdb_id: null }),
          embed(2, { status: "coming_soon" }),
          embed(3),
        ],
        listing,
      );
      assert.equal(
        Number((await state(1)).game_id),
        BASE + 1,
        "a known game id survives a null",
      );
      assert.equal((await state(2)).status, "coming_soon");

      const answers = new Map<number, "failed" | "not_found">([
        [1, "failed"],
        [3, "not_found"],
      ]);
      const probe = async (embedUrl: string) =>
        answers.get(Number(embedUrl.split("/").pop())) ?? "ok";
      for (let round = 0; round < 3; round++) await verifyEmbeds(pool, probe);
      assert.equal((await state(1)).status, "temporarily_unavailable");
      assert.equal((await state(1)).playable, false);
      assert.equal(
        (await state(2)).status,
        "coming_soon",
        "verification does not touch coming soon",
      );
      assert.equal((await state(3)).status, "removed");

      await syncEmbeds(
        pool,
        [embed(2, { status: "coming_soon" }), embed(3)],
        listing,
      );
      assert.equal(
        (await state(1)).status,
        "temporarily_unavailable",
        "one listing that misses it is not enough",
      );
      assert.deepEqual(
        {
          status: (await state(3)).status,
          playable: (await state(3)).playable,
        },
        { status: "active", playable: true },
        "listed again, playable again",
      );
      await syncEmbeds(
        pool,
        [embed(2, { status: "coming_soon" }), embed(3)],
        listing,
      );
      assert.equal(
        (await state(1)).status,
        "removed",
        "two listings in a row missed it",
      );
      await pool.query(
        "delete from catalog.game_embeds where provider = 'spawnd'",
      );
    }),
);
