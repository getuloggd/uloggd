import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";

const root = new URL("../../../../", import.meta.url);
const read = (file: string) => readFile(new URL(file, root), "utf8");

/**
 * The reasons a report may give are the database's enum, the route's list
 * and the reference's sentence, three copies with nothing tying them
 * together. SPOILER reached the enum in a migration while the route still
 * refused it as "not one of" the reasons; this keeps the three equal.
 *
 * SCAM stays in the enum, unused: only the retired Arcade took it, and its
 * database objects are kept without a migration (docs/architecture/database.md).
 */
const RETIRED = new Set(["SCAM"]);

async function databaseReasons() {
  const reasons = new Set<string>();
  const baseline = await read("db/baseline/0200_postgresql_baseline.sql");
  const created = baseline.match(
    /CREATE TYPE public\."ReportReason" AS ENUM \(([\s\S]*?)\);/,
  )?.[1];
  assert.ok(created, "the baseline creates ReportReason");
  for (const [, value] of created.matchAll(/'([A-Z_]+)'/g)) reasons.add(value);
  const migrations = (await readdir(new URL("db/migrations/", root)))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  for (const name of migrations) {
    const sql = await read(`db/migrations/${name}`);
    for (const [, value] of sql.matchAll(
      /ALTER TYPE public\."ReportReason" ADD VALUE(?: IF NOT EXISTS)? '([A-Z_]+)'/g,
    ))
      reasons.add(value);
  }
  for (const value of RETIRED) reasons.delete(value);
  return reasons;
}

test("the route takes every reason the database has, and no other", async () => {
  const route = await read("src/app/api/v1/reports/route.ts");
  const list = route.match(/const REASONS = \[([\s\S]*?)\] as const/)?.[1];
  assert.ok(list, "the route's REASONS list is missing");
  const accepted = new Set([...list.matchAll(/"([A-Z_]+)"/g)].map((m) => m[1]));
  assert.deepEqual([...accepted].sort(), [...(await databaseReasons())].sort());
});

test("the reference names every reason in all three languages", async () => {
  const reference = await read("src/features/docs/api-reference.ts");
  const block = reference.slice(
    reference.indexOf('path: "/api/v1/reports"'),
    reference.indexOf('slug: "account"'),
  );
  const note = block.slice(block.indexOf('name: "reason"'));
  const lines = note.split("\n").slice(0, 8).join("\n");
  for (const reason of await databaseReasons()) {
    const mentions = lines.match(new RegExp(`\\b${reason}\\b`, "g")) ?? [];
    assert.ok(
      mentions.length >= 3,
      `${reason} is not in every language of the reason note`,
    );
  }
});
