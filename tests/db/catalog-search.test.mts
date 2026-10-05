import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { Pool, Client } from "pg";
import { config } from "dotenv";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import {
  readMigrations,
  applyMigrations,
} from "../../scripts/db/migration-runner";
import type { CatalogSearchFilters } from "../../src/integrations/igdb/igdb";
config({ path: ".env.local", quiet: true });
const url = process.env.CATALOG_TEST_DATABASE_URL;
test(
  "persistent catalog search ranks exact names, folds accents, accepts typos and preserves combined filters",
  { skip: !url },
  async () => {
    assert(["localhost", "127.0.0.1"].includes(new URL(url!).hostname));
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      await applyMigrations(client, await readMigrations("db/catalog"));
    } finally {
      await client.end();
    }
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      const repo = new PostgresCatalogRepository(pool);
      await repo.upsert(
        [
          {
            id: 900000001,
            name: "Pokémon",
            slug: "fixture-pokemon",
            cover: { image_id: "x" },
            total_rating_count: 1,
            genres: [{ id: 12, name: "RPG" }],
            platforms: [{ id: 6, name: "PC" }],
            game_type: 0,
            updated_at: 1,
          },
          {
            id: 900000002,
            name: "Pokémon Legends",
            slug: "fixture-pokemon-legends",
            cover: { image_id: "x" },
            total_rating_count: 10000,
            game_type: 0,
            updated_at: 1,
          },
          {
            id: 900000003,
            name: "The Witcher 3: Wild Hunt",
            slug: "fixture-witcher",
            cover: { image_id: "x" },
            game_type: 0,
            total_rating_count: 20,
            updated_at: 1,
          },
          {
            id: 900000004,
            name: "Final Fantasy",
            slug: "fixture-final-fantasy",
            cover: { image_id: "x" },
            game_type: 0,
            total_rating_count: 20,
            updated_at: 1,
          },
          {
            id: 900000005,
            name: "The Legend of Zelda: Breath of the Wild",
            slug: "fixture-zelda",
            cover: { image_id: "x" },
            game_type: 0,
            total_rating_count: 20,
            updated_at: 1,
          },
        ],
        true,
      );
      const search = new PostgresSearchProvider(pool);
      // Accents fold both ways to the same answer, and the exact name stays
      // at the top even beside a far better-known prefix match.
      const plain = (await search.search("pokemon")).map((row) => row.id);
      const accented = (await search.search("pokémon")).map((row) => row.id);
      assert.deepEqual(plain, accented, "accents fold");
      assert(
        plain.slice(0, 2).includes(900000001),
        "the exact name stays at the top",
      );
      for (const [term, id] of [
        ["witchr", 900000003],
        ["final fantasi", 900000004],
        ["zelda breath", 900000005],
      ] as const)
        assert(
          (await search.search(term)).some((row) => row.id === id),
          term,
        );
      const filters: CatalogSearchFilters = {
        query: "pokemon",
        genres: [12],
        platforms: [6],
        themes: [],
        modes: [],
        engines: [],
        types: [0],
        perspectives: [],
        publishers: [],
        publisherRole: "any",
        releaseStatus: "all",
        ratedOnly: false,
        anticipatedOnly: false,
        yearFrom: null,
        yearTo: null,
        ratingMin: null,
        ratingCountMin: null,
        sort: "popular",
        page: 1,
      };
      const result = await search.browse(filters);
      assert.equal(result.total, 1);
      assert.equal(result.rows[0].id, 900000001);
      assert.equal(
        (await search.browse({ ...filters, page: 2 })).total,
        1,
        "total survives an empty page",
      );
      await repo.upsert(
        [
          {
            id: 900000001,
            name: "Incomplete",
            slug: "fixture-pokemon",
            updated_at: 2,
          },
        ],
        false,
      );
      assert.equal(
        (await repo.byIds([900000001], true))[0].name,
        "Pokémon",
        "a card cannot replace a complete document",
      );
      assert(
        (
          await pool.query(
            "select name from catalog.entities where kind='genres' and id=12",
          )
        ).rowCount,
      );
    } finally {
      await pool.query(
        "delete from catalog.games where id>=900000001 and id<=900000005",
      );
      await pool.end();
    }
  },
);
