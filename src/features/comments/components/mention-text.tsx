import Link from "next/link";
import type { ReactNode } from "react";
import { SPOILER_PATTERN } from "@/components/shared/markdown/spoiler-syntax";
import { SpoilerMark } from "@/components/shared/spoiler-mark";
import type { UiLang } from "@/shared/i18n/ui-text";

const mentionPattern = /(^|[^\w])@([a-z0-9_]{3,24})/gi;

function mentions(text: string, lang: UiLang, keyPrefix = "") {
  const parts: Array<string | { username: string; prefix: string }> = [];
  let cursor = 0;
  for (const match of text.matchAll(mentionPattern)) {
    const index = match.index ?? 0;
    if (index > cursor) parts.push(text.slice(cursor, index));
    parts.push({ prefix: match[1], username: match[2] });
    cursor = index + match[0].length;
  }
  if (cursor < text.length) parts.push(text.slice(cursor));
  return parts.map((part, index) =>
    typeof part === "string" ? (
      part
    ) : (
      <span key={`${keyPrefix}${part.username}-${index}`}>
        {part.prefix}
        <Link className="user-mention" href={`/${lang}/u/${part.username}`}>
          @{part.username}
        </Link>
      </span>
    ),
  );
}

/**
 * Plain text with its @mentions as links. With `spoilers` (comments), the
 * Markdown pages' inline `||texto||` too, through the same mark: comments
 * are not Markdown, so this is the one piece of it they read. Mentions inside
 * a spoiler stay links, usable once it is revealed.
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
