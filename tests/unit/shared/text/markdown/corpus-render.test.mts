import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import {
  RichText,
  type CompactDialectName,
} from "@/components/shared/rich-text/rich-text";
import { RICH_TEXT_CORPUS } from "./corpus.mts";

/**
 * The corpus drawn as the site draws it, against the drawing kept in
 * `corpus-render.snapshot.json`. Every text goes through both variants of
 * `MarkdownContent`, and a text of a compact dialect also through
 * `RichText` in that dialect, the way its page shows it: a comment since
 * phase 2 of docs/architecture/rich-text.md (`MentionText` drew it before),
 * a caption, a bio and a thought since phase 3. Moving the renderer's pipeline (phase 0) had to leave
 * every one of them as it was; the later phases keep the page the same for
 * the same stored text.
 *
 * A change that is meant goes into the kept drawing on purpose:
 * `UPDATE_CORPUS_SNAPSHOT=1 node --import tsx --test <this file>`, and the
 * diff of the JSON shows which texts now read differently.
 */

type Surface = "review" | "showcase" | CompactDialectName;

const COMPACT: readonly string[] = ["comment", "caption", "bio", "thought"];
const isCompact = (dialect: string): dialect is CompactDialectName =>
  COMPACT.includes(dialect);
type Drawn = { surface: Surface; text: string; html: string };

const SNAPSHOT = fileURLToPath(
  new URL("./corpus-render.snapshot.json", import.meta.url),
);

function draw(surface: Surface, text: string) {
  return renderToStaticMarkup(
    isCompact(surface)
      ? createElement(RichText, { text, dialect: surface, lang: "pt-BR" })
      : createElement(MarkdownContent, {
          content: text,
          lang: "pt-BR",
          variant: surface,
        }),
  );
}

const key = ({ surface, text }: { surface: Surface; text: string }) =>
  `${surface}\u0000${text}`;

/** Each text on each of its surfaces, once (a text can be in two dialects). */
function drawCorpus(): Drawn[] {
  const drawn = new Map<string, Drawn>();
  for (const { dialect, text } of RICH_TEXT_CORPUS)
    for (const surface of isCompact(dialect)
      ? (["review", "showcase", dialect] as const)
      : (["review", "showcase"] as const))
      if (!drawn.has(key({ surface, text })))
        drawn.set(key({ surface, text }), {
          surface,
          text,
          html: draw(surface, text),
        });
  return [...drawn.values()];
}

test("the corpus is drawn exactly as it was kept", async () => {
  const drawn = drawCorpus();
  if (process.env.UPDATE_CORPUS_SNAPSHOT === "1") {
    await writeFile(SNAPSHOT, `${JSON.stringify(drawn, null, 2)}\n`);
    return;
  }
  const kept = new Map(
    (JSON.parse(await readFile(SNAPSHOT, "utf8")) as Drawn[]).map((entry) => [
      key(entry),
      entry.html,
    ]),
  );
  const changed = drawn
    .filter((entry) => kept.get(key(entry)) !== entry.html)
    .map(({ surface, text }) => `${surface}: ${JSON.stringify(text)}`);
  assert.deepEqual(changed, [], "these texts no longer draw as kept");
  // Nothing kept for a text the corpus no longer has.
  assert.equal(kept.size, drawn.length);
});

test("the corpus covers every surface and holds each text once", () => {
  const dialects = new Set(RICH_TEXT_CORPUS.map((entry) => entry.dialect));
  assert.deepEqual([...dialects].sort(), [
    "bio",
    "caption",
    "comment",
    "review",
    "showcase",
    "thought",
  ]);
  const seen = new Set(
    RICH_TEXT_CORPUS.map((entry) => `${entry.dialect}\u0000${entry.text}`),
  );
  assert.equal(seen.size, RICH_TEXT_CORPUS.length);
  // The long showcase reaches every custom tag the showcase schema keeps.
  const showcase = drawCorpus()
    .filter((entry) => entry.surface === "showcase")
    .map((entry) => entry.html)
    .join("\n");
  for (const hook of [
    'class="md-center"',
    'class="md-dark-only"',
    'class="md-light-only"',
    'class="md-desktop-only"',
    'class="md-mobile-only"',
    'class="md-lang"',
    'class="md-details"',
    'class="md-alert"',
    'class="md-video"',
    'class="md-mention"',
    'class="md-table-wrap"',
    "md-gc-skeleton-card",
    "md-gc-skeleton-mini",
    "md-gc-skeleton-tile",
    'data-spoiler="hidden"',
    'data-spoilers="true"',
    'class="twemoji"',
    'type="checkbox"',
    "<pre>",
    "<hr/>",
    "<h3>",
    'class="footnotes"',
  ])
    assert.ok(showcase.includes(hook), hook);
});
