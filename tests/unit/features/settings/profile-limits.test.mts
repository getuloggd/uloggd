import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import { PROFILE_TEXT_LIMITS } from "@/features/settings/profile-types";

const root = new URL("../../../../", import.meta.url);

/**
 * The profile form's limits are the save's limits.
 *
 * Two layers refuse long text: the route's WRITABLE table and the database's
 * update_profile_settings. The form allowed an 80-character name and a
 * 100-character YouTube handle while the route refused anything over 60, so
 * every such save failed with "tente de novo", which could never work. The
 * form now reads PROFILE_TEXT_LIMITS, and this keeps that table equal to the
 * smaller of the two layers, so moving either one without it fails here.
 */
async function routeLimits() {
  const source = await readFile(
    new URL("src/app/api/v1/profile/route.ts", root),
    "utf8",
  );
  const table = source.match(/const WRITABLE = \[([\s\S]*?)\] as const/)?.[1];
  assert.ok(table, "the route's WRITABLE table is missing");
  return Object.fromEntries(
    [...table.matchAll(/\[\s*"(\w+)",\s*([\d_]+)\s*\]/g)].map(
      ([, field, max]) => [field, Number(max.replace(/_/g, ""))],
    ),
  ) as Record<string, number>;
}

/** Every definition of the function, so the strictest one counts. */
async function databaseLimits() {
  const limits: Record<string, number> = {};
  const keep = (field: string, value: number) => {
    limits[field] = Math.min(limits[field] ?? Infinity, value);
  };
  for (const folder of ["db/migrations/", "db/baseline/"]) {
    const files = (await readdir(new URL(folder, root))).filter((name) =>
      name.endsWith(".sql"),
    );
    for (const name of files) {
      const sql = await readFile(new URL(folder + name, root), "utf8");
      for (const [body] of sql.matchAll(
        /FUNCTION public\.update_profile_settings\([\s\S]*?\$function\$;/g,
      )) {
        const length = (column: string) =>
          body.match(
            new RegExp(`char_length\\(trim\\(new_${column}\\)\\) > (\\d+)`),
          )?.[1];
        const pattern = (column: string) =>
          body.match(
            new RegExp(`new_${column}\\) !~ '\\^\\[[^\\]]+\\]\\{1,(\\d+)\\}`),
          )?.[1];
        for (const column of ["display_name", "pronouns", "bio", "thought"]) {
          const found = length(column);
          if (found) keep(column, Number(found));
        }
        for (const column of [
          "youtube_username",
          "instagram_username",
          "twitter_username",
        ]) {
          const found = pattern(column);
          if (found) keep(column, Number(found));
        }
      }
    }
  }
  return limits;
}

test("the profile form's limits are the smaller of the route's and the database's", async () => {
  const route = await routeLimits();
  const database = await databaseLimits();
  for (const [field, limit] of Object.entries(PROFILE_TEXT_LIMITS)) {
    assert.ok(route[field], `the route has no limit for ${field}`);
    assert.ok(database[field], `the database has no limit for ${field}`);
    assert.equal(
      limit,
      Math.min(route[field], database[field]),
      `${field}: the form allows ${limit}, the route ${route[field]}, the database ${database[field]}`,
    );
  }
});

test("the profile form takes every length from the shared table", async () => {
  const source = await readFile(
    new URL(
      "src/features/settings/components/profile-settings-panel.tsx",
      root,
    ),
    "utf8",
  );
  // A number written into a maxLength is how the form drifted the first time.
  // The showcase's 10,000 is the editor's own and is checked by the route.
  const literal = [...source.matchAll(/maxLength=\{(\d+)\}/g)]
    .map(([, value]) => Number(value))
    .filter((value) => value !== 10000);
  assert.deepEqual(literal, []);
  for (const field of Object.keys(PROFILE_TEXT_LIMITS))
    assert.match(source, new RegExp(`L\\.${field}`), `${field} is not used`);
});

test("the route never lets through a length the database refuses", async () => {
  // A value between the two limits used to pass the route and come back from
  // update_profile_settings as a bare refusal, which neither the form nor an
  // integration could act on. The route is now never the looser of the two.
  const route = await routeLimits();
  const database = await databaseLimits();
  for (const [field, limit] of Object.entries(route)) {
    assert.ok(database[field], `the database has no limit for ${field}`);
    assert.ok(
      limit <= database[field],
      `${field}: the route allows ${limit}, the database only ${database[field]}`,
    );
  }
});
