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
  `Architecture: ${files.length} source modules, ${[...edges.values()].reduce((sum, targets) => sum + targets.size, 0)} runtime edges, ${violations.length} violations`,
);
for (const violation of violations) console.error(violation);
if (violations.length) process.exitCode = 1;
