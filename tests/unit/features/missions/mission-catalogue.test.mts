import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  MISSIONS,
  findMission,
  missionHref,
} from "@/features/missions/mission-catalogue.ts";
import { RESOURCES } from "@/features/docs/api-reference.ts";
import type { MissionsAnswer } from "@/features/missions/mission-types.ts";

/**
 * The mission catalogue as the interface knows it, held to the one the
 * database records (migration 0156, and 0158's two more), and the
 * documented answer held to the contract the page and the header read.
 */

const MISSION_MIGRATIONS = ["0156_missions.sql", "0158_mission_challenges.sql"];

function readMigration(file: string) {
  return readFile(path.join(process.cwd(), "db/migrations", file), "utf8");
}

async function migrationCatalogue() {
  const rows = [];
  for (const file of MISSION_MIGRATIONS) {
    const seed = /INSERT INTO public\.missions [^;]*;/.exec(
      await readMigration(file),
    );
    assert.ok(seed, `${file} seeds missions`);
    for (const match of seed[0].matchAll(
      /\('([a-z0-9-]+)', '([a-z_]+)', (\d+), (\d+)\)/g,
    ))
      rows.push({
        slug: match[1],
        family: match[2],
        goal: Number(match[3]),
        position: Number(match[4]),
      });
  }
  return rows;
}

test("the build's catalogue is the database's, slug for slug and in order", async () => {
  const rows = await migrationCatalogue();
  assert.equal(rows.length, 6, "the migrations' catalogue was read");
  assert.deepEqual(
    MISSIONS.map((mission) => [mission.slug, mission.family, mission.goal]),
    rows
      .sort((a, b) => a.position - b.position)
      .map((row) => [row.slug, row.family, row.goal]),
  );
});

test("the families the build knows are the ones the database allows", async () => {
  // The latest migration that states the check is the one in force.
  const sql = await readMigration(MISSION_MIGRATIONS.at(-1)!);
  const allowed = /missions_family_known CHECK \(family IN \(([^)]*)\)\)/.exec(
    sql,
  );
  assert.ok(allowed, "the family check was found");
  assert.deepEqual(
    [...allowed[1].matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).sort(),
    [...new Set(MISSIONS.map((mission) => mission.family))].sort(),
  );
});

test("every mission is named and explained in three languages, without an em dash", () => {
  const slugs = new Set<string>();
  for (const mission of MISSIONS) {
    assert.ok(!slugs.has(mission.slug), `duplicate ${mission.slug}`);
    slugs.add(mission.slug);
    for (const text of [...mission.name, ...mission.rule]) {
      assert.ok(text.trim().length > 0, mission.slug);
      assert.ok(!text.includes("\u2014"), `${mission.slug}: ${text}`);
    }
    assert.equal(findMission(mission.slug), mission);
  }
  assert.equal(findMission("from-a-newer-release"), null);
  assert.equal(missionHref("es", "lists"), "/es/lists");
});

test("the documented answer of GET /api/v1/missions is the contract's shape", () => {
  const endpoint = RESOURCES.find(
    (resource) => resource.slug === "missions",
  )?.endpoints.find(
    (one) => one.method === "GET" && one.path === "/api/v1/missions",
  );
  assert.ok(endpoint?.example, "the endpoint has an example");
  assert.equal(endpoint.scope, "profile.read");
  assert.equal(endpoint.bucket, "read");
  const documented = JSON.parse(endpoint.example).data as MissionsAnswer;
  const shape: MissionsAnswer = {
    day: "2026-12-06",
    time_zone: "America/Sao_Paulo",
    resets_at: "2026-12-07T03:00:00.000Z",
    daily: [
      { slug: "add-game", position: 1, goal: 1, progress: 0, done: false },
    ],
    done: 0,
    complete: false,
    streak: {
      current: 0,
      best: 0,
      protections: 0,
      protections_max: 2,
      today: false,
    },
    challenges: [
      {
        slug: "week-2026-11-30",
        period: "WEEK",
        kind: "COMPLETE_DAYS",
        genre: null,
        goal: 4,
        starts_on: "2026-11-30",
        ends_on: "2026-12-06",
        reward_draws: 1,
        joined: false,
        progress: 0,
        completed: false,
        people: { joined: 0, completed: 0 },
      },
    ],
    rewards: {
      ready: 0,
      waiting: null,
      available_at: null,
      owed: [
        {
          reward_key: "streak:7",
          source: "streak",
          challenge: null,
          period: null,
          mark: 7,
          draws: 1,
          paid: 0,
        },
      ],
    },
  };
  assert.deepEqual(Object.keys(documented).sort(), Object.keys(shape).sort());
  assert.deepEqual(
    Object.keys(documented.daily[0]).sort(),
    Object.keys(shape.daily[0]).sort(),
  );
  assert.deepEqual(
    Object.keys(documented.streak).sort(),
    Object.keys(shape.streak).sort(),
  );
  assert.ok(documented.challenges?.length && documented.rewards?.owed.length);
  assert.deepEqual(
    Object.keys(documented.challenges[0]).sort(),
    Object.keys(shape.challenges![0]).sort(),
  );
  assert.deepEqual(
    Object.keys(documented.rewards).sort(),
    Object.keys(shape.rewards!).sort(),
  );
  assert.deepEqual(
    Object.keys(documented.rewards.owed[0]).sort(),
    Object.keys(shape.rewards!.owed[0]).sort(),
  );
  for (const mission of documented.daily)
    assert.ok(findMission(mission.slug), `${mission.slug} is a real mission`);
  assert.equal(
    Date.parse(documented.resets_at) -
      Date.parse(`${documented.day}T00:00:00-03:00`),
    86_400_000,
    "the example renews at the next midnight in São Paulo",
  );
});
