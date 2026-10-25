import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import type { Element as HastElement, ElementContent } from "hast";
import {
  SpoilerGroupScope,
  SpoilerMark,
} from "@/components/shared/spoiler-mark";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  compactRehypePlugins,
  compactRemarkPlugins,
  processCompactContent,
} from "@/shared/text/markdown/compact";
import { mentionTarget } from "@/shared/text/markdown/mentions";
import { cn } from "@/shared/utils/utils";
import { CodeBlock } from "./code-block";
import { richTextClass } from "./rich-text-class";

/** The dialects drawn by this renderer rather than by `MarkdownContent`. */
export type CompactDialectName = "comment" | "caption" | "bio" | "thought";

/** What `RichText` takes; any other prop goes on its `div`. */
export type RichTextProps = {
  text: string;
  dialect: CompactDialectName;
  lang: UiLang;
  showSpoilers?: boolean;
} & Omit<ComponentProps<"div">, "children">;

const textOf = (node: HastElement | ElementContent): string =>
  node.type === "text"
    ? node.value
    : "children" in node
      ? node.children.map(textOf).join("")
      : "";

const holdsSpoiler = (node: HastElement | ElementContent): boolean =>
  node.type === "element" &&
  (node.tagName === "spoiler" || node.children.some(holdsSpoiler));

function components(lang: UiLang, showSpoilers: boolean) {
  return {
    mention: ({ children }: { children?: ReactNode }) => {
      const username = String(children ?? "").trim();
      if (!username) return null;
      return (
        <Link
          className="user-mention"
          href={`/${lang}/u/${mentionTarget(username)}`}
        >
          @{username}
        </Link>
      );
    },
    spoiler: ({
      children,
      group,
    }: {
      children?: ReactNode;
      group?: string;
    }) => (
      <SpoilerMark lang={lang} group={group} shown={showSpoilers}>
        {children}
      </SpoilerMark>
    ),
    emoji: ({ src, alt }: { src?: string; alt?: string }) => (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="twemoji"
        src={src}
        alt={alt ?? ""}
        draggable={false}
        loading="lazy"
        decoding="async"
      />
    ),
    pre: ({ node, children }: { node?: HastElement; children?: ReactNode }) => {
      const code = node?.children.find(
        (child): child is HastElement =>
          child.type === "element" && child.tagName === "code",
      );
      // A spoiler over code (bars in a fence of tildes, as the full editor
      // writes one) is covered there as everywhere: the block is drawn with
      // its marks, unhighlighted. Read as text alone, its words were drawn
      // in the clear, and its bars gone.
      if (code && holdsSpoiler(code))
        return <CodeBlock code="" language={null} drawn={children} />;
      // The fence's language, when it is a name (`ts`, `c++`, `c#`).
      const classes = code?.properties?.className;
      const language =
        (Array.isArray(classes) ? classes : [])
          .map((name) => /^language-([\w#+.-]+)$/.exec(String(name))?.[1])
          .find(Boolean) ?? null;
      return <CodeBlock code={code ? textOf(code) : ""} language={language} />;
    },
  } as unknown as Components;
}

/**
 * A comment, a caption, a bio or a thought as its page draws it
 * (docs/architecture/rich-text.md, section 6): the compact reading of
 * `shared/text/markdown/compact.ts`, which the plain text reads too
 * (`reading.ts`) and the field's own reading is held to, so the page, the
 * editor and every excerpt agree on what a text says. What a dialect does
 * not read stays its text: the author's HTML, a heading's `#`, a link's
 * brackets.
 *
 * No `"use client"` and no hooks, so a server component can draw it; the
 * spoiler marks and a code block's highlighting are the client parts it
 * holds. Mentions are `.user-mention` links, spoilers the shared
 * `SpoilerMark` (one spoiler over several paragraphs reveals as one), emoji
 * the site's Twemoji.
 *
 * `showSpoilers` draws every spoiler revealed, its trace still marking the
 * words: the moderation console's evidence, which labels what the author
 * covered rather than hiding it behind a click.
 *
 * Its element carries `data-rich-text`: a page's older stylesheet scopes
 * the rules it wrote for the plain text (`white-space: pre-line`, a margin
 * on every paragraph) with `:not([data-rich-text] *)`, so they never draw
 * over the text's own utilities.
 */
export function RichText({
  text,
  dialect,
  lang,
  showSpoilers = false,
  className,
  ...props
}: RichTextProps) {
  if (!text.trim()) return null;
  return (
    <SpoilerGroupScope>
      <div
        {...props}
        data-rich-text=""
        className={cn(richTextClass, className)}
      >
        <Markdown
          remarkPlugins={compactRemarkPlugins(dialect)}
          rehypePlugins={compactRehypePlugins}
          components={components(lang, showSpoilers)}
        >
          {processCompactContent(text, dialect)}
        </Markdown>
      </div>
    </SpoilerGroupScope>
  );
}
