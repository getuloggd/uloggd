"use client";

import dynamic from "next/dynamic";
import { useId, useSyncExternalStore } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";
import { cn } from "@/shared/utils/utils";
import { formatGuide, type FormatSurface } from "./format-help";
import { RichText } from "./lazy-rich-text";
import type { CompactDialectName } from "./rich-text";

/** A look's line while its renderer's chunk is on its way. */
function LookSkeleton() {
  return (
    <span aria-hidden className="flex h-[1lh] items-center">
      <span className="skeleton-block h-[0.7em] w-3/5 rounded-4" />
    </span>
  );
}

/*
 * The full renderer, for a note's, a review's or a showcase's guide, as its
 * own chunk: a comment's guide never loads it.
 */
const MarkdownContent = dynamic(
  () =>
    import("@/components/shared/markdown/markdown-content").then(
      (module) => module.MarkdownContent,
    ),
  { ssr: false, loading: () => <LookSkeleton /> },
);

/**
 * A sample drawn by the dialect's own renderer, the one its page uses:
 * `RichText` for the compact dialects, `MarkdownContent` in the renderer's
 * variant for the rest.
 */
function Look({
  text,
  dialect,
  lang,
}: {
  text: string;
  dialect: DialectName;
  lang: UiLang;
}) {
  const { renderer } = DIALECTS[dialect];
  if (renderer === "compact")
    return (
      // The compact renderer draws exactly the dialects it names.
      <RichText
        text={text}
        dialect={dialect as CompactDialectName}
        lang={lang}
      />
    );
  return <MarkdownContent content={text} lang={lang} variant={renderer} />;
}

const noSubscription = () => () => undefined;

/**
 * Whether the keyboard is Apple's, where the keys say ⌘ for Ctrl, read as
 * the Studio's shortcut list reads it (`usePlatformMod`). The guide mounts
 * in the browser alone, so the server's answer is never what a reader sees.
 */
function useAppleKeys() {
  return useSyncExternalStore(
    noSubscription,
    () => /Mac|iPhone|iPad/.test(navigator.platform),
    () => false,
  );
}

/**
 * A key, as the moderation queue's "?" panel draws its keys. Only where a
 * keyboard is the likely way in: under a finger (`pointer: coarse`) there
 * is none to press it, so a phone's guide shows no key.
 */
const keyClass =
  "inline-grid min-w-7 flex-none place-items-center rounded-6 border border-control bg-raised px-1.5 py-0.5 font-mono text-11 text-fg shadow-[0_1px_0_var(--shell-line-strong)] pointer-coarse:hidden";

export type FormatHelpBodyProps = {
  dialect: DialectName;
  surface: FormatSurface;
  lang: UiLang;
  /** The field's limit, or null where it has none. */
  limit: number | null;
};

/**
 * The formatting guide's list (`format-help.ts`): each format the field's
 * page draws, by group, with what to type, its keys and how it looks, then
 * the field's other rules. Loaded only when its button is pressed
 * (`format-help-button.tsx`).
 *
 * A look is drawn by the page's own renderer and is `inert`: a picture of
 * the result, so its spoiler, its mention's link and its section stay shut
 * and out of the Tab order, and a screen reader hears the name and what to
 * type instead. A look that needs what the author links to (a picture, a
 * game) or shows in one place only (a theme, a screen) is said in words.
 * A look wider than half the dialog (a table) sits under what to type,
 * and never wider than the dialog.
 */
export function FormatHelpBody({
  dialect,
  surface,
  lang,
  limit,
}: FormatHelpBodyProps) {
  const id = useId();
  const apple = useAppleKeys();
  const { groups, notes } = formatGuide(dialect, surface, lang, limit, apple);
  return (
    <div data-format-help={dialect} className="grid min-w-0 gap-5">
      {/* The columns' heads, the quietest line in the guide: small, muted,
          in the text's weight. A group's title is a heading over the
          formats' names (13px, semibold), so it is the larger, at 15px in
          the text's colour; at 11px it read as a third line of the heads. */}
      <div aria-hidden className="grid grid-cols-2 gap-3 text-11 text-muted">
        <span>{tri(lang, "Você escreve", "You type", "Escribes")}</span>
        <span>{tri(lang, "Fica assim", "Shows as", "Se ve así")}</span>
      </div>
      {groups.map((group) => (
        <section
          key={group.id}
          aria-labelledby={`${id}-${group.id}`}
          className="grid min-w-0 gap-1"
        >
          <h3
            id={`${id}-${group.id}`}
            className="m-0 text-15 font-semibold text-fg"
          >
            {group.title}
          </h3>
          <ul className="m-0 grid min-w-0 list-none p-0">
            {group.entries.map((entry) => (
              <li
                key={entry.id}
                data-format={entry.id}
                className="grid min-w-0 gap-2 border-t border-line py-3 first:border-t-0"
              >
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <strong className="min-w-0 text-13 font-semibold text-fg">
                    {entry.name}
                  </strong>
                  {entry.keys && <kbd className={keyClass}>{entry.keys}</kbd>}
                </div>
                {entry.hint && (
                  <p className="-mt-1 mb-0 text-11 leading-normal text-muted">
                    {entry.hint}
                  </p>
                )}
                <div
                  // A wide look (a table) under what to type, with the
                  // whole width; the rest beside it, as the heads say.
                  className={cn(
                    "grid min-w-0 items-start",
                    entry.wide ? "grid-cols-1 gap-1.5" : "grid-cols-2 gap-3",
                  )}
                >
                  <code className="block min-w-0 rounded-6 bg-inset px-2 py-1.5 font-mono text-11 leading-normal whitespace-pre-wrap text-fg [overflow-wrap:anywhere]">
                    {entry.source}
                  </code>
                  {entry.shown === null ? (
                    <p className="m-0 min-w-0 py-1.5 text-12 leading-normal text-dim">
                      {entry.look}
                    </p>
                  ) : (
                    <div
                      inert
                      // The page's table keeps 320px and scrolls in its
                      // wrap, but an inert look cannot scroll, and on a
                      // 320px phone the width here is 280px: the sample's
                      // two short columns take what there is. The mark
                      // beats the renderer's unlayered rule.
                      className={cn(
                        "min-w-0 py-1.5",
                        entry.wide && "[&_table]:min-w-0!",
                      )}
                    >
                      <Look text={entry.shown} dialect={dialect} lang={lang} />
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <ul className="m-0 grid min-w-0 list-none gap-1.5 border-t border-line p-0 pt-4 text-12 leading-normal text-dim">
        {notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </div>
  );
}
