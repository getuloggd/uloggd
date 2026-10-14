import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";

async function discover(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map(async (entry) => {
        const file = path.posix.join(dir, entry.name);
        return entry.isDirectory()
          ? discover(file)
          : /\.(tsx?|[cm]?js)$/.test(file)
            ? [file]
            : [];
      }),
    )
  )
    .flat()
    .sort();
}

const files = await discover("src");
const known = new Set(files);
const extensions = [
  "",
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".d.ts",
  "/index.ts",
  "/index.tsx",
];
const edges = new Map(files.map((file) => [file, new Set()]));
const violations = [];

// uloggd runs as N identical replicas (docs/operations/horizontal-scaling.md).
// Which replica a process is may be logged, shown and reported, never
// decided on: so the instance metadata is read in one module, that module is
// imported only by the places that report it, and no source names a replica.
const INSTANCE_MODULE = "src/server/runtime/instance.ts";
const INSTANCE_READERS = new Set([
  "src/app/api/health/replica/route.ts",
  "src/components/layout/platform-footer.tsx",
  "src/features/catalog/server/persistent-catalog.ts",
]);
const INSTANCE_VARIABLE =
  /\b(ULOGGD_INSTANCE_ID|ULOGGD_SQUARE_CLUSTER|SQUARE_CLUSTER)\b/;
const REPLICA_NAME = /["'`](uloggd-)?(atlas|orbit)["'`]/i;

// The Arcade SDK ships to games under MIT from packages/arcade-sdk, and
// uloggd's player imports its protocol and host from source (`@arcade-sdk/*`)
// so the two cannot drift. Only the Arcade feature and the E2E fixture
// server may reach into it (tests too, which this script does not scan; src,
// scripts and the root's own modules are), and the package itself imports
// nothing but its own files: no dependencies, and nothing of uloggd's.
const ARCADE_SDK = "packages/arcade-sdk/";
const ARCADE_SDK_SOURCE = "packages/arcade-sdk/src/";
const ARCADE_SDK_IMPORTERS =
  /^(src\/features\/arcade\/|scripts\/testing\/arcade-fixture-server\.ts$)/;

function reachesArcadeSdk(file, spec) {
  if (spec.startsWith("@arcade-sdk/")) return true;
  if (!spec.startsWith(".")) return false;
  return path.posix
    .normalize(path.posix.join(path.posix.dirname(file), spec))
    .startsWith(ARCADE_SDK);
}

/** Every module a file names: imports, re-exports, require(), import() and import types. */
function specifiersOf(file, source) {
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const found = [];
  (function visit(node) {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      found.push(node.moduleSpecifier.text);
    else if (
      ts.isCallExpression(node) &&
      ["require", "import"].includes(node.expression.getText(ast)) &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    )
      found.push(node.arguments[0].text);
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      found.push(node.argument.literal.text);
    ts.forEachChild(node, visit);
  })(ast);
  return found;
}

for (const file of files) {
  const source = await readFile(file, "utf8");
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  if (file !== INSTANCE_MODULE && INSTANCE_VARIABLE.test(source))
    violations.push(
      `${file}: reads instance metadata directly; use ${INSTANCE_MODULE}`,
    );
  if (REPLICA_NAME.test(source))
    violations.push(
      `${file}: names a replica; behaviour must not depend on which one runs`,
    );
  function dependency(spec, runtime) {
    if (reachesArcadeSdk(file, spec) && !ARCADE_SDK_IMPORTERS.test(file))
      violations.push(
        `${file} -> ${spec}: the Arcade SDK's source is for src/features/arcade only`,
      );
    if (spec.startsWith("@/.source/")) return;
    const base = spec.startsWith("@/")
      ? "src/" + spec.slice(2)
      : spec.startsWith(".")
        ? path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
        : null;
    if (!base) return;
    const target = extensions
      .map((extension) => base + extension)
      .find((candidate) => known.has(candidate));
    if (!target) return; // CSS, JSON and external assets are not module graph edges.
    if (runtime) edges.get(file).add(target);
    if (target === INSTANCE_MODULE && !INSTANCE_READERS.has(file))
      violations.push(
        `${file} -> ${target}: instance metadata is for logs, health and the footer only`,
      );
    if (
      /^src\/(shared\/|components\/ui\/)/.test(file) &&
      /^src\/(features|server|integrations|app)\//.test(target)
    )
      violations.push(
        `${file} -> ${target}: generic code depends on a domain/provider`,
      );
    if (
      /^src\/(server|integrations)\//.test(file) &&
      (/^src\/(app|components)\//.test(target) ||
        /^src\/features\/[^/]+\/components\//.test(target))
    )
      violations.push(`${file} -> ${target}: infrastructure depends on UI`);
  }
  function visit(node) {
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      const clause = node.importClause;
      const onlyTypes =
        clause?.isTypeOnly ||
        (!clause?.name &&
          clause?.namedBindings &&
          ts.isNamedImports(clause.namedBindings) &&
          clause.namedBindings.elements.every((entry) => entry.isTypeOnly));
      dependency(node.moduleSpecifier.text, !onlyTypes);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    )
      dependency(node.moduleSpecifier.text, !node.isTypeOnly);
    else if (
      ts.isCallExpression(node) &&
      ["require", "import"].includes(node.expression.getText(ast)) &&
      node.arguments[0] &&
      ts.isStringLiteral(node.arguments[0])
    )
      dependency(node.arguments[0].text, true);
    else if (
      ts.isImportTypeNode(node) &&
      ts.isLiteralTypeNode(node.argument) &&
      ts.isStringLiteral(node.argument.literal)
    )
      dependency(node.argument.literal.text, false);
    ts.forEachChild(node, visit);
  }
  visit(ast);
}

async function discoverAll(dir) {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  const nested = await Promise.all(
    entries.map((entry) => {
      const file = path.posix.join(dir, entry.name);
      if (entry.isDirectory())
        return entry.name === "node_modules" || entry.name === "dist"
          ? []
          : discoverAll(file);
      return /\.[cm]?[jt]sx?$/.test(entry.name) ? [file] : [];
    }),
  );
  return nested.flat();
}

// The root's own modules too: server.js, next.config.ts and the other
// configs are code that ships or builds, and a relative require from the
// launcher would reach the SDK as easily as an import from src.
const rootModules = (await readdir(".", { withFileTypes: true }))
  .filter((entry) => entry.isFile() && /\.[cm]?[jt]sx?$/.test(entry.name))
  .map((entry) => entry.name);
for (const file of [...rootModules, ...(await discoverAll("scripts"))]) {
  for (const spec of specifiersOf(file, await readFile(file, "utf8")))
    if (reachesArcadeSdk(file, spec) && !ARCADE_SDK_IMPORTERS.test(file))
      violations.push(
        `${file} -> ${spec}: the Arcade SDK's source is for src/features/arcade only`,
      );
}

const arcadeSdkFiles = await discoverAll(ARCADE_SDK_SOURCE.slice(0, -1));
for (const file of arcadeSdkFiles) {
  for (const spec of specifiersOf(file, await readFile(file, "utf8"))) {
    const target = spec.startsWith(".")
      ? path.posix.normalize(path.posix.join(path.posix.dirname(file), spec))
      : null;
    if (!target?.startsWith(ARCADE_SDK_SOURCE))
      violations.push(
        `${file} -> ${spec}: the Arcade SDK imports only its own files (no dependencies, nothing of uloggd's)`,
      );
  }
}

const visiting = new Set(),
  visited = new Set(),
  stack = [];
function traverse(file) {
  if (visiting.has(file)) {
    violations.push(
      `Runtime cycle: ${[...stack.slice(stack.indexOf(file)), file].join(" -> ")}`,
    );
    return;
  }
  if (visited.has(file)) return;
  visiting.add(file);
  stack.push(file);
  for (const target of edges.get(file)) traverse(target);
  stack.pop();
  visiting.delete(file);
  visited.add(file);
}
for (const file of files) traverse(file);
console.log(
  `Architecture: ${files.length} source modules, ${[...edges.values()].reduce((sum, targets) => sum + targets.size, 0)} runtime edges, ${arcadeSdkFiles.length} Arcade SDK modules, ${violations.length} violations`,
);
for (const violation of violations) console.error(violation);
if (violations.length) process.exitCode = 1;
