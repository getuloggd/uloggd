import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { canonicalAuthOrigin } from "@/integrations/better-auth/origin";

/**
 * Every redirect a route handler makes lands on the public site.
 *
 * Behind Square Cloud's edge a handler's `request.url` is the internal
 * listener, `https://squarecloud.app:80`. The OAuth callback built its
 * redirects on it, so signing in with Google, Discord or Twitch ended on
 * ERR_SSL_PROTOCOL_ERROR. Each route is run here against exactly that URL.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/auth/fixtures/redirect-probe.mts",
);

async function probe(scenario: string) {
  const { stdout } = await run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
      scenario,
    ],
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 60_000 },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as Record<
    string,
    string | null
  >;
}

function assertPublic(answers: Record<string, string | null>) {
  for (const [route, location] of Object.entries(answers)) {
    if (route.endsWith("-connect") && location?.includes("id.twitch.tv"))
      continue;
    if (route === "steam-connect" && location?.includes("steamcommunity.com"))
      continue;
    assert.ok(location, `${route} did not redirect`);
    assert.equal(
      new URL(location).origin,
      "https://uloggd.com",
      `${route} sent the browser to ${location}`,
    );
  }
}

test("signed out, every handler redirects to the public origin", async () => {
  const answers = await probe("signed-out");
  assertPublic(answers);
  assert.equal(
    answers.callback,
    "https://uloggd.com/pt-BR/login?error=oauth&next=%2Fpt-BR%2Flists",
  );
  assert.equal(
    answers["callback-locale"],
    "https://uloggd.com/pt-BR/login?error=locale",
  );
  assert.equal(answers.signout, "https://uloggd.com/pt-BR/login");
  assert.equal(answers["steam-connect"], "https://uloggd.com/pt-BR/login");
  assert.equal(answers["twitch-connect"], "https://uloggd.com/pt-BR/login");
});

test("after a provider signs somebody in, the callback stays on the public origin", async () => {
  const answers = await probe("signed-in");
  assertPublic(answers);
  assert.equal(answers.callback, "https://uloggd.com/pt-BR/lists");
  assert.equal(
    answers["steam-callback"],
    "https://uloggd.com/pt-BR/settings?tab=connections&steam=cancelled",
  );
  assert.equal(
    answers["twitch-callback"],
    "https://uloggd.com/pt-BR/settings?tab=connections&twitch=cancelled",
  );
});

test("a new account is sent to onboarding on the public origin", async () => {
  const answers = await probe("new-account");
  assert.equal(
    answers.callback,
    "https://uloggd.com/pt-BR/onboarding/username",
  );
});

test("a session that owes its second factor goes to the code step, then back through the callback to its destination", async () => {
  // In production a two-factor account signing in with a passkey reached the
  // callback still owing its code; the bootstrap was refused, the handler
  // threw, and the browser showed ERR_INVALID_RESPONSE. The probe's
  // bootstrap throws in this scenario, so reaching it would fail the run.
  const answers = await probe("owes-mfa");
  const location = new URL(answers.callback!);
  assert.equal(location.origin, "https://uloggd.com");
  assert.equal(location.pathname, "/pt-BR/auth/mfa");
  assert.equal(
    location.searchParams.get("next"),
    "/pt-BR/auth/callback?next=%2Fpt-BR%2Flists",
  );
});

test("a refused bootstrap still lands on the destination, never on a broken response", async () => {
  const answers = await probe("bootstrap-fails");
  assert.equal(answers.callback, "https://uloggd.com/pt-BR/lists");
});

test("the canonical origin refuses anything that is not a bare https origin", () => {
  assert.equal(
    canonicalAuthOrigin({ BETTER_AUTH_URL: "https://uloggd.com" }),
    "https://uloggd.com",
  );
  assert.equal(
    canonicalAuthOrigin({ BETTER_AUTH_URL: "http://localhost:3100" }),
    "http://localhost:3100",
  );
  for (const value of [
    "http://uloggd.com",
    "https://uloggd.com/pt-BR",
    "https://uloggd.com?x=1",
    "https://user:pass@uloggd.com",
  ])
    assert.throws(() => canonicalAuthOrigin({ BETTER_AUTH_URL: value }));
  assert.throws(() => canonicalAuthOrigin({}));
});

test("no route handler builds a redirect from the request's own address", async () => {
  const files = [
    "src/app/[lang]/(platform)/auth/callback/route.ts",
    "src/app/[lang]/(platform)/auth/signout/route.ts",
    "src/app/api/steam/connect/route.ts",
    "src/app/api/steam/callback/route.ts",
    "src/app/api/twitch/connect/route.ts",
    "src/app/api/twitch/callback/route.ts",
  ];
  for (const file of files) {
    const source = await readFile(path.join(process.cwd(), file), "utf8");
    assert.doesNotMatch(
      source,
      /new URL\([^)]*request\.url\)|request\.nextUrl\.origin/,
      `${file} builds an address from the internal listener`,
    );
  }
});
