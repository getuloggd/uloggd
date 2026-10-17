import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  connectStateValue,
  readConnectState,
  startedBy,
} from "@/features/connections/connect-state";

/**
 * A Steam or Twitch connect is finished by the account that started it.
 *
 * A browser can hold several accounts ("Mudar de conta"). Before the state
 * named the account, switching between the start and the provider's answer
 * connected the Steam or Twitch account to whichever account was active by
 * then. The routes run for real in a child process (see the probe), with the
 * signed-in account changed between the two halves.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/features/connections/fixtures/connect-state-probe.mts",
);

type Answer = { location: string | null; cookies: string[]; reached: string[] };
type Probed = {
  answers: Record<string, Answer>;
  a: string;
  steam: { cookie: string; nonce: string };
  twitch: { cookie: string; state: string };
};

let probed: Promise<Probed>;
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

const statusOf = (answer: Answer, provider: string) =>
  new URL(answer.location!).searchParams.get(provider);

test("the state names its nonce, language and account, and reads back", () => {
  const value = connectStateValue({
    nonce: "n0nce",
    lang: "en",
    profileId: "00000000-0000-4000-8000-00000000000a",
  });
  assert.deepEqual(readConnectState(value), {
    nonce: "n0nce",
    lang: "en",
    profileId: "00000000-0000-4000-8000-00000000000a",
  });
  const state = readConnectState(value)!;
  assert.equal(startedBy(state, "00000000-0000-4000-8000-00000000000a"), true);
  assert.equal(startedBy(state, "00000000-0000-4000-8000-00000000000b"), false);
  // The previous build's `nonce:lang` keeps its language and names nobody.
  const legacy = readConnectState("n0nce:es")!;
  assert.deepEqual(legacy, { nonce: "n0nce", lang: "es", profileId: null });
  assert.equal(
    startedBy(legacy, "00000000-0000-4000-8000-00000000000a"),
    false,
  );
  for (const nothing of ["", null, undefined, "a:b:c:d"])
    assert.equal(readConnectState(nothing), null, String(nothing));
});

test("starting a connect writes the starting account into its state", async () => {
  const { answers, a, steam, twitch } = await probe();
  assert.match(answers.steamStart.location!, /^https:\/\/steamcommunity\.com/);
  assert.match(answers.twitchStart.location!, /^https:\/\/id\.twitch\.tv/);
  const steamState = readConnectState(
    decodeURIComponent(steam.cookie.split("=")[1]),
  );
  assert.deepEqual(steamState, {
    nonce: steam.nonce,
    lang: "en",
    profileId: a,
  });
  const twitchState = readConnectState(
    decodeURIComponent(twitch.cookie.split("=")[1]),
  );
  assert.deepEqual(twitchState, {
    nonce: twitch.state,
    lang: "es",
    profileId: a,
  });
  for (const cookie of [
    ...answers.steamStart.cookies,
    ...answers.twitchStart.cookies,
  ])
    assert.match(cookie, /HttpOnly/i);
});

test("the account that started it finishes it", async () => {
  const { answers, a, steam } = await probe();
  assert.equal(statusOf(answers.steamSame, "steam"), "connected");
  assert.deepEqual(answers.steamSame.reached, [
    `steam-verify:${steam.nonce}`,
    `steam-connect:${a}`,
  ]);
  assert.equal(statusOf(answers.twitchSame, "twitch"), "connected");
  assert.deepEqual(answers.twitchSame.reached, [
    "twitch-exchange:the-code",
    `twitch-connect:${a}`,
  ]);
});

test("after a switch, the callback refuses before asking the provider", async () => {
  const { answers } = await probe();
  const steam = answers.steamSwitched;
  assert.equal(statusOf(steam, "steam"), "account_changed");
  assert.equal(new URL(steam.location!).pathname, "/en/settings");
  assert.deepEqual(steam.reached, []);
  const twitch = answers.twitchSwitched;
  assert.equal(statusOf(twitch, "twitch"), "account_changed");
  assert.equal(new URL(twitch.location!).pathname, "/es/settings");
  // The code is never spent on the wrong account.
  assert.deepEqual(twitch.reached, []);
  // The state is single use either way.
  for (const [answer, name] of [
    [steam, "steam_openid_nonce"],
    [twitch, "twitch_oauth_state"],
  ] as const)
    assert.ok(
      answer.cookies.some(
        (line) => line.startsWith(`${name}=;`) || /Max-Age=0/i.test(line),
      ),
      name,
    );
});

test("a state from before the account was named is refused, in its own language", async () => {
  const { answers } = await probe();
  assert.equal(statusOf(answers.steamLegacy, "steam"), "failed");
  assert.equal(new URL(answers.steamLegacy.location!).pathname, "/en/settings");
  assert.deepEqual(answers.steamLegacy.reached, []);
  assert.equal(statusOf(answers.twitchLegacy, "twitch"), "failed");
  assert.equal(
    new URL(answers.twitchLegacy.location!).pathname,
    "/es/settings",
  );
  assert.deepEqual(answers.twitchLegacy.reached, []);
});

test("the probe's cookie names are the integrations' own", async () => {
  // The probe replaces the integrations (they are server-only), so it names
  // their cookies itself; these are the names they set.
  assert.match(
    await readFile("src/integrations/steam/steam-openid.ts", "utf8"),
    /export const STEAM_STATE_COOKIE = "steam_openid_nonce";/,
  );
  assert.match(
    await readFile("src/integrations/twitch/twitch-oauth.ts", "utf8"),
    /export const TWITCH_STATE_COOKIE = "twitch_oauth_state";/,
  );
});
