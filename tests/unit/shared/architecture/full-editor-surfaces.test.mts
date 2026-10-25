import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { openingTags, squash } from "../../../helpers/jsx-source";

/**
 * The three surfaces that write a long text: the review, the settings
 * Vitrine and the Studio's text block. Since the owner's decision of
 * 2026-10-24 each is the long source editor (`FullEditor`,
 * docs/architecture/rich-text.md), which replaced CodeMirror's Markdown
 * editor on all three.
 *
 * Each loads it through `lazy-full-editor`, its `next/dynamic` boundary, so
 * TipTap, the reading and the preview's renderer stay out of the route's
 * first load (`rich-text-editor-loading.test.mts` holds the boundary
 * itself); an import of `rich-text/full-editor` would put them back. None
 * imports the Markdown editor any more. Each passes the dialect its page
 * draws with, the limit its route refuses past (held to the routes by
 * `dialects.test.mts`), and a visible label's id for the text's name.
 */

const ROOT = process.cwd();

const SURFACES = [
  {
    file: "src/features/reviews/components/review-studio-form.tsx",
    dialect: "review",
    // The dialect's own limit, 5000, as both review routes refuse.
    limit: null,
  },
  {
    file: "src/features/settings/components/profile-settings-panel.tsx",
    dialect: "showcase",
    limit: `maxLength={dialectLimit("showcase","drawer")??undefined}`,
  },
  {
    file: "src/features/profile/studio/block-forms.tsx",
    dialect: "showcase",
    limit: "maxLength={LAYOUT_LIMITS.textBody}",
  },
] as const;

/** Every module a file names: static imports, re-exports and `import()`. */
function specifiers(source: string) {
  return [
    ...source.matchAll(/\bfrom\s+["']([^"']+)["']/g),
    ...source.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
    ...source.matchAll(/^\s*import\s+["']([^"']+)["']/gm),
  ].map(([, specifier]) => specifier);
}

for (const { file, dialect, limit } of SURFACES) {
  test(`${file} draws the long source editor through its lazy boundary`, async () => {
    const source = await readFile(path.join(ROOT, file), "utf8");
    assert.match(
      source,
      /^import \{ FullEditor \} from "@\/components\/shared\/rich-text\/lazy-full-editor";\r?$/m,
      `${file} does not import FullEditor from lazy-full-editor`,
    );
    for (const specifier of specifiers(source)) {
      assert.doesNotMatch(
        specifier,
        /(?:^|\/)components\/shared\/markdown\//,
        `${file} still loads ${specifier}`,
      );
      assert.doesNotMatch(
        specifier,
        /(?:^|\/)rich-text\/full-editor$/,
        `${file} loads the full editor outside its lazy boundary`,
      );
    }

    const tags = openingTags(source, /<FullEditor\b/g);
    assert.equal(tags.length, 1, `${file} draws one long editor`);
    const tag = squash(tags[0].tag);
    assert.ok(tag.includes(`dialect="${dialect}"`), `${file}: ${tag}`);
    assert.match(tag, /labelledBy=/, `${file} leaves the text unnamed`);
    if (limit === null)
      assert.doesNotMatch(tag, /maxLength=/, `${file} sets its own limit`);
    else assert.ok(tag.includes(limit), `${file}: ${tag}`);
  });
}

test("the review's text is named by the heading above it", async () => {
  const source = await readFile(path.join(ROOT, SURFACES[0].file), "utf8");
  const [{ tag }] = openingTags(source, /<FullEditor\b/g);
  const id = /labelledBy=\{(\w+)\}/.exec(tag)?.[1];
  assert.ok(id, "the review passes a label's id");
  assert.match(
    source,
    new RegExp(`const ${id} = useId\\(\\);`),
    `${id} is not the form's own id`,
  );
  assert.match(
    squash(source),
    new RegExp(
      `<bid=\\{${id}\\}>\\{tri\\(lang,"Suaavaliação","Yourreview","Tuvaloración"\\)\\}</b>`,
    ),
    `${id} is not the id of the "Sua avaliação" heading`,
  );
  // The stage the review had: 190px, 164px in the phone sheet.
  assert.match(tag, /minHeightClass="min-h-47\.5 max-sm:min-h-41"/);
});
