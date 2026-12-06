import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What disconnecting a linked account does, beyond its database write.
 *
 * Xbox keeps the player's sealed XSTS token and the last presence answer in
 * Redis for the profile's "jogando agora" chip (docs/operations/xbox-live.md,
 * "Playing now"). They belong to the link, so unlinking forgets them at once
 * instead of leaving a usable token to lapse, and the privacy policy says so.
 * The route and `forgetXboxPresence` run for real in a child process (see
 * the probe); what `disconnect_xbox()` does to rows is tests/db.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/disconnect-route-probe.mts",
);

type Answer = {
  status: number;
  body: { data?: unknown; error?: { code: string } };
  steps: { sql?: string; as?: string | null; forgot?: string[] }[];
};

let probed: Promise<{ viewer: string; answers: Record<string, Answer> }>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

test("unlinking Xbox forgets the kept token and presence answer, after the link is gone", async () => {
  const { viewer } = await probe();
  const found = await answer("xbox");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.deepEqual(found.body.data, { service: "xbox", connected: false });
  assert.deepEqual(found.steps, [
    { sql: "select public.disconnect_xbox()", as: viewer },
    { forgot: [`xbox:presence:${viewer}`, `xbox:xsts:${viewer}`] },
  ]);
});

test("unlinking Twitch or Steam touches no Xbox state", async () => {
  for (const service of ["steam", "twitch"]) {
    const found = await answer(service);
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.deepEqual(
      found.steps.map((step) => step.sql ?? step.forgot),
      [`select public.disconnect_${service}()`],
    );
  }
});

test("a disconnect the database refused forgets nothing", async () => {
  const found = await answer("refused");
  assert.notEqual(found.status, 200);
  assert.equal(
    found.steps.some((step) => step.forgot),
    false,
  );
});

test("a missing or failing Redis never fails the disconnect", async () => {
  for (const name of ["withoutRedis", "redisFails", "redisBroken"]) {
    const found = await answer(name);
    assert.equal(found.status, 200, `${name}: ${JSON.stringify(found.body)}`);
    assert.deepEqual(found.body.data, { service: "xbox", connected: false });
  }
});
