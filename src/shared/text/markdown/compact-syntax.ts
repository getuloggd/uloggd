import { DIALECTS, dialectHas, type DialectName } from "./dialects";

/**
 * The compact dialects' syntax switch (docs/architecture/rich-text.md,
 * section 6), on its own with nothing but `dialects.ts` behind it: the
 * compact renderer (`compact.ts`) reads with it, and so does the compact
 * field's live formatting (`source-reading.ts`), whose chunk must not carry
 * the renderer's sanitizer and HTML steps.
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

/** The compact renderer's syntax: the dialect's constructs switched off. */
export function remarkCompactSyntax(
  this: { data(): object },
  dialect: DialectName,
) {
  remarkDisable.call(this, compactDisabledConstructs(dialect));
}
