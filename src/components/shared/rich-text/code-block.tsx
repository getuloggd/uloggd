"use client";

import { createElement, useEffect, useState, type ReactNode } from "react";
import type { Root, RootContent } from "hast";
import { cn } from "@/shared/utils/utils";
import { codeHighlightClass } from "./editor-classes";

/** A code block as the compact texts draw it, on the panel's inset well. */
export const codeBlockClass = cn(
  "max-w-full overflow-x-auto rounded-9 border border-edge bg-inset px-3 py-2.5 text-12 leading-[1.55] text-fg",
  codeHighlightClass,
);

/** lowlight's tree as React: spans with highlight.js's classes, and text. */
function draw(nodes: readonly (Root | RootContent)[]): ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    const className = node.properties?.className;
    return createElement(
      node.tagName,
      {
        key: index,
        className: Array.isArray(className) ? className.join(" ") : undefined,
      },
      ...draw(node.children),
    );
  });
}

/**
 * A fenced code block in a comment (docs/architecture/rich-text.md, section
 * 6). The server draws the code as plain monospace; on the page, a block
 * whose fence names a language loads the shared highlighter
 * (`shared/text/markdown/highlight.ts`) and colours it, as the editor does
 * while it is written. A block with no language stays plain and never loads
 * it. One whose name the highlighter does not know (a fence of `foo`) loads
 * it all the same, since only the highlighter knows its languages, and then
 * stays plain.
 *
 * `drawn` is the block already drawn, its code element and what it holds:
 * a spoiler over the code keeps its mark, and the block is not highlighted.
 */
export function CodeBlock({
  code,
  language,
  drawn,
}: {
  code: string;
  language: string | null;
  drawn?: ReactNode;
}) {
  const [highlighted, setHighlighted] = useState<{
    code: string;
    nodes: ReactNode[];
  } | null>(null);

  useEffect(() => {
    if (!language || drawn) return;
    let active = true;
    void import("@/shared/text/markdown/highlight").then(
      ({ codeLanguage, highlightCode }) => {
        if (!active || !codeLanguage(language)) return;
        setHighlighted({
          code,
          nodes: draw(highlightCode(code, language).children),
        });
      },
    );
    return () => {
      active = false;
    };
  }, [code, language, drawn]);

  if (drawn) return <pre className={codeBlockClass}>{drawn}</pre>;
  return (
    <pre className={codeBlockClass}>
      <code className={language ? `language-${language}` : undefined}>
        {highlighted?.code === code ? highlighted.nodes : code}
      </code>
    </pre>
  );
}
