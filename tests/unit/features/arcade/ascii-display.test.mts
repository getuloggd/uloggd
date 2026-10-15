import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import ts from "typescript";

/**
 * Arcade shows every host in ASCII (docs/architecture/arcade.md 3.1): the
 * WHATWG parser writes an international name as its `xn--` form, so a
 * Cyrillic look-alike of `apple.com` reads as `xn--80ak6aa92e.com` and never
 * as the name it imitates. The one place a decoded name may appear is the staff
 * review, beside the ASCII form, for the moderator deciding on it.
 *
 * So no Arcade component decodes a host: no `domainToUnicode` or
 * `toUnicode`, no `punycode` module or `decodePunycode`, no import of the
 * IDN rules (whose verdict carries the decoded label). Only code counts:
 * comments and the words on screen may name Punycode freely.
 */
const ROOT = "src/features/arcade/components";

/**
 * The staff review's network card, which sets the decoded form beside the
 * ASCII one. 2b-I2 writes it after this test lands, so its absence is not a
 * failure: an allowance for a file that is not there exempts nothing.
 */
const ALLOWED = ["src/features/arcade/components/moderation/release-facts.tsx"];

const DECODING_NAME = /punycode|tounicode/i;
const DECODING_MODULE =
  /(?:^|[/:])punycode(?:\/|$)|(?:^|\/)security\/idn(?:\.ts)?$/;

async function sourceFiles(directory: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) found.push(...(await sourceFiles(full)));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
}

/** Each place the source decodes a host, as `line: text`. */
function decodings(source: string, fileName = "source.tsx") {
  const parsed = ts.createSourceFile(
    fileName,
    source,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: string[] = [];
  const note = (node: ts.Node) =>
    found.push(
      `${parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1}: ${node.getText(parsed)}`,
    );
  const moduleName = (node: ts.Node | undefined) => {
    if (node && ts.isStringLiteralLike(node) && DECODING_MODULE.test(node.text))
      note(node);
  };
  function visit(node: ts.Node) {
    if (
      (ts.isIdentifier(node) || ts.isPrivateIdentifier(node)) &&
      DECODING_NAME.test(node.text)
    )
      note(node);
    else if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      moduleName(node.moduleSpecifier);
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      moduleName(node.argument.literal);
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require"))
    )
      moduleName(node.arguments[0]);
    else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteralLike(node.argumentExpression) &&
      DECODING_NAME.test(node.argumentExpression.text)
    )
      note(node.argumentExpression);
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  return found;
}

test("the scan finds decoding in code and ignores comments and words on screen", () => {
  assert.deepEqual(
    decodings(`// The host stays ASCII (punycode for any IDN).
/* domainToUnicode is never called here. */
const help = "Punycode: the xn-- form of an international name";
export const Note = () => <p>Punycode and toUnicode, as words</p>;`),
    [],
  );
  for (const source of [
    'import { domainToUnicode } from "node:url";',
    'import * as url from "node:url"; url.domainToUnicode(host);',
    'import punycode from "punycode/";',
    'const punycode = require("node:punycode");',
    'const decode = (await import("punycode")).toUnicode;',
    'const read = url["domainToUnicode"];',
    'import { decodePunycode } from "@/shared/security/idn";',
    'import { idnLabelVerdict } from "@/shared/security/idn";',
    'export { foldConfusables } from "../../../../shared/security/idn.ts";',
    'type Verdict = import("@/shared/security/idn").IdnVerdict;',
  ])
    assert.notDeepEqual(decodings(source), [], source);
});

test("no Arcade component decodes a host, except the staff review's", async () => {
  // The exemption stays one file in the staff review, never a directory.
  for (const allowed of ALLOWED)
    assert.match(
      allowed,
      /^src\/features\/arcade\/components\/moderation\/[^/]+\.tsx$/,
    );
  const offenders: string[] = [];
  let scanned = 0;
  for (const file of await sourceFiles(path.join(process.cwd(), ROOT))) {
    const relative = path
      .relative(process.cwd(), file)
      .split(path.sep)
      .join("/");
    scanned++;
    if (ALLOWED.includes(relative)) continue;
    for (const place of decodings(await readFile(file, "utf8"), file))
      offenders.push(`${relative}:${place}`);
  }
  // A walk that matched nothing would pass on an empty scan.
  assert.ok(scanned > 20, `only ${scanned} component files scanned`);
  assert.deepEqual(
    offenders,
    [],
    `these decode a host, which only the staff review may show:\n${offenders.join("\n")}`,
  );
});
