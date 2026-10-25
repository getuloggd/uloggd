import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
} from "@/components/shared/rich-text/extensions/source-document";
import { gamesOf, slugsRawOf } from "@/components/shared/rich-text/game-slugs";
import {
  linkAddress,
  mediaProblem,
} from "@/components/shared/rich-text/media-form";

/**
 * What comes into the editors besides typing (docs/architecture/rich-text.md,
 * section 3): the caret carried over from the plain field, a grid's games,
 * and the answers of the toolbar's forms. A paste is its text, held in
 * `rich-text-source-editor.test.mts`.
 */

test("the caret carried from the plain field lands after the same characters", () => {
  // The compact field holds the text as typed (a source editor), so the
  // caret's offset in the textarea is its place in the editor's text,
  // asterisks included.
  const schema = getSchema(sourceDocument(true));
  const value = "**ana** bonita\n\nsegunda";
  const doc = schema.nodeFromJSON(sourceJSON(value));
  const before = (offset: number) =>
    doc.textBetween(0, positionOf(doc, offset), "\n");
  assert.equal(before(0), "");
  assert.equal(before(4), "**an");
  assert.equal(before(7), "**ana**");
  assert.equal(before(18), "**ana** bonita\n\nse");
  assert.equal(before(value.length), value);
});

test("a grid's games keep their order and their crowns", () => {
  const games = gamesOf("Hollow-Knight, celeste+ ,, hades");
  assert.deepEqual(games, [
    { slug: "hollow-knight", favorite: false },
    { slug: "celeste", favorite: true },
    { slug: "hades", favorite: false },
  ]);
  assert.equal(slugsRawOf(games), "hollow-knight, celeste+, hades");
  assert.deepEqual(gamesOf(""), []);
});

test("the forms take only what the page keeps", () => {
  const values = (url: string, width = "") => ({ url, text: "", width });
  assert.equal(linkAddress("uloggd.com"), "https://uloggd.com");
  assert.equal(linkAddress("mailto:a@b.co"), "mailto:a@b.co");
  assert.equal(mediaProblem("link", values("uloggd.com"), "en"), null);
  assert.ok(mediaProblem("link", values("javascript:alert(1)"), "en"));
  assert.ok(mediaProblem("link", values(""), "pt-BR"));
  assert.equal(mediaProblem("image", values("https://x.co/a.png"), "en"), null);
  assert.ok(mediaProblem("image", values("http://x.co/a.png"), "en"));
  assert.ok(mediaProblem("image", values("data:image/png;base64,AA"), "es"));
  assert.ok(mediaProblem("image", values("https://x.co/a.png", "40%"), "en"));
  assert.equal(
    mediaProblem("image", values("https://x.co/a.png", "400"), "en"),
    null,
  );
  assert.equal(
    mediaProblem(
      "youtube",
      values("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      "en",
    ),
    null,
  );
  assert.ok(mediaProblem("youtube", values("https://vimeo.com/1"), "en"));
});
