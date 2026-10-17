import { Eye, type LucideIcon } from "lucide-react";
import type { ReactEventHandler, ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * The disclosure both whole-content covers draw: `SpoilerCover`, a courtesy
 * about a story, and `SensitiveCover`, about who should be seeing a picture.
 *
 * A native details/summary, so it renders on the server, works before
 * hydration, gives a screen reader the expanded state for free, and the
 * context menu's `details:not([open])` guard keeps "Ver imagem" away from
 * what it hides. Closed, it says what is behind it and how to open it, in
 * the words for the pointer in hand ("Toque" read wrong under a mouse);
 * open, it shrinks to a quiet row that closes it again.
 *
 * The open look keys on the summary's own details (`details[open]>`), not
 * on any open ancestor, so a cover inside an open disclosure keeps its
 * closed face until it is opened itself.
 */
export function CoverDisclosure({
  tone,
  size = "compact",
  icon: Icon,
  title,
  touchHint,
  pointerHint,
  hide,
  className,
  onToggle,
  children,
}: {
  /** The spoiler cover is a quiet row; the sensitive one is a panel. */
  tone: "spoiler" | "sensitive";
  /** Compact in feeds and threads, taller where it covers a page's body. */
  size?: "compact" | "page";
  icon: LucideIcon;
  title: ReactNode;
  touchHint: ReactNode;
  pointerHint: ReactNode;
  /** The open row's words: what closing it does. */
  hide: ReactNode;
  className?: string;
  onToggle?: ReactEventHandler<HTMLDetailsElement>;
  children: ReactNode;
}) {
  const page = size === "page";
  const spoiler = tone === "spoiler";
  return (
    <details
      className={cn("mt-3 min-w-0", className)}
      data-cover={tone}
      onToggle={onToggle}
    >
      <summary
        data-ui
        className={cn(
          // Its small words (the hint, the open row's "Ocultar") are 11px
          // and say what to do, so they take the dim step rather than the
          // muted one; it holds 4.5:1 on every surface in all four themes.
          // (They moved here when muted was 3.3:1 in onyx.)
          "flex cursor-pointer list-none items-center text-dim select-none transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright [&::-webkit-details-marker]:hidden",
          // The spoiler row's dashed edge is the controls' 3:1 outline: in
          // the strong line colour it all but vanished in dark and onyx.
          spoiler
            ? "gap-3 rounded-10 border border-dashed border-field bg-inset text-left hover:border-field-hover"
            : "flex-col justify-center gap-2 rounded-12 border border-control bg-panel text-center",
          spoiler
            ? page
              ? "min-h-16 px-4 py-3"
              : "min-h-11 px-3 py-2"
            : page
              ? "min-h-28 p-5"
              : "min-h-24 p-4",
          // Open: a quiet row as wide as its words, above what it uncovered.
          "[details[open]>&]:min-h-0 [details[open]>&]:w-fit [details[open]>&]:flex-row [details[open]>&]:gap-1.5 [details[open]>&]:border-transparent [details[open]>&]:bg-transparent [details[open]>&]:px-0 [details[open]>&]:py-1",
        )}
      >
        <span className="contents [[open]>summary>&]:hidden">
          <span
            aria-hidden
            className={cn(
              "grid flex-none place-items-center",
              spoiler ? "bg-warning/10 text-warning" : "bg-inset text-dim",
              page ? "size-9 rounded-9" : "size-8 rounded-8",
            )}
          >
            <Icon size={page ? 18 : 16} />
          </span>
          <span className="grid min-w-0 gap-0.5">
            <span
              className={cn(
                page ? "text-14" : "text-13",
                "leading-snug font-semibold text-fg",
              )}
            >
              {title}
            </span>
            <span className="text-11 leading-snug text-dim">
              <span className="pointer-fine:hidden">{touchHint}</span>
              <span className="hidden pointer-fine:inline">{pointerHint}</span>
            </span>
          </span>
        </span>
        <span className="hidden items-center gap-1.5 text-11 font-medium [[open]>summary>&]:inline-flex">
          <Eye size={13} aria-hidden />
          {hide}
        </span>
      </summary>
      {children}
    </details>
  );
}
