import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  overridePermissionsPolicy,
  playerPermissionsPolicy,
} from "@/shared/security/content-security-policy";

/**
 * The proxy's Arcade player branch (arcade.md 4.2), run for real in a child
 * process with only the session and our own API replaced (see the probe).
 *
 * The branch is what keeps a game frame on the approved origin: its policy is
 * the only CSP header a player document gets, it must reach every request
 * shaped like a player path (signed out, in E2E, with a forged pinned
 * header), and it never fails open: a failed or odd policy read frames
 * nothing.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/proxy-player-probe.mts",
);
const require = createRequire(import.meta.url);

type Case = {
  name: string;
  path: string;
  site?: string;
  headers?: Record<string, string>;
  session?: "none" | "signed-in" | "owes-mfa" | "owes-reenrollment" | "throws";
  policy?:
    { status: number; body: unknown } | { throws: string } | { text: string };
};
type Answer = {
  status: number;
  location: string | null;
  rewrite: string | null;
  next: string | null;
  csp: string | null;
  cspEntries: number;
  xFrameOptions: string | null;
  opener: string | null;
  permissions: string | null;
  cacheControl: string | null;
  overridden: string[] | null;
  pinned: string | null;
  reached: string[];
};

async function probe(cases: Case[], env: Record<string, string> = {}) {
  const { stdout } = await run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        ULOGGD_E2E: "",
        ARCADE_E2E_ORIGINS: "",
        ULOGGD_MAINTENANCE: "",
        NEXT_PUBLIC_MEDIA_BASE_URL: "https://media.uloggd.com",
        ...env,
        PROBE_CASES: JSON.stringify(cases),
      },
      timeout: 90_000,
    },
  );
  return JSON.parse(stdout.trim().split("\n").pop()!) as {
    answers: Record<string, Answer>;
    matcher: string[];
  };
}

const COOKIE = { cookie: "uloggd.session_token=fixture-token" };
const GAME = "https://game.example.com";
const FIXTURE = "http://arcade-fixture.localhost:3201";
const APP = "0b7f3c52-5c1e-4d0b-9a57-3f1e2d4c5b6a";
const RELEASE = "6f1d2e3c-4b5a-4968-8776-655443322110";
const LIVE = "/en/arcade/star-hopper/play";
const REVIEW = `/en/moderation/arcade/play/${RELEASE}`;
const TEST = `/en/developers/applications/${APP}/arcade/test/${RELEASE}`;
const allowed = (origin: string) => ({
  status: 200,
  body: { origin, app_id: APP, release_id: RELEASE },
});

function frameSources(answer: Answer) {
  assert.ok(answer.csp, "no policy at all");
  const found = answer.csp
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name === "frame-src");
  assert.equal(found.length, 1, answer.csp);
  return found[0].slice(1);
}

/** Every header of 4.2, one CSP, and the frame-src it should have. */
function playerHeaders(answer: Answer, frames: string[]) {
  assert.equal(answer.cspEntries, 1);
  assert.deepEqual(frameSources(answer), frames);
  assert.match(answer.csp!, /(^|; )frame-ancestors 'none'(;|$)/);
  assert.doesNotMatch(answer.csp!, /frame-src[^;]*'self'/);
  assert.equal(answer.xFrameOptions, "DENY");
  assert.equal(answer.opener, "same-origin");
  assert.match(answer.permissions!, /camera=\(\)/);
  assert.match(answer.permissions!, /fullscreen=\(self\)/);
  assert.equal(answer.cacheControl, "private, no-store");
}

test("a dotted path never reaches the proxy, and a misshapen one is a 404 under the player policy", async () => {
  const { answers, matcher } = await probe([
    {
      name: "uppercase",
      path: "/en/arcade/Star-Hopper/play",
      headers: COOKIE,
      session: "signed-in",
    },
    {
      name: "encoded dot",
      path: "/en/arcade/star%2Ehopper/play",
      headers: COOKIE,
      session: "signed-in",
    },
    {
      name: "bad uuid",
      path: "/en/moderation/arcade/play/not-a-uuid",
      headers: COOKIE,
      session: "signed-in",
    },
    { name: "case", path: "/en/ARCADE/star-hopper/play" },
    {
      name: "forged",
      path: "/en/arcade/a/play",
      headers: { ...COOKIE, "x-uloggd-frame-origin": GAME },
      session: "signed-in",
    },
  ]);
  for (const name of [
    "uppercase",
    "encoded dot",
    "bad uuid",
    "case",
    "forged",
  ]) {
    const answer = answers[name];
    assert.equal(answer.status, 404, name);
    assert.match(answer.rewrite ?? "", /\/en\/not-found$/, name);
    playerHeaders(answer, ["'none'"]);
    assert.deepEqual(answer.reached, [], `${name} asked for a policy`);
    assert.equal(answer.pinned, null);
    assert.ok(!answer.overridden?.includes("x-uloggd-frame-origin"), name);
  }

  // Next's own compilation of the proxy's matcher: a path with a dot is never
  // handed to the proxy, which is why the page refuses to mount a frame
  // without the pinned header.
  const { getMiddlewareMatchers } =
    require("next/dist/build/analysis/get-page-static-info.js") as {
      getMiddlewareMatchers: (
        matcher: string[],
        config: object,
      ) => { regexp: string }[];
    };
  const compiled = getMiddlewareMatchers(matcher, {}).map(
    ({ regexp }) => new RegExp(regexp),
  );
  const reaches = (pathname: string) =>
    compiled.some((pattern) => pattern.test(pathname));
  assert.equal(reaches("/en/arcade/star.hopper/play"), false);
  assert.equal(reaches("/en/arcade/star-hopper/play"), true);
  assert.equal(reaches(REVIEW), true);
  assert.equal(reaches(TEST), true);
});

test("signed out, the answer is the login page, still under the player policy", async () => {
  const { answers } = await probe([
    { name: "live", path: `${LIVE}?from=store` },
    { name: "review", path: REVIEW },
    { name: "stale cookie", path: LIVE, headers: COOKIE, session: "none" },
  ]);
  const live = answers.live;
  assert.equal(live.status, 307);
  const login = new URL(live.location!);
  assert.equal(login.pathname, "/en/login");
  assert.equal(login.searchParams.get("next"), `${LIVE}?from=store`);
  for (const answer of Object.values(answers)) {
    playerHeaders(answer, ["'none'"]);
    assert.deepEqual(answer.reached, []);
  }
  assert.equal(
    new URL(answers.review.location!).searchParams.get("next"),
    REVIEW,
  );
});

test("in E2E a request with no cookie still takes the branch and gets the headers", async () => {
  const { answers } = await probe(
    [
      { name: "no cookie", path: LIVE },
      {
        name: "fixture",
        path: LIVE,
        headers: COOKIE,
        session: "signed-in",
        policy: allowed(FIXTURE),
      },
      // Not the player: the suite's early return is unchanged for other pages.
      { name: "store", path: "/en/arcade/star-hopper" },
    ],
    {
      ULOGGD_E2E: "1",
      ARCADE_E2E_ORIGINS: `${FIXTURE},http://arcade-evil.localhost:3202`,
    },
  );
  assert.equal(answers["no cookie"].status, 307);
  playerHeaders(answers["no cookie"], ["'none'"]);
  // The fixture origin pins only because this run is E2E (next test).
  playerHeaders(answers.fixture, [FIXTURE]);
  assert.equal(answers.fixture.pinned, FIXTURE);
  assert.equal(answers.store.csp, null);
  assert.equal(answers.store.next, "1");
});

test("a signed-in player gets exactly the pinned origin, and the page gets it in the header", async () => {
  const { answers } = await probe([
    {
      name: "live",
      path: `${LIVE}?kind=review&target=${RELEASE}`,
      headers: { ...COOKIE, "x-uloggd-frame-origin": "https://evil.example" },
      session: "signed-in",
      policy: allowed(GAME),
    },
    {
      // An account only marked for re-enrolment has no code to give: live
      // play does not ask for one.
      name: "live owes reenrollment",
      path: LIVE,
      headers: COOKIE,
      session: "owes-reenrollment",
      policy: allowed(GAME),
    },
    {
      // A two-factor account whose session has not given its code (a switch
      // into it, a passkey sign-in before the code) plays as nobody until it
      // does, so it goes to the code first, frames nothing and asks nothing.
      name: "live owes mfa",
      path: LIVE,
      headers: COOKIE,
      session: "owes-mfa",
      policy: allowed(GAME),
    },
    {
      name: "review",
      path: REVIEW,
      headers: COOKIE,
      session: "signed-in",
      policy: allowed(GAME),
    },
    {
      name: "test",
      path: TEST,
      headers: COOKIE,
      session: "signed-in",
      policy: allowed(GAME),
    },
    // Outside E2E the fixture origin is just a loopback http origin.
    {
      name: "fixture outside e2e",
      path: LIVE,
      headers: COOKIE,
      session: "signed-in",
      policy: allowed(FIXTURE),
    },
  ]);
  const live = answers.live;
  assert.equal(live.status, 200);
  assert.equal(live.next, "1");
  playerHeaders(live, [GAME]);
  // The forged header was replaced by the pinned one, never passed on.
  assert.equal(live.pinned, GAME);
  assert.ok(live.overridden?.includes("x-uloggd-frame-origin"));
  // The kind is the path's, whatever the query says, and the query is built
  // from the matched segments.
  assert.deepEqual(live.reached, [
    "/api/arcade/frame-policy?kind=live&target=star-hopper cookie=uloggd.session_token=fixture-token",
  ]);
  playerHeaders(answers["live owes reenrollment"], [GAME]);
  const owes = answers["live owes mfa"];
  assert.equal(owes.status, 307);
  const code = new URL(owes.location!);
  assert.equal(code.pathname, "/en/auth/mfa");
  assert.equal(code.searchParams.get("next"), LIVE);
  assert.equal(owes.pinned, null);
  assert.deepEqual(owes.reached, []);
  playerHeaders(owes, ["'none'"]);
  playerHeaders(answers.review, [GAME]);
  assert.match(
    answers.review.reached[0],
    new RegExp(`^/api/arcade/frame-policy\\?kind=review&target=${RELEASE} `),
  );
  playerHeaders(answers.test, [GAME]);
  assert.match(
    answers.test.reached[0],
    new RegExp(`^/api/arcade/frame-policy\\?kind=test&target=${RELEASE} `),
  );
  playerHeaders(answers["fixture outside e2e"], ["'none'"]);
  assert.equal(answers["fixture outside e2e"].pinned, null);
});

test("review and test need a session that passed its second factor", async () => {
  const { answers } = await probe([
    {
      name: "review",
      path: REVIEW,
      headers: COOKIE,
      session: "owes-mfa",
      policy: allowed(GAME),
    },
    {
      name: "test",
      path: TEST,
      headers: COOKIE,
      session: "owes-mfa",
      policy: allowed(GAME),
    },
    // Re-enrolment is still a factor these ask for, unlike live play.
    {
      name: "review reenrollment",
      path: REVIEW,
      headers: COOKIE,
      session: "owes-reenrollment",
      policy: allowed(GAME),
    },
  ]);
  for (const answer of Object.values(answers)) {
    assert.equal(answer.status, 307);
    const mfa = new URL(answer.location!);
    assert.equal(mfa.pathname, "/en/auth/mfa");
    assert.ok(mfa.searchParams.get("next")?.startsWith("/en/"));
    playerHeaders(answer, ["'none'"]);
    assert.deepEqual(answer.reached, []);
  }
});

test("anything but a clean answer frames nothing, and the incoming header is still dropped", async () => {
  const forged = { ...COOKIE, "x-uloggd-frame-origin": GAME };
  const cases: Case[] = [
    { name: "unreachable", path: LIVE, policy: { throws: "ECONNREFUSED" } },
    {
      name: "refused",
      path: LIVE,
      policy: { status: 403, body: { origin: GAME } },
    },
    {
      name: "server error",
      path: LIVE,
      policy: { status: 500, body: { origin: GAME } },
    },
    { name: "not json", path: LIVE, policy: { text: "<html>" } },
    {
      name: "null origin",
      path: LIVE,
      policy: {
        status: 200,
        body: { origin: null, app_id: null, release_id: null },
      },
    },
    {
      name: "wrapped",
      path: LIVE,
      policy: { status: 200, body: { data: { origin: GAME } } },
    },
    {
      name: "self",
      path: LIVE,
      policy: { status: 200, body: { origin: "'self'" } },
    },
    {
      name: "uloggd",
      path: LIVE,
      policy: { status: 200, body: { origin: "https://uloggd.com" } },
    },
    {
      name: "wildcard",
      path: LIVE,
      policy: { status: 200, body: { origin: "https://*.example.com" } },
    },
    {
      name: "injection",
      path: LIVE,
      policy: { status: 200, body: { origin: `${GAME}; script-src *` } },
    },
    {
      name: "two",
      path: LIVE,
      policy: { status: 200, body: { origin: `${GAME} https://evil.example` } },
    },
    {
      name: "port",
      path: LIVE,
      policy: { status: 200, body: { origin: `${GAME}:8443` } },
    },
    {
      name: "path",
      path: LIVE,
      policy: { status: 200, body: { origin: `${GAME}/play` } },
    },
    {
      name: "array",
      path: LIVE,
      policy: { status: 200, body: { origin: [GAME] } },
    },
    {
      name: "other release",
      path: REVIEW,
      policy: {
        status: 200,
        body: {
          origin: GAME,
          app_id: APP,
          release_id: "11111111-2222-4333-8444-555555555555",
        },
      },
    },
    {
      name: "other app",
      path: TEST,
      policy: {
        status: 200,
        body: {
          origin: GAME,
          app_id: "11111111-2222-4333-8444-555555555555",
          release_id: RELEASE,
        },
      },
    },
    {
      name: "session unreadable",
      path: LIVE,
      session: "throws",
      policy: allowed(GAME),
    },
  ];
  const { answers } = await probe(
    cases.map((item) => ({ session: "signed-in", ...item, headers: forged })),
  );
  for (const { name } of cases) {
    const answer = answers[name];
    assert.equal(answer.status, 200, name);
    assert.equal(answer.next, "1", name);
    playerHeaders(answer, ["'none'"]);
    assert.equal(answer.pinned, null, name);
    assert.ok(
      !answer.overridden?.includes("x-uloggd-frame-origin"),
      `${name} passed the forged header on`,
    );
  }
  assert.deepEqual(answers["session unreadable"].reached, []);
});

test("the rest of the site is unchanged: no player headers, and the whole developer portal asks for the second factor", async () => {
  const { answers } = await probe([
    { name: "store signed out", path: "/en/arcade/star-hopper" },
    { name: "directory signed out", path: "/en/arcade" },
    { name: "playground", path: "/en/arcade/playground" },
    {
      name: "portal arcade",
      path: `/en/developers/applications/${APP}/arcade`,
      headers: COOKIE,
      session: "owes-mfa",
    },
    {
      name: "portal releases",
      path: `/en/developers/applications/${APP}/arcade/releases`,
      headers: COOKIE,
      session: "owes-mfa",
    },
    {
      name: "portal app",
      path: `/en/developers/applications/${APP}`,
      headers: COOKIE,
      session: "owes-mfa",
    },
    // Every page of the portal writes through the database, which refuses a
    // session that owes its code: deleting an app from such a session failed
    // with nothing said about why.
    {
      name: "portal list",
      path: "/en/developers/applications",
      headers: COOKIE,
      session: "owes-mfa",
    },
    {
      name: "portal home",
      path: "/en/developers/home",
      headers: COOKIE,
      session: "owes-mfa",
    },
    { name: "developers landing", path: "/en/developers" },
  ]);
  for (const name of [
    "store signed out",
    "directory signed out",
    "playground",
  ]) {
    assert.equal(answers[name].next, "1", name);
    assert.equal(answers[name].csp, null, name);
    assert.equal(answers[name].opener, null, name);
  }
  for (const name of [
    "portal arcade",
    "portal releases",
    "portal app",
    "portal list",
    "portal home",
  ]) {
    assert.equal(answers[name].status, 307, name);
    assert.equal(
      new URL(answers[name].location!).pathname,
      "/en/auth/mfa",
      name,
    );
    assert.equal(answers[name].csp, null, name);
  }
  // The public landing is not the portal.
  assert.equal(answers["developers landing"].next, "1");
});

test("a signed-in visit to the login page goes on to its next, never back to the login page", async () => {
  const { answers } = await probe([
    {
      name: "next",
      path: "/en/login?next=%2Fen%2Fdevelopers%2Fapplications",
      headers: COOKIE,
      session: "signed-in",
    },
    {
      name: "itself",
      path: "/en/login?next=%2Fen%2Flogin%3Fnext%3D%252Fen",
      headers: COOKIE,
      session: "signed-in",
    },
    {
      name: "elsewhere",
      path: "/en/login?next=https%3A%2F%2Fevil.example%2F",
      headers: COOKIE,
      session: "signed-in",
    },
  ]);
  const at = (name: string) => new URL(answers[name].location!);
  assert.equal(answers.next.status, 307);
  assert.equal(at("next").pathname, "/en/developers/applications");
  assert.equal(at("itself").pathname, "/en");
  assert.equal(at("elsewhere").pathname, "/en");
  assert.equal(at("elsewhere").host, at("next").host);
});

/**
 * The development URL's player document (arcade.md 7): the app's owner
 * frames a URL they set, on loopback or https with a port. Its target is the
 * app, its policy answer names the base release (which the path does not
 * carry), and only its final answer gets the widened policy.
 */
const OVERRIDE = `/en/developers/applications/${APP}/arcade/override/play`;
const BASE_RELEASE = "22222222-3333-4444-8555-666666666666";
const LOCAL = "http://localhost:5173";
const SITE = "https://uloggd.com";
const CEILING = playerPermissionsPolicy();
const overrideAt = (origin: string, app: unknown = APP) => ({
  status: 200,
  body: { origin, app_id: app, release_id: BASE_RELEASE },
});

test("the development URL's page needs a session that passed its second factor, and frames nothing before", async () => {
  const { answers } = await probe([
    {
      name: "signed out",
      path: `${OVERRIDE}?from=portal`,
      site: SITE,
      policy: overrideAt(LOCAL),
    },
    {
      name: "owes mfa",
      path: OVERRIDE,
      site: SITE,
      headers: { ...COOKIE, "x-uloggd-frame-origin": LOCAL },
      session: "owes-mfa",
      policy: overrideAt(LOCAL),
    },
    {
      name: "trailing slash",
      path: `${OVERRIDE}/`,
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: overrideAt(LOCAL),
    },
    {
      name: "uppercase",
      path: OVERRIDE.toUpperCase().replace("/EN/", "/en/"),
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: overrideAt(LOCAL),
    },
    {
      name: "not an app",
      path: "/en/developers/applications/not-a-uuid/arcade/override/play",
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: overrideAt(LOCAL),
    },
  ]);
  const login = new URL(answers["signed out"].location!);
  assert.equal(answers["signed out"].status, 307);
  assert.equal(login.pathname, "/en/login");
  assert.equal(login.searchParams.get("next"), `${OVERRIDE}?from=portal`);
  const mfa = new URL(answers["owes mfa"].location!);
  assert.equal(answers["owes mfa"].status, 307);
  assert.equal(mfa.pathname, "/en/auth/mfa");
  assert.equal(mfa.searchParams.get("next"), OVERRIDE);
  for (const name of ["trailing slash", "uppercase", "not an app"]) {
    assert.equal(answers[name].status, 404, name);
    assert.match(answers[name].rewrite ?? "", /\/en\/not-found$/, name);
  }
  for (const [name, answer] of Object.entries(answers)) {
    // The ceiling, untouched, and nothing framed: the loopback grant is
    // only ever on the document that pinned its origin.
    playerHeaders(answer, ["'none'"]);
    assert.equal(answer.permissions, CEILING, name);
    assert.deepEqual(answer.reached, [], `${name} asked for a policy`);
    assert.equal(answer.pinned, null, name);
    assert.ok(!answer.overridden?.includes("x-uloggd-frame-origin"), name);
  }
});

test("the development URL pins its own origin by app, and only its final document is widened", async () => {
  const { answers } = await probe([
    {
      name: "loopback",
      // The kind is the path's, whatever the query says.
      path: `${OVERRIDE}?kind=live&target=star-hopper`,
      site: SITE,
      headers: { ...COOKIE, "x-uloggd-frame-origin": "https://evil.example" },
      session: "signed-in",
      policy: overrideAt(LOCAL),
    },
    {
      name: "https with a port",
      path: OVERRIDE,
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: overrideAt("https://dev.studio.io:8443"),
    },
    {
      // The answer's release is the base release, never in the path; an
      // answer without one still pins.
      name: "no release",
      path: OVERRIDE,
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: {
        status: 200,
        body: { origin: LOCAL, app_id: APP, release_id: null },
      },
    },
    {
      // Another loopback name than the site's own is another site.
      name: "local site, other name",
      path: OVERRIDE,
      headers: COOKIE,
      session: "signed-in",
      policy: overrideAt("http://my-game.localhost:5173"),
    },
  ]);
  const loopback = answers.loopback;
  assert.equal(loopback.status, 200);
  assert.equal(loopback.next, "1");
  playerHeaders(loopback, [LOCAL]);
  assert.equal(loopback.pinned, LOCAL);
  assert.ok(loopback.overridden?.includes("x-uloggd-frame-origin"));
  assert.deepEqual(loopback.reached, [
    `/api/arcade/frame-policy?kind=override&target=${APP} cookie=uloggd.session_token=fixture-token`,
  ]);
  assert.equal(loopback.permissions, overridePermissionsPolicy(LOCAL));
  assert.notEqual(loopback.permissions, CEILING);
  assert.match(
    loopback.permissions!,
    /(^|, )local-network-access=\("http:\/\/localhost:5173"\)(,|$)/,
  );
  assert.match(
    loopback.permissions!,
    /(^|, )loopback-network=\("http:\/\/localhost:5173"\)(,|$)/,
  );
  assert.match(loopback.permissions!, /(^|, )local-network=\(\)(,|$)/);

  const https = answers["https with a port"];
  playerHeaders(https, ["https://dev.studio.io:8443"]);
  assert.equal(https.pinned, "https://dev.studio.io:8443");
  // Not loopback: the ceiling, exactly.
  assert.equal(https.permissions, CEILING);

  playerHeaders(answers["no release"], [LOCAL]);
  assert.equal(answers["no release"].pinned, LOCAL);

  const local = answers["local site, other name"];
  playerHeaders(local, ["http://my-game.localhost:5173"]);
  assert.equal(
    local.permissions,
    overridePermissionsPolicy("http://my-game.localhost:5173"),
  );
});

test("a development URL that is not the app's, or is on the site's own hostname, pins nothing", async () => {
  const forged = { ...COOKIE, "x-uloggd-frame-origin": LOCAL };
  const cases: Omit<Case, "path">[] = [
    {
      name: "other app",
      policy: overrideAt(LOCAL, "11111111-2222-4333-8444-555555555555"),
    },
    { name: "no app", policy: overrideAt(LOCAL, null) },
    { name: "app as array", policy: overrideAt(LOCAL, [APP]) },
    // A local run of the site: the game would share its cookies.
    {
      name: "site hostname",
      site: "http://localhost:3100",
      policy: overrideAt(LOCAL),
    },
    {
      name: "site hostname, same port",
      site: "http://localhost:3100",
      policy: overrideAt("http://localhost:3100"),
    },
    {
      // Next writes 127.0.0.1 as localhost in `nextUrl`; the Host header is
      // what the browser used.
      name: "site address",
      site: "http://127.0.0.1:3100",
      policy: overrideAt("http://127.0.0.1:5173"),
    },
    {
      // Behind a router the request's URL names the listener, not the site:
      // the browser's Host still decides.
      name: "listener name",
      site: "http://replica-7f3a:80",
      headers: { host: "localhost:3100" },
      policy: overrideAt(LOCAL),
    },
    {
      name: "forwarded host",
      site: "http://replica-7f3a:80",
      headers: { "x-forwarded-host": "edge.example, localhost:3100" },
      policy: overrideAt(LOCAL),
    },
    { name: "ipv6 loopback", policy: overrideAt("http://[::1]:5173") },
    { name: "private address", policy: overrideAt("http://10.0.0.5:3000") },
    {
      name: "cleartext public",
      policy: overrideAt("http://dev.studio.io:8080"),
    },
    { name: "uloggd", policy: overrideAt("https://uloggd.com:8443") },
    { name: "path", policy: overrideAt(`${LOCAL}/play`) },
    { name: "injection", policy: overrideAt(`${LOCAL}; script-src *`) },
    { name: "self", policy: overrideAt("'self'") },
    {
      name: "refused",
      policy: { status: 403, body: { origin: LOCAL, app_id: APP } },
    },
    { name: "unreachable", policy: { throws: "ECONNREFUSED" } },
    { name: "not json", policy: { text: "<html>" } },
  ];
  const { answers } = await probe(
    cases.map((item) => ({
      site: SITE,
      session: "signed-in" as const,
      ...item,
      path: OVERRIDE,
      headers: { ...forged, ...item.headers },
    })),
  );
  for (const { name } of cases) {
    const answer = answers[name];
    assert.equal(answer.status, 200, name);
    assert.equal(answer.next, "1", name);
    playerHeaders(answer, ["'none'"]);
    assert.equal(answer.permissions, CEILING, name);
    assert.equal(answer.pinned, null, name);
    assert.ok(
      !answer.overridden?.includes("x-uloggd-frame-origin"),
      `${name} passed the forged header on`,
    );
  }
});

test("the other kinds keep the release grammar: a development URL's origin pins none of them", async () => {
  const { answers } = await probe([
    {
      name: "test",
      path: TEST,
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: allowed(LOCAL),
    },
    {
      name: "live",
      path: LIVE,
      site: SITE,
      headers: COOKIE,
      session: "signed-in",
      policy: allowed("https://game.example.com:8443"),
    },
  ]);
  for (const [name, answer] of Object.entries(answers)) {
    playerHeaders(answer, ["'none'"]);
    assert.equal(answer.permissions, CEILING, name);
  }
});
