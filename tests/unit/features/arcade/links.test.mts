import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import ts from "typescript";
import {
  arcadeOverrideHref,
  arcadeOverridePlayHref,
  arcadePlayHref,
  arcadePortalHref,
  arcadeQueueHref,
  arcadeReviewCloseHref,
  arcadeReviewHref,
  arcadeReviewItem,
  arcadeStoreHref,
  arcadeTestHref,
} from "@/features/arcade/arcade-links.ts";
import { PLAYER_PATH_PATTERNS } from "@/shared/security/content-security-policy.ts";

/**
 * Nothing reaches a player page by a client-side navigation.
 *
 * Each player document is built for one game's origin: the proxy writes a
 * `frame-src` naming exactly that origin into the document's own policy. A
 * soft navigation (`next/link`, a router push, the site's shallow links, a
 * redirect answered to a client navigation) keeps the policy of the document
 * it started from, so the frame would run under the wrong one or none
 * (`arcade.md` 4.1 and 4.2). The player heals itself with a reload when that
 * happens anyway; this keeps it from happening in the first place.
 *
 * Reads source with the TypeScript parser rather than a regex over the file,
 * so a `<Link>` to the store page beside an `<a>` to the player is fine, and
 * a push of anything else is fine.
 */

const ROOT = process.cwd();

/** The player paths, or the helpers that build them, in a piece of source. */
const PLAYER =
  /\barcade(?:Play|Review|Test|OverridePlay)Href\b|\/arcade\/[^"'`\s]*\/play\b|moderation\/arcade\/play|\/arcade\/test\/|\/arcade\/override\/play\b/;

/** Components that navigate without a full load. */
const SOFT_LINKS = new Set(["ShallowLink", "PaginationLink"]);
/** Calls that navigate without a full load. */
const SOFT_CALLS = new Set([
  "shallowNavigate",
  "redirect",
  "permanentRedirect",
]);
const ROUTER_METHODS = new Set(["push", "replace", "prefetch"]);

async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(full)));
    else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts"))
      found.push(full);
  }
  return found;
}

/** Every soft navigation toward a player page in one file, as `line: text`. */
function softNavigations(file: string, source: string) {
  const ast = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const links = new Set(SOFT_LINKS);
  const found: string[] = [];
  const at = (node: ts.Node) =>
    `${ast.getLineAndCharacterOfPosition(node.getStart(ast)).line + 1}: ${node
      .getText(ast)
      .replace(/\s+/g, " ")
      .slice(0, 120)}`;

  function visit(node: ts.Node) {
    // Whatever the default import of next/link is called in this file.
    if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.moduleSpecifier.text === "next/link" &&
      node.importClause?.name
    )
      links.add(node.importClause.name.text);

    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText(ast);
      if (links.has(tag)) {
        const href = node.attributes.properties.find(
          (attribute) =>
            ts.isJsxAttribute(attribute) &&
            attribute.name.getText(ast) === "href",
        );
        if (href && PLAYER.test(href.getText(ast))) found.push(at(node));
      }
    }

    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const soft =
        (ts.isIdentifier(callee) && SOFT_CALLS.has(callee.text)) ||
        (ts.isPropertyAccessExpression(callee) &&
          ROUTER_METHODS.has(callee.name.text) &&
          /router/i.test(callee.expression.getText(ast)));
      if (soft && node.arguments.some((arg) => PLAYER.test(arg.getText(ast))))
        found.push(at(node));
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  return found;
}

test("the scanner sees each way of navigating softly", () => {
  // A scanner that finds nothing anywhere would pass the real check below
  // forever, so it first has to find these.
  const sample = `
    import Go from "next/link";
    import { redirect } from "next/navigation";
    export function A({ lang, slug }) {
      const router = useRouter();
      router.push(arcadePlayHref(lang, slug));
      redirect(\`/\${lang}/arcade/\${slug}/play\`);
      return (
        <>
          <Go href={arcadeTestHref(lang, app, release)}>Testar</Go>
          <ShallowLink href={\`/\${lang}/moderation/arcade/play/\${id}\`} />
          <Go href={arcadeStoreHref(lang, slug)}>Loja</Go>
          <a href={arcadePlayHref(lang, slug)}>Jogar</a>
          <Go href={arcadeOverridePlayHref(lang, app)}>Abrir</Go>
          <Go href={arcadeOverrideHref(lang, app)}>URL</Go>
        </>
      );
    }`;
  const found = softNavigations("sample.tsx", sample);
  assert.equal(found.length, 5, found.join("\n"));
  // The store page and the development URL's portal page are not player
  // pages, and a plain anchor is a full load.
  assert.ok(found.every((line) => !line.includes("arcadeStoreHref")));
  assert.ok(found.every((line) => !line.includes("arcadeOverrideHref(")));
  assert.ok(found.every((line) => !line.startsWith("13:")));
  assert.ok(found.some((line) => line.includes("arcadeOverridePlayHref")));
});

test("no next/link, router push or redirect leads to a player page", async () => {
  const offenders: string[] = [];
  for (const file of await sources(path.join(ROOT, "src"))) {
    const source = await readFile(file, "utf8");
    if (!PLAYER.test(source)) continue;
    for (const line of softNavigations(file, source))
      offenders.push(`${path.relative(ROOT, file)}:${line}`);
  }
  assert.deepEqual(
    offenders,
    [],
    "a player page is entered by a full load: a plain <a href> from arcade-links.ts",
  );
});

test("the links point at the four player pages and their ways out", () => {
  assert.equal(
    arcadePlayHref("pt-BR", "neon-run"),
    "/pt-BR/arcade/neon-run/play",
  );
  assert.equal(arcadeStoreHref("en", "neon-run"), "/en/arcade/neon-run");
  const release = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";
  const app = "0f1e2d3c-4b5a-4968-8776-655443322110";
  assert.equal(
    arcadeReviewHref("es", release),
    `/es/moderation/arcade/play/${release}`,
  );
  assert.equal(
    arcadeTestHref("pt-BR", app, release),
    `/pt-BR/developers/applications/${app}/arcade/test/${release}`,
  );
  assert.equal(
    arcadePortalHref("pt-BR", app),
    `/pt-BR/developers/applications/${app}/arcade`,
  );
  assert.equal(arcadeQueueHref("en"), "/en/moderation?view=arcade");
  // The proxy pins a policy only on the paths it recognises: the links must
  // be exactly those, or the player would open without a frame.
  assert.match(arcadePlayHref("pt-BR", "neon-run"), PLAYER_PATH_PATTERNS.live);
  assert.match(arcadeReviewHref("en", release), PLAYER_PATH_PATTERNS.review);
  assert.match(arcadeTestHref("es", app, release), PLAYER_PATH_PATTERNS.test);
  // The development URL's player, and the portal page it closes to, which
  // is an ordinary page and no player path at all.
  assert.equal(
    arcadeOverridePlayHref("pt-BR", app),
    `/pt-BR/developers/applications/${app}/arcade/override/play`,
  );
  assert.match(
    arcadeOverridePlayHref("en", app),
    PLAYER_PATH_PATTERNS.override,
  );
  assert.equal(
    arcadeOverrideHref("es", app),
    `/es/developers/applications/${app}/arcade/override`,
  );
  for (const pattern of Object.values(PLAYER_PATH_PATTERNS))
    assert.doesNotMatch(arcadeOverrideHref("es", app), pattern);
  // A value that is not a slug cannot leave its segment.
  assert.equal(
    arcadePlayHref("pt-BR", "../../settings"),
    "/pt-BR/arcade/..%2F..%2Fsettings/play",
  );
});

test("a reviewer's Fechar returns to the review the game was played from", () => {
  const release = "6a3f2c1e-0b4d-4e7a-9c2b-1d0e5f6a7b8c";
  const app = "0f1e2d3c-4b5a-4968-8776-655443322110";
  // The console's own link carries the item, and closing opens it again.
  assert.equal(
    arcadeReviewCloseHref("pt-BR", release, `rereview:${app}`),
    `/pt-BR/moderation?view=arcade&item=rereview:${app}`,
  );
  assert.equal(
    arcadeReviewCloseHref("en", release, `release:${release}`),
    `/en/moderation?view=arcade&item=release:${release}`,
  );
  // Read as the console reads it: any case, written back in lower case.
  assert.equal(
    arcadeReviewCloseHref("es", release, `RELEASE:${release.toUpperCase()}`),
    `/es/moderation?view=arcade&item=release:${release}`,
  );
  // Without an item, or with anything the console would not open, it is the
  // release being played. A listing review has no game, so no play page.
  for (const item of [
    undefined,
    "",
    [`rereview:${app}`, `release:${release}`],
    `listing:${app}`,
    `rereview:${app}&view=audit`,
    `rereview:${app}\n`,
    `release:not-a-uuid`,
  ])
    assert.equal(
      arcadeReviewCloseHref("pt-BR", release, item),
      `/pt-BR/moderation?view=arcade&item=release:${release}`,
      JSON.stringify(item),
    );
  // The page builds its return path for the sign-in from the same reading.
  assert.equal(arcadeReviewItem(`rereview:${app}`), `rereview:${app}`);
  assert.equal(arcadeReviewItem(`listing:${app}`), null);
  // A release id that is not one cannot leave its value.
  assert.equal(
    arcadeReviewCloseHref("pt-BR", "x&view=audit", null),
    "/pt-BR/moderation?view=arcade&item=release:x%26view%3Daudit",
  );
});

test("leaving unsaved edits for a player page leaves by a full load", async () => {
  // The guard catches every same-origin link while a form is dirty and, on
  // "Sair mesmo assim", navigates itself. A router push to a player page
  // would reach it without its frame policy, so the guard must check the
  // player shape first and load the page in full.
  const source = await readFile(
    path.join(process.cwd(), "src/components/ui/unsaved-changes.tsx"),
    "utf8",
  );
  const shape = source.indexOf("PLAYER_PATH_SHAPE.test(");
  const push = source.indexOf("router.push(next)");
  assert.ok(
    shape > 0,
    "the guard never asks whether the target is a player page",
  );
  assert.ok(push > shape, "the guard pushes before asking about player pages");
  assert.match(source.slice(shape, push), /window\.location\.href = next/);
});
