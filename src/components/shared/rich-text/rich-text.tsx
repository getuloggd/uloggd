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
import { listClass } from "./editor-classes";

/** The dialects drawn by this renderer rather than by `MarkdownContent`. */
export type CompactDialectName = "comment" | "caption" | "bio" | "thought";

/**
 * The compact texts' look, with the size and colour left to the place that
 * shows them (a comment's 13px dim, a moderation quote's own). Blocks are a
 * line apart, as the blank line that separates them in the text; a spacer
 * (`br`, a further blank line) is one more line, so a text keeps the spacing
 * it was written with. Bold is the text's bright step, as in Markdown; code
 * sits on the inset well, a block scrolling sideways inside its own box.
 */
const richTextClass = cn(
  "min-w-0 [overflow-wrap:anywhere]",
  "[&>:not(br):not(:first-child)]:mt-[1lh]",
  "[&_strong]:font-semibold [&_strong]:text-fg",
  "[&_code]:rounded-5 [&_code]:bg-inset [&_code]:px-1.25 [&_code]:py-px [&_code]:text-12 [&_code]:text-fg",
  "[&_pre_code]:rounded-none [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  listClass,
);

const textOf = (node: HastElement | ElementContent): string =>
  node.type === "text"
    ? node.value
    : "children" in node
      ? node.children.map(textOf).join("")
      : "";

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
    pre: ({ node }: { node?: HastElement }) => {
      const code = node?.children.find(
        (child): child is HastElement =>
          child.type === "element" && child.tagName === "code",
      );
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
 * `shared/text/markdown/compact.ts`, which the codec and the plain text
 * read too, so the page, the editor and every excerpt agree on what a text
 * says. What a dialect does not read stays its text: the author's HTML, a
 * heading's `#`, a link's brackets.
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
 */
export function RichText({
  text,
  dialect,
  lang,
  showSpoilers = false,
  className,
  ...props
}: {
  text: string;
  dialect: CompactDialectName;
  lang: UiLang;
  showSpoilers?: boolean;
} & Omit<ComponentProps<"div">, "children">) {
  if (!text.trim()) return null;
  return (
    <SpoilerGroupScope>
      <div {...props} className={cn(richTextClass, className)}>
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
