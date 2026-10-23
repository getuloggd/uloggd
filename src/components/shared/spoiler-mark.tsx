"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The same box hidden and revealed, so revealing never reflows the line. */
const markBox = "rounded-5 px-1 box-decoration-clone";

/**
 * The keyboard's ring, drawn on the inside edge of the rounded box. The mark
 * is inline, a space away from the words beside it: a ring 2px outside it ran
 * into the letter before and the one after.
 */
const markRing =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright";

/**
 * Which spoilers of one text the reader has revealed, by group. Markdown
 * covers a spoiler line by line (`wrapSpoiler`), so one `||...||` over a
 * list or a quote is several marks; they share a group, and revealing any of
 * them reveals the spoiler, not the one line under the pointer.
 */
export const SpoilerGroupContext = createContext<{
  revealed: ReadonlySet<string>;
  reveal: (group: string) => void;
} | null>(null);

/** One text's groups: what `MarkdownContent` draws its spoilers inside. */
export function SpoilerGroupScope({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const reveal = useCallback(
    (group: string) =>
      setRevealed((current) =>
        current.has(group) ? current : new Set(current).add(group),
      ),
    [],
  );
  const value = useMemo(() => ({ revealed, reveal }), [revealed, reveal]);
  return (
    <SpoilerGroupContext.Provider value={value}>
      {children}
    </SpoilerGroupContext.Provider>
  );
}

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
 *
 * With a `group` inside a `SpoilerGroupScope`, the mark is one line of a
 * longer spoiler and is revealed with the rest of it.
 *
 * `shown` draws it revealed from the start, the trace marking the words:
 * the moderation console's evidence, which labels what an author covered
 * rather than hiding it, since the covered words can be what was reported.
 */
export function SpoilerMark({
  lang,
  group,
  shown = false,
  children,
}: {
  lang: UiLang;
  group?: string;
  shown?: boolean;
  children?: ReactNode;
}) {
  const scope = useContext(SpoilerGroupContext);
  const [own, setOwn] = useState(false);
  const grouped = group !== undefined && scope !== null;
  const revealed = shown || (grouped ? scope.revealed.has(group) : own);
  const reveal = () => (grouped ? scope.reveal(group) : setOwn(true));
  if (revealed)
    return (
      <span
        data-spoiler="revealed"
        tabIndex={-1}
        className={cn(markBox, markRing, "bg-warning/10")}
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
      data-spoiler-group={grouped ? group : undefined}
      onClick={(event) => {
        event.preventDefault();
        reveal();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        reveal();
      }}
      className={cn(
        markBox,
        markRing,
        "cursor-pointer bg-raised bg-[repeating-linear-gradient(135deg,var(--spoiler-hatch)_0_1px,transparent_1px_5px)] text-transparent transition-colors duration-(--motion-quick) select-none [--spoiler-hatch:var(--field-border)] hover:bg-hover hover:[--spoiler-hatch:var(--field-border-hover)] [&_*]:invisible",
      )}
    >
      {children}
    </span>
  );
}
