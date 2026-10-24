import { gfmStrikethroughFromMarkdown } from "mdast-util-gfm-strikethrough";
import { gfmStrikethrough } from "micromark-extension-gfm-strikethrough";
import { DIALECTS, dialectHas, type DialectName } from "./dialects";

/**
 * The compact dialects' syntax switch (docs/architecture/rich-text.md,
 * section 6), on its own with nothing but `dialects.ts` and GitHub's
 * strikethrough syntax behind it: the compact renderer (`compact.ts`) reads
 * with it, and so does the compact field's live formatting
 * (`source-reading.ts`), whose chunk must not carry the renderer's sanitizer
 * and HTML steps.
 */

/**
 * micromark drops a byte order mark (U+FEFF) that opens the text and counts
 * its offsets without it: what to add to an offset to point into the text.
 */
export const markOffset = (text: string) =>
  text.charCodeAt(0) === 0xfeff ? 1 : 0;

/** The micromark constructs a dialect leaves as text (section 6). */
export function compactDisabledConstructs(dialect: DialectName) {
  const spoilers = dialectHas(dialect, "spoiler");
  return DIALECTS[dialect].disabledConstructs.filter(
    (name) => !(spoilers && name === "htmlText"),
  );
}

/** A remark plugin that switches micromark constructs off. */
export function remarkDisable(
  this: { data(): object },
  constructs: readonly string[],
) {
  const data = this.data() as { micromarkExtensions?: object[] };
  (data.micromarkExtensions ??= []).push({
    disable: { null: [...constructs] },
  });
}

/**
 * `~~words~~` where the dialect holds the `strike` mark (owner decision,
 * 2026-10-24): GitHub's strikethrough alone, added as remark-gfm adds its
 * own, and nothing else of GFM (no tables, no addresses linked by
 * themselves, no footnotes, no task lists). Two tildes only, as Discord
 * reads them; a single `~x~` stays text.
 */
export function remarkCompactStrike(
  this: { data(): object },
  dialect: DialectName,
) {
  if (!dialectHas(dialect, "strike")) return;
  const data = this.data() as {
    micromarkExtensions?: object[];
    fromMarkdownExtensions?: object[];
  };
  (data.micromarkExtensions ??= []).push(
    gfmStrikethrough({ singleTilde: false }),
  );
  (data.fromMarkdownExtensions ??= []).push(gfmStrikethroughFromMarkdown());
}

/**
 * The compact renderer's syntax: the dialect's constructs switched off, and
 * its strikethrough.
 */
export function remarkCompactSyntax(
  this: { data(): object },
  dialect: DialectName,
) {
  remarkDisable.call(this, compactDisabledConstructs(dialect));
  remarkCompactStrike.call(this, dialect);
}
