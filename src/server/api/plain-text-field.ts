import "server-only";
import type { DialectName } from "@/shared/text/markdown/dialects";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * A rich text field's words as one line of plain text, answered beside the
 * field (`description_text`, `bio_text`), for what cannot draw Markdown: a
 * picture's `alt`, an `aria-label`, a card that is a link as a whole, where
 * a mention's own link cannot go. Worked out here because client code never
 * reads Markdown (docs/architecture/rich-text.md, section 6): the reading
 * would weigh on every page that shows a card. Null when no words are left
 * (no text, or only code, emoji or what the dialect leaves out), so the
 * reader's own words take its place.
 */
export function plainTextField(
  text: string | null | undefined,
  dialect: DialectName,
) {
  return markdownPlainText(text, dialect) || null;
}
