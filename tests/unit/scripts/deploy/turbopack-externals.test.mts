import assert from "node:assert/strict";
import test from "node:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  check,
  hashedEntries,
  hashedSpecifiersIn,
  isHashedName,
  packageNameOf,
  renameExternals,
} from "../../../../scripts/deploy/turbopack-externals.mjs";

/**
 * Turbopack imports a server external as `pg-<hash>` and resolves that name
 * through a link in `.next/node_modules`, which the standalone output keeps as
 * a link to the builder's node_modules. A deploy that carried the name without
 * the link died on every request that opened the pool. The packager gives
 * each external its package name back and removes the link, and refuses a
 * tree that holds a link, or whose server names an external that does not
 * resolve inside it.
 */

const PG = "pg-587764f78a6c7a9c";
const S3 = "@aws-sdk/client-s3-ecbef8e33fd0b8f0";
const CHUNK = path.join(".next", "server", "chunks", "ssr", "a.js");

function write(file: string, content: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

/** A directory link that needs no privilege: a junction on Windows. */
function link(target: string, at: string) {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(
    process.platform === "win32"
      ? path.resolve(path.dirname(at), target)
      : target,
    at,
    process.platform === "win32" ? "junction" : "dir",
  );
}

function pkg(directory: string, name: string, files: string[]) {
  write(
    path.join(directory, "package.json"),
    JSON.stringify({ name, main: "index.js" }),
  );
  for (const file of files)
    write(path.join(directory, file), "module.exports = 1;\n");
}

/**
 * A build as Turbopack leaves it: the builder's node_modules, the standalone
 * tree with the traced subset of each package, and the hashed links, one
 * absolute into the builder's node_modules (what Windows writes) and one
 * relative inside the standalone tree.
 */
function build() {
  const root = mkdtempSync(path.join(tmpdir(), "uloggd-externals-"));
  const standalone = path.join(root, ".next", "standalone");
  pkg(path.join(root, "node_modules", "pg"), "pg", ["index.js", "docs.js"]);
  pkg(path.join(standalone, "node_modules", "pg"), "pg", ["index.js"]);
  pkg(
    path.join(root, "node_modules", "@aws-sdk", "client-s3"),
    "@aws-sdk/client-s3",
    ["index.js"],
  );
  pkg(
    path.join(standalone, "node_modules", "@aws-sdk", "client-s3"),
    "@aws-sdk/client-s3",
    ["index.js"],
  );
  link(
    path.join(root, "node_modules", "pg"),
    path.join(standalone, ".next", "node_modules", PG),
  );
  link(
    "../../../node_modules/@aws-sdk/client-s3",
    path.join(standalone, ".next", "node_modules", S3),
  );
  write(
    path.join(standalone, CHUNK),
    `e=>{var d=await e.y("${PG}")},t=>t.x("${S3}",()=>require("${S3}"))`,
  );
  write(
    path.join(standalone, ".next", "required-server-files.json"),
    JSON.stringify({
      config: {
        outputFileTracingRoot: root,
        serverExternalPackages: ["pg", "@aws-sdk/client-s3", "redis"],
      },
    }),
  );
  return { root, standalone };
}

test("a hashed name is a package name and Turbopack's 16 hex digits", () => {
  assert.ok(isHashedName(PG));
  assert.ok(isHashedName(S3));
  assert.ok(!isHashedName("pg"));
  assert.ok(!isHashedName("pg-587764f78a6c7a9")); // fifteen
  assert.ok(!isHashedName("pg-587764F78A6C7A9C"));
  assert.equal(packageNameOf(PG), "pg");
  assert.equal(packageNameOf(S3), "@aws-sdk/client-s3");
  assert.deepEqual(
    hashedSpecifiersIn(
      `a.y("${PG}");a.x('${S3}',()=>require('${S3}'));require("pg");` +
        `"../../node_modules/${PG}"`,
    ),
    [PG, S3],
  );
});

test("rename puts each package's name back and removes the links, not what they point at", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.deepEqual(hashedEntries(standalone), [S3, PG]);

  assert.deepEqual(renameExternals(standalone, root), [
    `${S3} -> @aws-sdk/client-s3`,
    `${PG} -> pg`,
  ]);
  assert.equal(
    readFileSync(path.join(standalone, CHUNK), "utf8"),
    'e=>{var d=await e.y("pg")},t=>t.x("@aws-sdk/client-s3",()=>require("@aws-sdk/client-s3"))',
  );
  assert.ok(!existsSync(path.join(standalone, ".next", "node_modules")));
  // The builder's own packages are untouched.
  assert.ok(existsSync(path.join(root, "node_modules", "pg", "docs.js")));
  assert.ok(
    existsSync(path.join(root, "node_modules", "@aws-sdk", "client-s3")),
  );
  assert.deepEqual(check(standalone), {
    specifiers: [],
    externals: ["@aws-sdk/client-s3", "pg"],
    problems: [],
  });
});

test("a subpath of a hashed name is renamed with it, and one left behind is refused", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const chunk = path.join(standalone, CHUNK);
  write(
    path.join(standalone, "node_modules", "pg", "lib", "x.js"),
    "module.exports = 1;\n",
  );
  writeFileSync(chunk, `require("${PG}/lib/x");require('${S3}')`);
  assert.deepEqual(hashedSpecifiersIn(readFileSync(chunk, "utf8")), [PG, S3]);
  renameExternals(standalone, root);
  assert.equal(
    readFileSync(chunk, "utf8"),
    `require("pg/lib/x");require('@aws-sdk/client-s3')`,
  );
  // A hashed subpath the rename never saw (its link was missing) still fails
  // the packaging, as the bare name does.
  writeFileSync(chunk, `require("${PG}/lib/x")`);
  assert.match(check(standalone).problems.join("\n"), new RegExp(PG));
});

test("rename refuses a link to anything but the top-level package of its name", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const alias = path.join(standalone, ".next", "node_modules", PG);
  unlinkSync(alias);
  pkg(path.join(root, "node_modules", "orm", "node_modules", "pg"), "pg", [
    "index.js",
  ]);
  link(path.join(root, "node_modules", "orm", "node_modules", "pg"), alias);
  assert.throws(
    () => renameExternals(standalone, root),
    new RegExp(`${PG} points at .*, not at the pg its name would find`),
  );
  // Nothing was rewritten before the refusal.
  assert.match(readFileSync(path.join(standalone, CHUNK), "utf8"), /pg-587764/);
});

test("rename refuses a package the standalone tree does not carry", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  rmSync(path.join(standalone, "node_modules", "pg"), { recursive: true });
  assert.throws(
    () => renameExternals(standalone, root),
    new RegExp(`${PG} stands for pg, which the standalone tree does not carry`),
  );
});

test("check refuses hashed names whose links did not travel", (t) => {
  // The 2026-09 outage: the archive carried the names and not the links.
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const name of [PG, S3])
    unlinkSync(path.join(standalone, ".next", "node_modules", name));
  const { problems } = check(standalone);
  assert.ok(problems.includes(`${PG} does not resolve inside the deploy tree`));
  assert.ok(problems.includes(`${S3} does not resolve inside the deploy tree`));
});

test("check refuses any link left in the tree, even one that resolves here", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { problems } = check(standalone);
  assert.equal(problems.filter((p) => / is a link; /.test(p)).length, 2);
});

test("check refuses an external the tree does not carry, or carries without its entry", (t) => {
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  renameExternals(standalone, root);
  rmSync(path.join(standalone, "node_modules", "pg", "index.js"));
  assert.match(check(standalone).problems.join("\n"), /^pg has no entry point/);
  rmSync(path.join(standalone, "node_modules", "pg"), { recursive: true });
  assert.deepEqual(check(standalone).problems, [
    "pg does not resolve inside the deploy tree",
  ]);
});

test("a package traced for import() alone still has its entry", (t) => {
  // nsfwjs: its exports name an ESM and a CommonJS build, and the server
  // imports it, so only the ESM one is traced.
  const { root, standalone } = build();
  t.after(() => rmSync(root, { recursive: true, force: true }));
  renameExternals(standalone, root);
  const traced = path.join(standalone, "node_modules", "pg");
  rmSync(path.join(traced, "index.js"));
  write(
    path.join(traced, "package.json"),
    JSON.stringify({
      name: "pg",
      type: "module",
      exports: {
        ".": { import: "./esm/index.js", require: "./cjs/index.js" },
      },
    }),
  );
  write(path.join(traced, "esm", "index.js"), "export default 1;\n");
  assert.deepEqual(check(standalone).problems, []);
  rmSync(path.join(traced, "esm"), { recursive: true });
  assert.match(check(standalone).problems.join("\n"), /^pg has no entry point/);
});

test("a Webpack tree, with real package names, is left as it is and held to the same rules", (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "uloggd-externals-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const standalone = path.join(root, ".next", "standalone");
  pkg(path.join(standalone, "node_modules", "pg"), "pg", ["index.js"]);
  write(
    path.join(standalone, ".next", "server", "chunks", "1.js"),
    'a.exports=import("pg")',
  );
  write(
    path.join(standalone, ".next", "required-server-files.json"),
    JSON.stringify({ config: { serverExternalPackages: ["pg"] } }),
  );
  assert.deepEqual(renameExternals(standalone, root), []);
  assert.deepEqual(check(standalone), {
    specifiers: [],
    externals: ["pg"],
    problems: [],
  });
});

const ROOT = process.cwd();
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

test("the packager renames before copying and checks the finished tree", () => {
  const script = read("scripts/deploy/package-square.sh");
  const renameAt = script.indexOf(
    'turbopack-externals.mjs rename "${root}/.next/standalone"',
  );
  const copyAt = script.indexOf(
    'cp -R "${root}/.next/standalone" "${out}/.next/standalone"',
  );
  const mapsAt = script.indexOf("-name '*.map' -delete");
  const checkAt = script.indexOf(
    'turbopack-externals.mjs check "${out}/.next/standalone"',
  );
  assert.ok(renameAt > 0 && copyAt > renameAt);
  assert.ok(checkAt > mapsAt && mapsAt > copyAt);
  // The workflow's verify step and its local copy run the same check.
  for (const file of [
    "scripts/deploy/verify-deploy-tree.sh",
    ".github/workflows/deploy.yml",
  ])
    assert.match(
      read(file),
      /node scripts\/deploy\/turbopack-externals\.mjs check square-deploy\/\.next\/standalone/,
      file,
    );
});

test("the deploy and the browser tests build with the same bundler", () => {
  const packaging = /npm run build(?: -- --webpack)?\n/.exec(
    read("scripts/deploy/package-square.sh"),
  )?.[0];
  assert.ok(packaging, "package-square.sh builds with npm run build");
  const webpack = packaging.includes("--webpack");
  const playwright = read("playwright.config.ts");
  assert.equal(
    /npm run build -- --webpack/.test(playwright),
    webpack,
    "playwright.config.ts builds with another bundler than the deploy",
  );
});
