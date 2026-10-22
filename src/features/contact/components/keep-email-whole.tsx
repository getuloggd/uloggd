import type { ReactNode } from "react";

/**
 * Text with "e-mail" kept on one line. A browser may break a line after a
 * hyphen, and at 390px the panel's words came out as "e-" at the end of one
 * line and "mail" at the start of the next. The non-breaking hyphen (U+2011)
 * would do it in the string itself, but none of the site's four typefaces
 * has that glyph in the subset it loads, so it would be drawn in another
 * font; the word goes in a span that does not wrap instead, and the
 * sentence stays whole in each locale's string. A plain module, for the
 * page (a Server Component) and the form alike.
 */
export function keepEmailWhole(text: string): ReactNode {
  const parts = text.split(/(e-mail)/i);
  if (parts.length === 1) return text;
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );
}
