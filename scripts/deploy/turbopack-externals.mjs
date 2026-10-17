/**
 * Turbopack's server externals, made part of the deploy tree.
 *
 * Turbopack does not import a package it keeps external (serverExternalPackages,
 * and sharp, which Next always keeps external) by its name. It imports
 * `pg-587764f78a6c7a9c`, the name and a hash, and makes that name resolvable
 * by writing `.next/node_modules/pg-587764f78a6c7a9c` as a link to the package
 * it resolved at build time. Its runtime then does a plain `import()` or
 * `require()` of that name, and Node walks up from the chunk to
 * `.next/node_modules` and follows the link: there is no hook. `next build`
 * copies the link into `.next/standalone` as a link with the same target,
 * which on Windows is an absolute path into the builder's own node_modules.
 * Copied, zipped or uploaded without links, or unpacked where that path does
 * not exist, the tree is left with a name nothing resolves, and every request
 * that needs the package fails with "Cannot find module" (ERR_MODULE_NOT_FOUND
 * for an import). That is how the first Turbopack deploy went down in
 * 2026-09, on `pg-587764f78a6c7a9c`.
 *
 *   node scripts/deploy/turbopack-externals.mjs rename .next/standalone
 *   node scripts/deploy/turbopack-externals.mjs check square-deploy/.next/standalone
 *
 * `rename` puts the package's own name back in the compiled server, which is
 * what Webpack emits, and removes the link. Only where the link points at the
 * top-level package of that name, which the standalone tree already carries
 * at node_modules/<name>: the bare name then reaches the same package the
 * link did, through the same `exports`, as the same module. A copy of the
 * package at the hashed path would work too, but it would ship every external
 * twice, and the nsfwjs model alone is 23 MiB of a 100 MiB upload.
 *
 * `check` refuses a tree that holds any link, a hashed name the server
 * imports that does not resolve inside the tree to a package directory, or a
 * package of serverExternalPackages the server names that does not resolve
 * inside it. A Webpack build has no hashed names: `rename` leaves it as it is,
 * and `check` holds it to the same rules.
 */
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmdirSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** A package name with Turbopack's 16-hex-digit suffix, scoped or not. */
const HASHED_NAME = /^(?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*-[0-9a-f]{16}$/;
/**
 * The same, as a quoted string anywhere in a compiled server file, alone or
 * with a subpath ("pg-<hash>/lib/x"), which would fail the same way.
 */
const HASHED_SPECIFIER =
  /["'`]((?:@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*-[0-9a-f]{16})(?:\/[^"'`]*)?["'`]/g;
const SCRIPT = /\.(?:c|m)?js$/;

export function isHashedName(name) {
  return HASHED_NAME.test(name);
}

/** The package a hashed name stands for: `pg-587764f78a6c7a9c` is `pg`. */
export function packageNameOf(hashed) {
  return hashed.replace(/-[0-9a-f]{16}$/, "");
}

/** Every hashed name quoted in `source`. */
export function hashedSpecifiersIn(source) {
  return [...new Set([...source.matchAll(HASHED_SPECIFIER)].map((m) => m[1]))];
}

function* serverScripts(standalone) {
  const server = path.join(standalone, ".next", "server");
  if (!existsSync(server)) return;
  const walk = function* (directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) yield* walk(file);
      else if (SCRIPT.test(entry.name)) yield file;
    }
  };
  yield* walk(server);
}

/** Hashed names the compiled server imports, each with one file importing it. */
export function serverImports(standalone) {
  const found = new Map();
  for (const file of serverScripts(standalone))
    for (const specifier of hashedSpecifiersIn(readFileSync(file, "utf8")))
      if (!found.has(specifier)) found.set(specifier, file);
  return found;
}

/** The hashed entries of `.next/node_modules`, scoped ones as `@scope/name`. */
export function hashedEntries(standalone) {
  const modules = path.join(standalone, ".next", "node_modules");
  if (!existsSync(modules)) return [];
  const names = [];
  for (const entry of readdirSync(modules)) {
    if (entry.startsWith("@")) {
      for (const scoped of readdirSync(path.join(modules, entry)))
        if (isHashedName(`${entry}/${scoped}`))
          names.push(`${entry}/${scoped}`);
    } else if (isHashedName(entry)) names.push(entry);
  }
  return names.sort();
}

function inside(base, file) {
  const relative = path.relative(base, file);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative)
    ? relative
    : null;
}

function escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
}

/**
 * Gives each hashed external its package name back in `standalone`'s
 * compiled server, and removes its link from `.next/node_modules`.
 *
 * The link's target is a package directory either inside the standalone tree
 * (a relative link) or inside the tracing root, Next's `outputFileTracingRoot`
 * (an absolute one, which is what Windows writes); `standalone` mirrors the
 * tracing root, so the same relative path names the traced copy. It must be
 * node_modules/<name> exactly: a link to anything else (a nested copy, another
 * version) is refused, since the bare name would not reach it.
 */
export function renameExternals(standalone, tracingRoot) {
  const base = realpathSync(standalone);
  const traceBase =
    tracingRoot && existsSync(tracingRoot) ? realpathSync(tracingRoot) : null;
  const modules = path.join(standalone, ".next", "node_modules");
  const renames = new Map();
  for (const hashed of hashedEntries(standalone)) {
    const link = path.join(modules, hashed);
    const name = packageNameOf(hashed);
    if (!lstatSync(link).isSymbolicLink())
      throw new Error(
        `${hashed} is a directory, not the link Turbopack writes`,
      );
    let target;
    try {
      target = realpathSync(link);
    } catch {
      throw new Error(`${hashed} is a link to nothing`);
    }
    const relative =
      inside(base, target) ?? (traceBase ? inside(traceBase, target) : null);
    const expected = path.join("node_modules", ...name.split("/"));
    if (relative !== expected)
      throw new Error(
        `${hashed} points at ${target}, not at the ${name} its name would find`,
      );
    if (!existsSync(path.join(standalone, expected, "package.json")))
      throw new Error(
        `${hashed} stands for ${name}, which the standalone tree does not carry`,
      );
    renames.set(hashed, name);
  }
  if (!renames.size) return [];

  const pattern = new RegExp(
    `(["'\`])(${[...renames.keys()].map(escape).join("|")})(\\/[^"'\`]*)?\\1`,
    "g",
  );
  for (const file of serverScripts(standalone)) {
    const source = readFileSync(file, "utf8");
    const renamed = source.replace(
      pattern,
      (_, quote, hashed, subpath) =>
        `${quote}${renames.get(hashed)}${subpath ?? ""}${quote}`,
    );
    if (renamed !== source) writeFileSync(file, renamed);
  }
  // The links themselves, never what they point at: on the builder that is
  // the checkout's own node_modules. unlink removes a junction or a directory
  // link on Windows as on Linux without following it.
  for (const hashed of renames.keys()) unlinkSync(path.join(modules, hashed));
  for (const entry of readdirSync(modules))
    if (entry.startsWith("@") && !readdirSync(path.join(modules, entry)).length)
      rmdirSync(path.join(modules, entry));
  if (!readdirSync(modules).length) rmdirSync(modules);

  // From where the server imports them, inside the tree, as `check` asks of
  // the finished deploy.
  const problems = resolveInside(standalone, [
    ...scriptsNaming(standalone, [...renames.values()]),
  ]);
  if (problems.length) throw new Error(problems.join("; "));
  return [...renames].map(([hashed, name]) => `${hashed} -> ${name}`);
}

/**
 * For each name, one compiled server file that quotes it (alone or with a
 * subpath), or null.
 */
function scriptsNaming(standalone, names) {
  const found = new Map();
  const quoted = names.map((name) => [
    name,
    new RegExp(`["'\`]${escape(name)}(?:/[^"'\`]*)?["'\`]`),
  ]);
  for (const file of serverScripts(standalone)) {
    if (found.size === names.length) break;
    const source = readFileSync(file, "utf8");
    for (const [name, pattern] of quoted)
      if (!found.has(name) && pattern.test(source)) found.set(name, file);
  }
  for (const name of names) if (!found.has(name)) found.set(name, null);
  return found;
}

/** Links anywhere under `directory`, which an upload drops or cannot follow. */
export function linksUnder(directory) {
  const links = [];
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) links.push(file);
      else if (entry.isDirectory()) walk(file);
    }
  };
  walk(directory);
  return links;
}

/**
 * Where Node finds `specifier` imported from `file`: the first
 * `node_modules/<specifier>` in the file's directory or one above it, up to
 * `standalone`. Anything above the tree is not part of the deploy.
 */
export function packageFor(standalone, file, specifier) {
  const root = path.resolve(standalone);
  let directory = path.dirname(path.resolve(file));
  for (;;) {
    const candidate = path.join(directory, "node_modules", specifier);
    if (existsSync(candidate) || isLink(candidate)) return candidate;
    if (directory === root || !inside(root, directory)) return null;
    directory = path.dirname(directory);
  }
}

function isLink(file) {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Each [specifier, importing file] must reach a real package directory inside
 * the tree, and Node must find its entry point there: a directory whose
 * package names a file the trace left out fails the same way, on the first
 * request that needs it. The server loads an external with import() or with
 * require(), and the trace follows that one (nsfwjs is traced as ESM only),
 * so one of the two resolvers must find the entry.
 */
function resolveInside(standalone, imports) {
  const root = path.resolve(standalone);
  const real = realpathSync(root);
  const problems = [];
  const byDirectory = new Map();
  for (const [specifier, file] of imports) {
    const found = file && packageFor(root, file, specifier);
    if (!found) {
      problems.push(`${specifier} does not resolve inside the deploy tree`);
      continue;
    }
    const stat = lstatSync(found);
    if (stat.isSymbolicLink()) {
      problems.push(`${specifier} resolves to a link`);
      continue;
    }
    if (!stat.isDirectory() || !existsSync(path.join(found, "package.json"))) {
      problems.push(
        `${specifier} resolves to ${path.relative(root, found)}, which is not a package directory`,
      );
      continue;
    }
    const directory = path.dirname(file);
    byDirectory.set(directory, [
      ...(byDirectory.get(directory) ?? []),
      specifier,
    ]);
  }
  for (const [directory, specifiers] of byDirectory) {
    const entries = entriesFrom(directory, specifiers);
    for (const specifier of specifiers) {
      const entry = entries[specifier] ?? {};
      const resolved = [entry.import, entry.require].filter(Boolean);
      if (!resolved.length)
        problems.push(
          `${specifier} has no entry point in the deploy tree (${entry.importError}, ${entry.requireError})`,
        );
      else if (!resolved.some((file) => inside(real, file)))
        problems.push(`${specifier} resolves outside the deploy tree`);
    }
  }
  return problems;
}

/**
 * The file each specifier resolves to from `directory`, through Node's own
 * resolvers: the ESM one (what import() uses) and the CommonJS one. In a
 * child whose working directory is `directory`, because an evaluated module
 * resolves from there, and the ESM resolver takes no parent otherwise
 * without an experimental flag.
 */
export function entriesFrom(directory, specifiers) {
  const script = [
    'import { existsSync } from "node:fs";',
    'import { createRequire } from "node:module";',
    'import { fileURLToPath } from "node:url";',
    "const require = createRequire(import.meta.url);",
    "const found = {};",
    "for (const specifier of process.argv.slice(1)) {",
    "  const entry = (found[specifier] = {});",
    // import.meta.resolve answers an `exports` target without looking for
    // the file; import() would not find it.
    "  try {",
    "    const file = fileURLToPath(import.meta.resolve(specifier));",
    "    if (existsSync(file)) entry.import = file;",
    '    else entry.importError = "ERR_MODULE_NOT_FOUND";',
    "  } catch (error) { entry.importError = error.code ?? String(error); }",
    "  try { entry.require = require.resolve(specifier); }",
    "  catch (error) { entry.requireError = error.code ?? String(error); }",
    "}",
    "process.stdout.write(JSON.stringify(found));",
  ].join("\n");
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", script, ...specifiers],
    {
      cwd: directory,
      encoding: "utf8",
      env: { ...process.env, NODE_OPTIONS: "" },
      windowsHide: true,
    },
  );
  if (result.status !== 0)
    throw new Error(`could not resolve from ${directory}: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

function nextConfigOf(standalone) {
  try {
    return (
      JSON.parse(
        readFileSync(
          path.join(standalone, ".next", "required-server-files.json"),
          "utf8",
        ),
      ).config ?? {}
    );
  } catch {
    return {};
  }
}

/** What would keep the server from loading its externals once deployed. */
export function check(standalone) {
  const root = path.resolve(standalone);
  const problems = linksUnder(root).map(
    (link) =>
      `${path.relative(root, link)} is a link; a deploy archive drops it or keeps a path that exists only here`,
  );
  const hashed = serverImports(root);
  // The packages next.config.ts keeps external, wherever the server names
  // them: renamed from a hash, or as Webpack emits them.
  const named = new Map(
    [
      // sharp too: Next keeps it external whatever the config says.
      ...scriptsNaming(root, [
        ...new Set([
          ...(nextConfigOf(root).serverExternalPackages ?? []),
          "sharp",
        ]),
      ]),
    ].filter(([, file]) => file),
  );
  problems.push(...resolveInside(root, [...hashed, ...named]));
  return {
    specifiers: [...hashed.keys()].sort(),
    externals: [...named.keys()].sort(),
    problems,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, directory] = process.argv.slice(2);
  if (!["rename", "check"].includes(command) || !directory) {
    console.error(
      "usage: node scripts/deploy/turbopack-externals.mjs rename|check <standalone directory>",
    );
    process.exit(2);
  }
  const standalone = path.resolve(directory);
  try {
    if (command === "rename") {
      const done = renameExternals(
        standalone,
        nextConfigOf(standalone).outputFileTracingRoot,
      );
      console.log(
        `turbopack-externals: ${done.length} hashed external(s) renamed to their packages${done.length ? `\n  ${done.join("\n  ")}` : ""}`,
      );
    } else {
      const { specifiers, externals, problems } = check(standalone);
      if (problems.length) {
        console.error(
          `turbopack-externals: the deploy tree cannot load what the server imports:\n  ${problems.join("\n  ")}`,
        );
        process.exit(1);
      }
      console.log(
        `turbopack-externals: no links, ${specifiers.length} hashed name(s) left, and the ${externals.length} external package(s) the server names resolve inside the tree`,
      );
    }
  } catch (error) {
    console.error(`turbopack-externals: ${error.message}`);
    process.exit(1);
  }
}
