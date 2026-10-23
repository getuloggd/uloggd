import Link from "next/link";
import type { ReactNode } from "react";
import { SPOILER_PATTERN } from "@/shared/text/markdown/spoiler-syntax";
import { mentionPattern, mentionTarget } from "@/shared/text/markdown/mentions";
import { SpoilerMark } from "@/components/shared/spoiler-mark";
import type { UiLang } from "@/shared/i18n/ui-text";

function mentions(text: string, lang: UiLang, keyPrefix = "") {
  const parts: Array<string | { username: string; prefix: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(mentionPattern())) {
    const index = match.index ?? 0;
    // The character before the `@` goes with the link, as it always has: a
    // whole code point, so an emoji there is not cut in half.
    const pair =
      index - 2 >= cursor && (text.codePointAt(index - 2) ?? 0) > 0xffff;
    const start = index > cursor ? index - (pair ? 2 : 1) : index;
    if (start > cursor) parts.push(text.slice(cursor, start));
    parts.push({ prefix: text.slice(start, index), username: match[1] });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <span key={`${keyPrefix}${part.username}-${index}`}>
        {part.prefix}
        <Link
          className="user-mention"
          href={`/${lang}/u/${mentionTarget(part.username)}`}
        >
          @{part.username}
        </Link>
      </span>
    ),
  );
}

/**
 * Plain text with its @mentions as links: a shot's description and a
 * review's aspect note, until they move to `RichText` (phase 3 of
 * docs/architecture/rich-text.md; comments moved in phase 2). With
 * `spoilers`, the Markdown pages' inline `||texto||` too, through the same
 * mark, as comments read it before they were Markdown. Mentions inside a
 * spoiler stay links, usable once it is revealed.
 */
export function MentionText({
  text,
  lang,
  spoilers = false,
}: {
  text: string;
  lang: UiLang;
  spoilers?: boolean;
}) {
  if (!spoilers) return mentions(text, lang);
  const parts: ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(SPOILER_PATTERN)) {
    const index = match.index ?? 0;
    if (index > cursor)
      parts.push(...mentions(text.slice(cursor, index), lang, `${cursor}:`));
    parts.push(
      <SpoilerMark key={`spoiler-${index}`} lang={lang}>
        {mentions(match[1], lang, `${index}:`)}
      </SpoilerMark>,
    );
    cursor = index + match[0].length;
  }
  if (cursor < text.length)
    parts.push(...mentions(text.slice(cursor), lang, `${cursor}:`));
  return parts;
}
