import type { ReactNode } from "react";

/**
 * The element a feed entry or a settings row sits in, rendered as it is.
 *
 * It used to fade and rise each row in, staggered by `index`. Every caller
 * renders it as part of a page's first paint (the feeds, the data settings
 * list), so the server's HTML arrived at opacity 0 and the rows flickered in
 * while the page hydrated. The owner's rule (2026-10-14) is that a page never
 * fades in, so nothing here moves any more. `index` is still accepted so the
 * callers keep compiling; it does nothing, and a caller can drop the wrapper.
 */
export function Reveal({
  children,
  className,
  as: Tag = "div",
}: {
  children: ReactNode;
  index?: number;
  className?: string;
  /** The element to render: a div is wrong inside a list. */
  as?: "div" | "li" | "section" | "article";
}) {
  return <Tag className={className}>{children}</Tag>;
}
