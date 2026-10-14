#!/usr/bin/env node
/**
 * Makes a new Arcade identity signing key (arcade.md 5.3).
 *
 *   npm run arcade:key -- --out <file outside any repository> [--kid arc-YYYY-MM]
 *
 * Writes the private JWK (P-256, ES256) to the file the owner names and
 * prints only what is public: the kid and the coordinates, which the docs
 * publish for pinned verifiers. The private half never reaches the terminal,
 * the clipboard or this repository: the script refuses any path inside a git
 * work tree, and refuses to overwrite an existing file.
 *
 * The file holds one JSON object. Adding `"state": "verify"` (later
 * `"sign"`) to it gives one entry of `ARCADE_ID_KEYS`, which the owner sets
 * on every replica, never in `.env.local`.
 */
import { generateKeyPairSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const KID = /^arc-[0-9]{4}-(?:0[1-9]|1[0-2])(?:-[a-z0-9]{1,16})?$/;

function fail(message) {
  console.error(`generate-identity-key: ${message}`);
  process.exit(1);
}

function option(name) {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith("--")) fail(`--${name} needs a value`);
  return value;
}

const out = option("out");
if (!out)
  fail(
    "say where to write the private key: --out <file outside any repository>",
  );
const now = new Date();
const kid =
  option("kid") ??
  `arc-${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
if (!KID.test(kid)) fail(`the kid must look like arc-YYYY-MM, not ${kid}`);

const target = path.resolve(process.cwd(), out);
const directory = path.dirname(target);
if (!existsSync(directory)) fail(`${directory} does not exist`);
if (existsSync(target))
  fail(`${target} exists; this script never overwrites a key`);

// Compared through real paths, so a junction or symlink into the checkout
// counts as the checkout, and case-insensitively where the file system is.
const fold = (value) =>
  process.platform === "win32" ? value.toLowerCase() : value;
// Outside means a first segment of exactly "..": a folder inside the
// checkout may be named "..keys", which only starts with the two dots.
const inside = (parent, child) => {
  const relative = path.relative(fold(parent), fold(child));
  return (
    relative === "" ||
    (relative !== ".." &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
};
const repository = realpathSync(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
);
const destination = path.join(realpathSync(directory), path.basename(target));
if (inside(repository, destination))
  fail("refusing to write a private key inside this repository");
// Any git work tree, not only this one: a worktree of this repository lives
// beside it, and no repository is a place for a signing key.
let workTree = false;
try {
  workTree =
    execFileSync(
      "git",
      ["-C", directory, "rev-parse", "--is-inside-work-tree"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      },
    ).trim() === "true";
} catch (error) {
  // Not a work tree, which is the usual answer; but say so when git itself
  // could not run, because then this check proved nothing.
  if (error?.code === "ENOENT")
    console.warn(
      "generate-identity-key: git is not on PATH, so only this repository was checked",
    );
  workTree = false;
}
if (workTree) fail("refusing to write a private key inside a git work tree");

const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const jwk = privateKey.export({ format: "jwk" });
const entry = {
  kid,
  kty: "EC",
  crv: "P-256",
  alg: "ES256",
  use: "sig",
  x: jwk.x,
  y: jwk.y,
  d: jwk.d,
};
// `wx`: never replace a file that appeared since the check above. The mode
// keeps it to the owner where the file system has modes.
writeFileSync(destination, `${JSON.stringify(entry, null, 2)}\n`, {
  flag: "wx",
  mode: 0o600,
});

console.log(`Private key written to ${destination}`);
console.log(`kid  ${kid}`);
console.log(`x    ${jwk.x}`);
console.log(`y    ${jwk.y}`);
console.log(`
ARCADE_ID_KEYS is a JSON array of these objects, each with "state" added,
exactly one of them "sign". Set it on every replica, never in .env.local.

  First key:   [ <the file's object> + "state": "sign" ]
  Rotation:    1. add this key with "state": "verify" and deploy;
               2. after 48 h make it "sign", the old one "verify", deploy,
                  and update the published keys in the docs;
               3. after 24 h more, drop the old key.
  Compromise:  drop the key at once, purge the JWKS URL in Cloudflare and
               email Arcade developers (docs/operations/arcade.md).

Keep the file offline once the replicas have it.`);
