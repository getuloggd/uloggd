import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

/**
 * The classes the end-to-end specs look for still exist.
 *
 * A spec that finds an element by a class keeps compiling when the markup
 * drops that class, and only fails once the browser run reaches it. When the
 * Drafts empty state became the shared EmptyState its `drafts-empty` hook
 * went with the old element, while drafts.spec.ts still waited for it twice.
 * This reads every selector a spec hands to Playwright or the DOM and asks
 * that each class in it is still written somewhere under `src` (a component,
 * a class helper or a stylesheet). A spec that only checks a class is gone,
 * `toHaveCount(0)`, is left alone: the class is meant not to exist.
 */
async function files(directory: string, ends: string[]): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map(async (entry) => {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) return files(file, ends);
      return ends.some((end) => entry.name.endsWith(end)) ? [file] : [];
    }),
  );
  return nested.flat();
}

// Classes a dependency draws, checked against that package instead of `src`.
const LIBRARY_CLASSES = new Map([
  ["ReactCrop__crop-selection", "react-image-crop"],
]);

const SELECTOR_CALL =
  /(?<![\w$])(?:locator|waitForSelector|querySelector(?:All)?|closest|\$\$?(?:eval)?)\(\s*(["'`])((?:(?!\1)[^\\]|\\.)*)\1/g;
const ABSENCE =
  /\.(?:toHaveCount\(\s*0\s*[,)]|toBeHidden\(|not\.toBeVisible\()/;

function written(corpus: string, name: string) {
  return new RegExp(`(?<![\\w-])${name.replace(/-/g, "\\-")}(?![\\w-])`).test(
    corpus,
  );
}

test("every class an end-to-end spec looks for is still in the source", async () => {
  const root = process.cwd();
  const wanted = new Map<string, string[]>();
  for (const file of await files(path.join(root, "tests/e2e"), [".ts"])) {
    const source = await readFile(file, "utf8");
    for (const call of source.matchAll(SELECTOR_CALL)) {
      const statement = source.slice(
        call.index,
        source.indexOf(";", call.index),
      );
      if (ABSENCE.test(statement)) continue;
      // Quoted text (`[aria-label="a.b"]`, `:has-text("...")`) and template
      // holes are not classes.
      const selector = call[2]
        .replace(/"[^"]*"|'[^']*'/g, "")
        .replace(/\$\{[^}]*\}/g, " ");
      for (const found of selector.matchAll(
        /(?<![\w-])\.(-?[A-Za-z_][\w-]*)/g,
      )) {
        const where = `${path.relative(root, file).split(path.sep).join("/")}:${source.slice(0, call.index).split("\n").length}`;
        wanted.set(found[1], [...(wanted.get(found[1]) ?? []), where]);
      }
    }
  }
  assert.ok(wanted.size > 100, "the scan found the specs' class selectors");

  const sources = await files(path.join(root, "src"), [
    ".ts",
    ".tsx",
    ".mts",
    ".css",
  ]);
  const corpus = (
    await Promise.all(sources.map((file) => readFile(file, "utf8")))
  ).join("\n");

  const missing: string[] = [];
  for (const [name, where] of wanted) {
    const library = LIBRARY_CLASSES.get(name);
    if (library) {
      const dist = await files(
        path.join(root, "node_modules", library, "dist"),
        [".js", ".css"],
      );
      const drawn = (
        await Promise.all(dist.map((file) => readFile(file, "utf8")))
      ).join("\n");
      if (!written(drawn, name))
        missing.push(`.${name} (${library}): ${where.join(", ")}`);
      continue;
    }
    if (!written(corpus, name)) missing.push(`.${name}: ${where.join(", ")}`);
  }
  assert.deepEqual(
    missing,
    [],
    "a spec looks for a class nothing draws any more: keep it on the element as a hook, or find the element by its role and name",
  );
});

test("the scan sees a class that went missing", () => {
  const spec = `await expect(page.locator(".drafts-empty")).toBeVisible();`;
  const [call] = [...spec.matchAll(SELECTOR_CALL)];
  assert.equal(call?.[2], ".drafts-empty");
  assert.equal(
    written(`<EmptyState icon={FilePen} role="status" />`, "drafts-empty"),
    false,
  );
  assert.equal(
    written(`className="social-empty drafts-empty"`, "drafts-empty"),
    true,
  );
  // Part of a longer class is not the class.
  assert.equal(
    written(`className="drafts-empty-state"`, "drafts-empty"),
    false,
  );
  assert.equal(
    ABSENCE.test(`locator(".page-back-link")).toHaveCount(0)`),
    true,
  );
});
