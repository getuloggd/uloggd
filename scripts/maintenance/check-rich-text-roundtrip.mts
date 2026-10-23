import { fileURLToPath } from "node:url";
import pg from "pg";
import { loadTestEnvironment } from "../testing/load-test-environment";
import type { DialectName } from "../../src/shared/text/markdown/dialects";
import { canonical } from "../../src/shared/text/markdown/codec/canonical";
import {
  parseMarkdown,
  saveMarkdown,
  serializeMarkdown,
} from "../../src/shared/text/markdown/codec/markdown-codec";
import { drawnKey } from "../../src/shared/text/markdown/codec/piece";
import { parsedOriginal } from "../../src/shared/text/markdown/codec/serialize";
import { FIELDS as COMPACT_FIELDS, localDatabase } from "./audit-rich-text.mts";

/**
 * The rich text codec over every stored text of a local copy
 * (docs/architecture/rich-text.md, section 2, "Tests", item 7): each text
 * must come back byte for byte from its parse (1), its untouched document
 * must save as the text itself, and written fresh it must draw as it did,
 * parse as it did, and write again the same (2). It also
 * counts the texts the editor would show with source atoms, the parts it
 * cannot show as nodes.
 *
 * Reads a local database only, like `audit-rich-text.mts`: the test
 * environment's guard, then a refusal of any host that is not this machine
 * (the URL's own, or one named by a `host` or `hostaddr` parameter), inside
 * a read-only transaction. Point it at the test database or at a portable
 * restore (`npm run db:portable:restore`) in a local database named for
 * tests, with `DIRECT_URL`:
 *
 *   ULOGGD_ALLOW_TEST_DATABASE=1 npx tsx scripts/maintenance/check-rich-text-roundtrip.mts
 *
 * It prints counts per field, never a text's words or a row's id.
 */

type Field = { name: string; dialect: DialectName; select: string };

/** Every stored text the editors will write, each in its dialect. */
export const FIELDS: readonly Field[] = [
  {
    name: "reviews.content",
    dialect: "review",
    select: "select content as text from public.reviews",
  },
  {
    name: "profiles.drawer",
    dialect: "showcase",
    select: "select drawer as text from public.profiles",
  },
  ...(["draft", "published"] as const).map((column) => ({
    name: `profile_layouts.${column} text blocks`,
    dialect: "showcase" as const,
    // Every text block's body, in each section's columns.
    select: `select block->'config'->>'body' as text from public.profile_layouts, jsonb_array_elements(case when jsonb_typeof(${column}->'sections')='array' then ${column}->'sections' else '[]'::jsonb end) as section, jsonb_array_elements(case when jsonb_typeof(section->'columns')='array' then section->'columns' else '[]'::jsonb end) as columns, jsonb_array_elements(case when jsonb_typeof(columns->'blocks')='array' then columns->'blocks' else '[]'::jsonb end) as block where block->>'type' = 'text'`,
  })),
  {
    name: "diary_entries.note",
    dialect: "note",
    select: "select note as text from public.diary_entries",
  },
  ...COMPACT_FIELDS.map(({ name, dialect, select }) => ({
    name,
    dialect,
    select,
  })),
];

export type Result = {
  /** `serialize(parse(x))` reusing the original is not `x`. */
  lossless: boolean;
  /** The untouched document's save is refused, or is not `x`. */
  saved: boolean;
  /** Written fresh, the text draws differently. */
  drawn: boolean;
  /** Written fresh, the text parses differently. */
  parsed: boolean;
  /** Written fresh twice, the two writings differ. */
  stable: boolean;
  /** Source atoms the editor would show. */
  sources: number;
};

/**
 * Checks (1) and (2) on one text; true where something is wrong. Throws
 * where the parse itself failed (the editor would show the whole text as
 * one source atom), which the run counts as an error.
 */
export function checkText(text: string, dialect: DialectName): Result {
  const doc = parseMarkdown(text, dialect);
  if (parsedOriginal(text, dialect).failed)
    throw new Error("the parse failed and kept the whole text as source");
  const lossless =
    serializeMarkdown(doc, dialect, text, { reuse: "blocks" }) !== text;
  const save = saveMarkdown(doc, dialect, text, { report: false });
  const fresh = serializeMarkdown(doc, dialect, undefined, { reuse: "none" });
  const again = parseMarkdown(fresh, dialect);
  return {
    lossless,
    saved: !save.ok || save.text !== text,
    drawn: drawnKey(fresh, dialect) !== drawnKey(text, dialect),
    parsed:
      canonical(again.content, "renumber") !==
      canonical(doc.content, "renumber"),
    stable:
      serializeMarkdown(again, dialect, undefined, { reuse: "none" }) !== fresh,
    sources: doc.content.filter((block) => block.type === "sourceBlock").length,
  };
}

type Tally = {
  rows: number;
  lossless: number;
  saved: number;
  drawn: number;
  parsed: number;
  stable: number;
  withSources: number;
  sources: number;
  errors: number;
};

async function main() {
  // The test guard first: the flag, loopback, a test database's name and no
  // production host, for every connection the environment holds.
  loadTestEnvironment({ requireFlag: true });
  const database = localDatabase(
    process.env.DIRECT_URL || process.env.DATABASE_URL,
  );
  const client = new pg.Client({
    connectionString: database.connectionString,
    connectionTimeoutMillis: 10_000,
  });
  await client.connect();
  const results: Array<{ field: Field; tally: Tally | null }> = [];
  try {
    await client.query("begin transaction read only");
    for (const field of FIELDS) {
      const tally: Tally = {
        rows: 0,
        lossless: 0,
        saved: 0,
        drawn: 0,
        parsed: 0,
        stable: 0,
        withSources: 0,
        sources: 0,
        errors: 0,
      };
      await client.query("savepoint field");
      try {
        await client.query(
          `declare check_rows no scroll cursor for select written from (${field.select}) as stored(written) where written is not null and btrim(written) <> ''`,
        );
        for (;;) {
          const { rows } = await client.query<{ written: string }>(
            "fetch 500 from check_rows",
          );
          if (!rows.length) break;
          for (const { written } of rows) {
            tally.rows++;
            try {
              const result = checkText(written, field.dialect);
              if (result.lossless) tally.lossless++;
              if (result.saved) tally.saved++;
              if (result.drawn) tally.drawn++;
              if (result.parsed) tally.parsed++;
              if (result.stable) tally.stable++;
              if (result.sources) tally.withSources++;
              tally.sources += result.sources;
            } catch {
              // Counted, never printed: the error could quote the text.
              tally.errors++;
            }
          }
        }
        await client.query("close check_rows");
        await client.query("release savepoint field");
        results.push({ field, tally });
      } catch (error) {
        // A copy older than the field (no such table or column) skips it.
        const code = (error as { code?: string }).code;
        if (code !== "42P01" && code !== "42703") throw error;
        await client.query("rollback to savepoint field");
        results.push({ field, tally: null });
      }
    }
    await client.query("rollback");
  } finally {
    await client.end();
  }

  console.log(`Rich text round trip of ${database.label} (read only)`);
  console.log(
    "Per field: rows, then the rows that fail each check, and the rows the editor would show with source atoms.\n",
  );
  let failures = 0;
  for (const { field, tally } of results) {
    const label = `${field.name} [${field.dialect}]`.padEnd(52);
    if (!tally) {
      console.log(`${label} not in this database`);
      continue;
    }
    failures +=
      tally.lossless +
      tally.saved +
      tally.drawn +
      tally.parsed +
      tally.stable +
      tally.errors;
    console.log(
      `${label} rows ${String(tally.rows).padStart(7)}  lossless ${tally.lossless}  saved ${tally.saved}  drawn ${tally.drawn}  parsed ${tally.parsed}  stable ${tally.stable}  errors ${tally.errors}  with source atoms ${tally.withSources} (${tally.sources} atoms)`,
    );
  }
  console.log(
    failures
      ? `\n${failures} failed checks: the codec must not ship over these texts.`
      : "\nEvery text passes (1), its untouched save and (2).",
  );
  if (failures) process.exitCode = 1;
}

// Run, not imported: the unit tests import the checks.
if (process.argv[1] === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(`check-rich-text-roundtrip: ${(error as Error).message}`);
    process.exit(1);
  });
