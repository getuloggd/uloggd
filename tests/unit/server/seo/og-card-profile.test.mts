import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

/**
 * A suspended account's card. `/profiles/:u` still answers a suspended
 * account's row, with its `suspension`, because the page needs it to say the
 * account is suspended; every person card used to draw the account from that
 * row anyway (survey defect 10). `readCardProfile` is the one guard: it
 * answers null for a suspended account, and the routes draw the plain card
 * for null. These tests hold the guard, and hold every person card to it.
 */
const ROOT = process.cwd();
const run = promisify(execFile);

test("a suspended account reads as no profile, an active one as its row", async () => {
  // Run for real: `og-data.ts` is server-only, which needs the react-server
  // condition, so in a child process. The API is a stand-in answering what
  // `/profiles/:u` answers.
  const data = pathToFileURL(path.join(ROOT, "src/server/seo/og-data.ts")).href;
  const probe = `
    const { readCardProfile } = await import(${JSON.stringify(data)});
    const asked = [];
    const api = (answer) => ({
      optional: async (path) => { asked.push(path); return answer; },
    });
    const ana = { username: "ana", display_name: "Ana", verified: true };
    console.log(JSON.stringify({
      banned: await readCardProfile(
        api({ data: ana, suspension: [{ banned_until: null }] }), "ana"),
      suspended: await readCardProfile(
        api({ data: ana, suspension: [{ banned_until: "2099-01-01T00:00:00Z" }] }), "ana"),
      active: await readCardProfile(api({ data: ana, suspension: [] }), "ana"),
      unsaid: await readCardProfile(api({ data: ana }), "ana"),
      missing: await readCardProfile(api(null), "ana"),
      empty: await readCardProfile(api({ data: null, suspension: [] }), "ana"),
      asked,
    }));
  `;
  const { stdout } = await run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "-e",
      probe,
    ],
    { cwd: ROOT, timeout: 60_000 },
  );
  const seen = JSON.parse(stdout.trim().split("\n").pop()!);

  // Suspended for good or for a while: nothing of the account is drawn.
  assert.equal(seen.banned, null);
  assert.equal(seen.suspended, null);
  // An active account is its row, whether the answer lists no suspension or
  // leaves the field out.
  assert.deepEqual(seen.active, {
    username: "ana",
    display_name: "Ana",
    verified: true,
  });
  assert.deepEqual(seen.unsaid, seen.active);
  // No profile (404) or a row without a username: nothing to draw either.
  assert.equal(seen.missing, null);
  assert.equal(seen.empty, null);
  assert.ok(seen.asked.every((asked: string) => asked === "/profiles/ana"));
});

async function files(dir: string, keep: (name: string) => boolean) {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await files(full, keep)));
    else if (keep(entry.name)) found.push(full);
  }
  return found;
}

test("every person card reads its person through readCardProfile", async () => {
  const routes = await files(
    path.join(ROOT, "src/app/[lang]"),
    (name) => name === "opengraph-image.tsx",
  );
  const builders = (
    await files(path.join(ROOT, "src/server/seo"), (name) =>
      /\.tsx?$/.test(name),
    )
  ).filter((file) => path.basename(file) !== "og-data.ts");

  // Nobody reads the profile itself but the guard: a `/profiles/<name>`
  // with nothing after the name is the read that carries `suspension`.
  for (const file of [...routes, ...builders]) {
    const source = await readFile(file, "utf8");
    assert.doesNotMatch(
      source,
      /\/profiles\/\$\{[^}]+\}[`"'?]/,
      `${path.relative(ROOT, file)} reads a profile without readCardProfile`,
    );
  }

  // Every card addressed by a username, and the two shelves an id route
  // answers for a username, goes through the guard, directly or through
  // `workspaceCard` (library, reviews, gallery), which does.
  const person = routes.filter(
    (file) =>
      file.includes(`${path.sep}[username]${path.sep}`) ||
      file.includes(`lists${path.sep}[id]`) ||
      file.includes(`awards${path.sep}[id]`),
  );
  assert.ok(person.length >= 10, `only found ${person.length} person cards`);
  for (const file of person) {
    const source = await readFile(file, "utf8");
    assert.match(
      source,
      /readCardProfile\(|workspaceCard\(/,
      `${path.relative(ROOT, file)} draws a person without readCardProfile`,
    );
  }
  const workspace = await readFile(
    path.join(ROOT, "src/server/seo/og-workspace-card.tsx"),
    "utf8",
  );
  assert.match(workspace, /await readCardProfile\(api, username\)/);
});
