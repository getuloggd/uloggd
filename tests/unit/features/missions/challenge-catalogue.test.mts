import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  CHALLENGE_KINDS,
  challengeText,
  isChallengeKind,
  rewardSourceText,
} from "@/features/missions/challenge-catalogue.ts";
import { RESOURCES } from "@/features/docs/api-reference.ts";

/**
 * The challenge kinds as the interface words them, held to the ones the
 * database counts (migration 0158), and the new routes held to their
 * documented scope and bucket.
 */

/** The kind check in force: the last migration that states it. */
async function kindCheck() {
  let found: string | null = null;
  for (const file of [
    "0158_mission_challenges.sql",
    "0160_mission_notices.sql",
  ]) {
    const sql = await readFile(
      path.join(process.cwd(), "db/migrations", file),
      "utf8",
    );
    found =
      /mission_challenges_kind_known\s+CHECK \(kind IN \(([^)]*)\)\)/.exec(
        sql,
      )?.[1] ?? found;
  }
  return found;
}

test("the kinds the build words are the ones the database allows", async () => {
  const allowed = await kindCheck();
  assert.ok(allowed, "the kind check was found");
  assert.deepEqual(
    [...allowed.matchAll(/'([A-Z_]+)'/g)].map((match) => match[1]).sort(),
    [...CHALLENGE_KINDS].sort(),
  );
});

test("every kind is named and explained in three languages, for any goal and period, without an em dash", () => {
  for (const kind of CHALLENGE_KINDS)
    for (const period of ["WEEK", "MONTH"] as const)
      for (const goal of [1, 2, 12]) {
        const text = challengeText(kind, goal, period, "Role-playing (RPG)");
        assert.ok(text, kind);
        for (const line of [...text.name, ...text.rule]) {
          assert.ok(line.trim().length > 0, kind);
          assert.ok(!line.includes("\u2014"), `${kind}: ${line}`);
          assert.ok(!line.includes("undefined"), `${kind}: ${line}`);
        }
        assert.ok(text.name[0].includes(String(goal)), `${kind} says its goal`);
      }
  assert.equal(challengeText("FROM_A_NEWER_RELEASE", 1, "WEEK"), null);
  assert.equal(challengeText("GENRE", 1, "MONTH"), null, "a genre is needed");
  assert.deepEqual(
    challengeText("GENRE", 1, "MONTH", "Role-playing (RPG)")?.name,
    [
      "Zere 1 jogo de RPG",
      "Finish 1 game: Role-playing (RPG)",
      "Termina 1 juego de Rol (RPG)",
    ],
  );
  assert.equal(isChallengeKind("FROM_A_NEWER_RELEASE"), false);
});

test("a count is singular for one and plural otherwise", () => {
  assert.equal(
    challengeText("COMPLETE_GAMES", 1, "WEEK")?.name[1],
    "Finish 1 game",
  );
  assert.equal(
    challengeText("COMPLETE_GAMES", 3, "MONTH")?.name[0],
    "Zere 3 jogos",
  );
  assert.equal(rewardSourceText("streak", 30, null)[1], "30-day streak");
  assert.equal(
    rewardSourceText("challenge", null, "MONTH")[2],
    "Desafío del mes",
  );
});

test("the challenge and reward routes are documented as profile writes", () => {
  const endpoints =
    RESOURCES.find((resource) => resource.slug === "missions")?.endpoints ?? [];
  for (const [method, route] of [
    ["POST", "/api/v1/missions/challenges/{slug}"],
    ["DELETE", "/api/v1/missions/challenges/{slug}"],
    ["POST", "/api/v1/missions/rewards"],
  ]) {
    const endpoint = endpoints.find(
      (one) => one.method === method && one.path === route,
    );
    assert.ok(endpoint, `${method} ${route} is documented`);
    assert.equal(endpoint.scope, "profile.write");
    assert.equal(endpoint.bucket, "write");
  }
});
