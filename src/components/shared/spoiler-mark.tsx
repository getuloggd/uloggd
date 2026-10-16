"use client";

import { useState, type ReactNode } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The same box hidden and revealed, so revealing never reflows the line. */
const markBox = "rounded-5 px-1 box-decoration-clone";

/**
 * Inline `||texto||`, in Markdown and in comments: a few words covered by a
 * fine diagonal hatch on a surface pill, drawn in the field-border token,
 * which holds 3:1 in every theme, so the cover reads as a cover without the
 * white (or, in light, black) slab it used to be.
 *
 * Hidden, it is a button named "Revelar spoiler" (a button's children are
 * presentational, so the covered words are not read out). Revealing is one
 * way, like Discord's: the role and the Tab stop go, focus (and its ring)
 * stays where the keyboard was, links and mentions inside become usable, and
 * a faint warning
 * trace keeps showing which words were the spoiler. A click on a covered link
 * reveals rather than follows it.
 */
export function SpoilerMark({
  lang,
  children,
}: {
  lang: UiLang;
  children?: ReactNode;
}) {
  const [revealed, setRevealed] = useState(false);
  if (revealed)
    return (
      <span
        data-spoiler="revealed"
        tabIndex={-1}
        className={cn(
          markBox,
          "bg-warning/10 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
        )}
      >
        {children}
      </span>
    );
  return (
    <span
      role="button"
      tabIndex={0}
      data-ui
      data-spoiler="hidden"
      aria-label={tri(
        lang,
        "Revelar spoiler",
        "Reveal spoiler",
        "Revelar spoiler",
      )}
      onClick={(event) => {
        event.preventDefault();
        setRevealed(true);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        setRevealed(true);
      }}
      className={cn(
        markBox,
        "cursor-pointer bg-raised bg-[repeating-linear-gradient(135deg,var(--spoiler-hatch)_0_1px,transparent_1px_5px)] text-transparent transition-colors duration-(--motion-quick) select-none [--spoiler-hatch:var(--field-border)] hover:bg-hover hover:[--spoiler-hatch:var(--field-border-hover)] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright [&_*]:invisible",
      )}
    >
      {children}
    </span>
  );
}
