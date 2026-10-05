import "../../scripts/testing/require-test-database";
import test from "node:test";
import assert from "node:assert/strict";
import { Client, Pool } from "pg";
import { config } from "dotenv";
import { PostgresCatalogRepository } from "../../src/integrations/catalog-postgres/catalog-repository";
import { PostgresSearchProvider } from "../../src/integrations/catalog-postgres/search-provider";
import type { CatalogDocument } from "../../src/integrations/igdb/catalog-document";
import {
  applyMigrations,
  readMigrations,
} from "../../scripts/db/migration-runner";

/**
 * Search relevance against a real PostgreSQL with the catalogue migrations:
 * the search keys (compact, sequence numbers, alias keys), their indexes, and
 * the ranking rules they feed. The fixture is a small catalogue built to
 * reproduce each failure this pass fixed: a better-known sibling outranking
 * the sequel typed (Mega Man X vs X5), a joined spelling ("megamanx5"), an
 * arabic number for a roman one ("darksouls3"), a typo beside a number
 * ("witchr 3") and a Chinese alias that collapsed to an English word.
 */
config({ path: ".env.local", quiet: true });
const url = process.env.CATALOG_TEST_DATABASE_URL;
const BASE = 920_000_000;

/** A complete, visible game; `fame` stands in for how well known it is. */
const game = (
  id: number,
  name: string,
  fame: number,
  extra: Record<string, unknown> = {},
) =>
  ({
    id: BASE + id,
    name,
    slug: `fixture-quality-${id}`,
    summary: "A game.",
    cover: { image_id: "cover" },
    first_release_date: 900_000_000,
    platforms: [{ id: 19, name: "Super Nintendo Entertainment System" }],
    involved_companies: [
      { company: { id: 1, name: "Studio", slug: "studio" }, developer: true },
    ],
    websites: [{ url: "https://example.com" }],
    game_type: 0,
    total_rating_count: fame,
    updated_at: 100,
    ...extra,
  }) as unknown as CatalogDocument;

const FIXTURE = [
  game(1, "Mega Man", 6000, { alternative_names: [{ name: "Megaman" }] }),
  game(2, "Mega Man X", 9000, {
    alternative_names: [{ name: "Megaman X" }, { name: "Rockman X" }],
  }),
  game(3, "Mega Man X2", 5000),
  game(4, "Mega Man X4", 4000, {
    alternative_names: [{ name: "Megaman X4" }],
  }),
  game(5, "Mega Man X5", 300, { alternative_names: [{ name: "Rockman X5" }] }),
  game(6, "Mega Man X6", 250),
  game(7, "Mega Man 5", 2000),
  game(8, "Persona 5", 20000),
  game(10, "Dark Souls", 20000),
  game(11, "Dark Souls II", 15000),
  game(12, "Dark Souls III", 9000, { alternative_names: [{ name: "DS3" }] }),
  game(20, "Resident Evil", 15000),
  game(21, "Resident Evil 4", 8000, { alternative_names: [{ name: "RE4" }] }),
  game(30, "The Witcher", 8000),
  game(31, "The Witcher 3: Wild Hunt", 30000),
  game(32, "Bubble Witch 3 Saga", 3000),
  game(33, "Witch Rise", 50),
  game(40, "Grand Theft Auto V", 30000, {
    alternative_names: [{ name: "GTA 5" }, { name: "GTA V" }],
  }),
  game(41, "Grand Theft Auto: Vice City", 25000, {
    alternative_names: [{ name: "GTA Vice City" }],
  }),
  game(50, "The Legend of Zelda", 12000),
  game(51, "Hyrule Warriors: Age of Calamity", 9000, {
    alternative_names: [{ name: "Zelda无双 灾厄启示录" }],
  }),
  game(60, "Chrono Trigger", 10000),
];

const ids = (rows: { id: number }[]) => rows.map((row) => row.id - BASE);

test(
  "search keys rank the sequel typed, in any spelling, above better-known siblings",
  { skip: !url },
  async () => {
    assert(["localhost", "127.0.0.1"].includes(new URL(url!).hostname));
    const client = new Client({ connectionString: url });
    await client.connect();
    try {
      // Applying twice is a no-op: the runner and the IF NOT EXISTS guards.
      await applyMigrations(client, await readMigrations("db/catalog"));
      await applyMigrations(client, await readMigrations("db/catalog"));
    } finally {
      await client.end();
    }
    const pool = new Pool({ connectionString: url, max: 1 });
    try {
      // The keys and their indexes exist.
      const indexes = (
        await pool.query<{ indexname: string }>(
          "select indexname from pg_indexes where schemaname='catalog' and tablename='games'",
        )
      ).rows.map((row) => row.indexname);
      for (const name of [
        "games_name_compact",
        "games_name_sequence",
        "games_alias_keys",
      ])
        assert(indexes.includes(name), `${name} exists`);
      const [keys] = (
        await pool.query(
          `select catalog.compact('Mega-Man X5!') as compact,
             catalog.sequence_key('Dark Souls III') as sequence,
             catalog.numbers('Final Fantasy X-2') as numbers,
             catalog.compact('Zelda无双 灾厄启示录') as cjk,
             catalog.alias_keys(array['gta 5','dark souls iii']) as aliases`,
        )
      ).rows;
      assert.equal(keys.compact, "megamanx5");
      assert.equal(keys.sequence, "darksouls3");
      assert.deepEqual(keys.numbers.toSorted(), [10, 2].toSorted());
      assert.equal(
        keys.cjk,
        "zelda无双灾厄启示录",
        "letters of any script stay",
      );
      assert.deepEqual(keys.aliases.toSorted(), [
        "darksouls3",
        "darksoulsiii",
        "gta5",
      ]);

      await new PostgresCatalogRepository(pool).upsert(FIXTURE, true);
      const search = new PostgresSearchProvider(pool);
      const top = async (query: string) => ids(await search.search(query, 12));

      for (const query of [
        "megaman x5",
        "mega man x5",
        "megamanx5",
        "Mega-Man X5",
        "mega man x 5",
      ]) {
        const order = await top(query);
        assert.equal(order[0], 5, `${query}: Mega Man X5 first`);
        assert(!order.includes(8), `${query}: no Persona 5 for a shared 5`);
      }
      // The wrong sequel sinks without vanishing.
      const siblings = await top("megaman x5");
      assert(siblings.includes(2), "Mega Man X still listed, below X5");

      assert.equal((await top("megaman"))[0], 1, "joined spelling");
      for (const query of ["dark souls 3", "darksouls3", "dark souls iii"]) {
        const order = await top(query);
        assert.equal(order[0], 12, `${query}: Dark Souls III first`);
        assert(order.indexOf(10) === -1 || order.indexOf(10) > 0, query);
      }
      for (const query of ["resident evil 4", "residentevil4", "re4"])
        assert.equal((await top(query))[0], 21, `${query}: Resident Evil 4`);
      for (const query of ["gta 5", "gta5", "gta v"]) {
        const order = await top(query);
        assert.equal(order[0], 40, `${query}: Grand Theft Auto V`);
      }

      // A typo beside a number: the number picks the sequel, the typo the
      // series, and a shared number alone does not.
      const witcher3 = await top("witchr 3");
      assert.equal(witcher3[0], 31, "witchr 3: The Witcher 3");
      assert(
        witcher3.indexOf(32) === -1 || witcher3.indexOf(32) > 0,
        "Bubble Witch 3 below",
      );
      const witcher = await top("witchr");
      assert(
        witcher.slice(0, 2).includes(30),
        "witchr: The Witcher near the top",
      );
      assert(
        witcher.indexOf(33) === -1 || witcher.indexOf(33) > witcher.indexOf(30),
        "witchr does not read as Witch R(ise)",
      );

      // A Chinese alias no longer collapses into an exact "zelda".
      assert.equal((await top("zelda"))[0], 50, "zelda: the Zelda game");
      assert.equal((await top("chrono trig"))[0], 60, "prefix");

      // The private diagnostics say why.
      const [why] = await search.explain("megaman x5", 3);
      assert.equal(why.id, BASE + 5);
      assert.equal(why.match, "exact compact");
      const sibling = (await search.explain("megaman x5", 12)).find(
        (row) => row.id === BASE + 2,
      );
      assert.equal(sibling?.sequence, "conflict");
    } finally {
      await pool.query("delete from catalog.games where id>=$1 and id<$2", [
        BASE,
        BASE + 1000,
      ]);
      await pool.end();
    }
  },
);
