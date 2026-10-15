import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * The Arcade routes that decide a page's status, run for real in a child
 * process with only the session, our own API and the drawn components
 * replaced (see the probe).
 *
 * A route's `notFound()` gives a real 404 only above its loading boundary:
 * inside it the shell has already streamed under a 200. So the owner's test
 * and development URL decide in their layouts, and the store page refuses a
 * slug no game could have before it asks the API anything.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/features/arcade/fixtures/player-routes-probe.mts",
);
const NOT_FOUND = "NEXT_HTTP_ERROR_FALLBACK;404";

type Outcome = { thrown?: string; drew?: unknown; asked: string[] };

let probed: Promise<{
  app: string;
  release: string;
  answers: Record<string, Outcome>;
}>;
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
    {
      env: {
        ...process.env,
        NODE_ENV: "test",
        NEXT_PUBLIC_SITE_URL: "https://uloggd.com",
      },
      timeout: 90_000,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

async function answer(name: string) {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
}

test("the owner's test is a 404 for anyone else, decided above the loading boundary", async () => {
  const dir =
    "src/app/[lang]/(player)/developers/applications/[id]/arcade/test/[releaseId]";
  // The layout of a segment wraps that segment's loading boundary.
  await access(path.join(process.cwd(), dir, "layout.tsx"));
  await access(path.join(process.cwd(), dir, "loading.tsx"));

  const { app } = await probe();
  const read = `read /account/apps/${app}`;
  for (const name of [
    "test: another account's app",
    "test: an app the reader may not see",
  ])
    assert.deepEqual(await answer(name), {
      thrown: NOT_FOUND,
      asked: ["session", read],
    });
  // The owner gets the page, from one read of the app.
  assert.deepEqual(await answer("test: the owner"), {
    drew: "the page",
    asked: ["session", read],
  });
  // Any other failure is left to the launch, which refuses a non-owner too.
  assert.equal((await answer("test: the API failed")).drew, "the page");
  // An id no app could have is refused before anything is asked.
  assert.deepEqual(await answer("test: an id outside the pattern"), {
    thrown: NOT_FOUND,
    asked: [],
  });
});

test("a test without a session goes to sign in, never told the app does not exist", async () => {
  // A session the proxy could not read lets the request through; the layout
  // asks for it before the app, so a 401 never reads as a missing app.
  const { app, release } = await probe();
  const signedOut = await answer("test: no session");
  assert.deepEqual(signedOut.asked, ["session"]);
  assert.match(
    signedOut.thrown ?? "",
    new RegExp(
      `^NEXT_REDIRECT;replace;/pt-BR/login\\?next=${encodeURIComponent(
        `/pt-BR/developers/applications/${app}/arcade/test/${release}`,
      )};307;`,
    ),
  );
});

test("the development URL's player is a 404 for anyone but the owner, decided above the loading boundary", async () => {
  const dir =
    "src/app/[lang]/(player)/developers/applications/[id]/arcade/override/play";
  await access(path.join(process.cwd(), dir, "layout.tsx"));
  await access(path.join(process.cwd(), dir, "loading.tsx"));

  const { app } = await probe();
  const read = `read /account/apps/${app}`;
  for (const name of [
    "override: another account's app",
    "override: an app the reader may not see",
  ])
    assert.deepEqual(await answer(name), {
      thrown: NOT_FOUND,
      asked: ["session", read],
    });
  assert.deepEqual(await answer("override: the owner"), {
    drew: "the page",
    asked: ["session", read],
  });
  // Any other failure is left to the launch, which refuses a non-owner too.
  assert.equal((await answer("override: the API failed")).drew, "the page");
  assert.deepEqual(await answer("override: an id outside the pattern"), {
    thrown: NOT_FOUND,
    asked: [],
  });
});

test("the development URL's player without a session goes to sign in", async () => {
  const { app } = await probe();
  const signedOut = await answer("override: no session");
  assert.deepEqual(signedOut.asked, ["session"]);
  assert.match(
    signedOut.thrown ?? "",
    new RegExp(
      `^NEXT_REDIRECT;replace;/pt-BR/login\\?next=${encodeURIComponent(
        `/pt-BR/developers/applications/${app}/arcade/override/play`,
      )};307;`,
    ),
  );
});

test("a development URL's page with no policy says why, from the owner's read", async () => {
  const { app } = await probe();
  const read = `read /account/apps/${app}/arcade/override`;
  const why = async (name: string) => {
    const found = await answer(name);
    assert.deepEqual(found.asked, [read], name);
    return found.drew;
  };
  assert.deepEqual(await why("unpinned: none saved"), { why: "none" });
  // Expired comes before what blocks it, which then only repeats it.
  assert.deepEqual(await why("unpinned: expired"), { why: "expired" });
  assert.deepEqual(await why("unpinned: blocked"), {
    why: "refused",
    reason: "listing_not_found",
  });
  assert.deepEqual(await why("unpinned: the session owes its code"), {
    why: "refused",
    reason: "mfa_required",
  });
  // Nothing more to say: the cover says it in general words.
  assert.equal(await why("unpinned: it would open"), null);
  assert.equal(await why("unpinned: the read failed"), null);
});

test("a slug no game could have is not found, never a failed load", async () => {
  // The API refuses these as a bad request, which reads as a load failure.
  for (const slug of ["Neon-Run", "x", "foo.bar", "neon-"]) {
    assert.deepEqual(await answer(`store: ${slug}`), {
      thrown: NOT_FOUND,
      asked: [],
    });
    assert.deepEqual(await answer(`store metadata: ${slug}`), {
      drew: {},
      asked: [],
    });
  }
  const read = "read /arcade/apps/neon-run";
  assert.deepEqual(await answer("store: a game that is not listed"), {
    thrown: NOT_FOUND,
    asked: [read, "session"],
  });
  // A real failure is still said to be one, with its retry.
  assert.deepEqual((await answer("store: the API failed")).drew, [
    "ServerReadError",
  ]);
  assert.deepEqual((await answer("store: a listed game")).drew, [
    "ArcadeStorePage",
  ]);
});
