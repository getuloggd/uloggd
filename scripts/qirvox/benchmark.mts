/**
 * npm run qirvox:benchmark -- [--label=name] [--engine=cli|native]
 *
 * Qirvox judged by the same corpus and the same judge as today's PostgreSQL
 * search (scripts/catalog/search-corpus.ts, `npm run catalog:benchmark`),
 * on the snapshot written by `qirvox:export`, then timed in-process.
 *
 * Needs .qirvox/games.ndjson (names, types and tiers for the judge) and an
 * index at .qirvox/games.qvx (`qirvox build`). Writes a report to
 * .migration-artifacts/qirvox/.
 */
import { execFileSync } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import {
  judge,
  SEARCH_CORPUS,
  type JudgedRow,
  type SearchFixture,
} from "../catalog/search-corpus";

const label =
  process.argv.find((v) => v.startsWith("--label="))?.split("=")[1] ?? "run";
const BIN = "qirvox/target/release/qirvox";
const INDEX = ".qirvox/games.qvx";

type Game = JudgedRow & { folded: string };
const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();

const games = new Map<number, Game>();
for await (const line of createInterface({
  input: createReadStream(".qirvox/games.ndjson"),
})) {
  if (!line) continue;
  const row = JSON.parse(line);
  const id = Number(row.id);
  games.set(id, {
    id,
    name: row.name,
    type: row.category ?? 0,
    tier: row.tier,
    folded: fold(row.name),
  });
}

// As the PostgreSQL benchmark does: one obscure (tier 1) and one noise
// (tier 0) title no other game shares must each stay findable by name.
const nameCount = new Map<string, number>();
for (const game of games.values())
  nameCount.set(game.folded, (nameCount.get(game.folded) ?? 0) + 1);
const cases: SearchFixture[] = [...SEARCH_CORPUS];
for (const tier of [1, 0]) {
  const game = [...games.values()]
    .sort((a, b) => a.id - b.id)
    .find(
      (g) =>
        g.tier === tier &&
        g.name.length >= 8 &&
        g.name.length <= 40 &&
        /^[A-Za-z][A-Za-z0-9 :]+$/.test(g.name) &&
        nameCount.get(g.folded) === 1,
    );
  if (game)
    cases.push({
      query: game.name,
      expectedTopN: [
        {
          n: 3,
          pattern: new RegExp(
            `^${game.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
          ),
        },
      ],
    });
}

await mkdir(".migration-artifacts/qirvox", { recursive: true });
const queriesFile = ".migration-artifacts/qirvox/queries.json";
await writeFile(queriesFile, JSON.stringify(cases.map((c) => c.query)));

type Result = {
  hits: { id: string; score: number; explain?: Record<string, unknown> }[];
  candidates: number;
};
const results: Record<string, Result> = JSON.parse(
  execFileSync(BIN, ["topn", INDEX, queriesFile, "--limit", "12"], {
    maxBuffer: 1 << 28,
  }).toString(),
);

let failures = 0;
const quality = cases.map((item) => {
  const result = results[item.query];
  const rows = result.hits.map((hit) => games.get(Number(hit.id))!);
  const problems = judge(item, rows);
  if (problems.length) failures++;
  return {
    query: item.query,
    top5: rows
      .slice(0, 5)
      .map((row) => `${row.name} [t${row.tier} type ${row.type}]`),
    candidates: result.candidates,
    pass: problems.length === 0,
    problems,
  };
});

for (const row of quality)
  console.log(
    `${row.pass ? "pass" : "FAIL"}  ${row.query.padEnd(28)} ${row.top5[0] ?? "(nothing)"}${row.pass ? "" : `\n      ${row.problems.join("; ")}\n      top5: ${row.top5.join(" | ")}`}`,
  );
console.log(`\n${cases.length - failures}/${cases.length} pass`);

const report = {
  at: new Date().toISOString(),
  label,
  games: games.size,
  corpusSize: cases.length,
  qualityPassed: cases.length - failures,
  qualityFailures: failures,
  quality,
};
await writeFile(
  `.migration-artifacts/qirvox/quality-${label}-${report.at.replace(/[:.]/g, "-")}.json`,
  JSON.stringify(report, null, 2),
);
if (failures) process.exitCode = 1;
