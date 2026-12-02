"use client";

import {
  Check,
  ChevronRight,
  Gamepad2,
  LoaderCircle,
  Plus,
} from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { statusPillClass } from "@/components/ui/status-pill";
import { Tooltip } from "@/components/ui/tooltip";
import { SafeImage } from "@/features/media/components/safe-image";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  gameResultFacts,
  type GameResultDetails,
} from "@/features/catalog/game-result-details";

/**
 * One game in a list of results: the header search, and every dialog that
 * adds a game somewhere (a list, a tier list, a bingo card, an award, a
 * profile block, a rich-text card). The cover and name, then what tells it
 * from another entry with the same name and cover (`gameResultFacts`): the
 * year and platforms on the line under the name, the kind of entry as a badge
 * with the game it belongs to, and the developer. The owner's case was
 * "lion king": "The Lion King" and "Disney's The Lion King" read the same on
 * every row until the platforms and year said which was which.
 *
 * The meta line is the row's only `<small>`, one line that truncates; the
 * header search's specs read it.
 */
export function GameResult({
  name,
  highlighted,
  coverUrl,
  fallbackUrl,
  details,
  lang,
}: {
  name: string;
  /** The name with the typed words marked (`highlightMatch`). */
  highlighted?: ReactNode;
  coverUrl: string | null | undefined;
  fallbackUrl?: string | null;
  details?: GameResultDetails | null;
  lang: UiLang;
}) {
  const facts = details ? gameResultFacts(details, lang) : null;
  const lineage = [facts?.parent, facts?.credit].filter(Boolean).join(" · ");
  return (
    <>
      <span className="relative aspect-[3/4] w-10 flex-none overflow-hidden rounded-5 bg-inset outline-1 -outline-offset-1 outline-white/10 outline-solid">
        {coverUrl ? (
          <SafeImage
            src={coverUrl}
            fallbackSrc={fallbackUrl ?? undefined}
            alt=""
            fill
            sizes="40px"
            unoptimized
            className="object-cover"
          />
        ) : (
          <Gamepad2
            size={16}
            aria-hidden
            className="absolute inset-0 m-auto text-muted"
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <strong className="block min-w-0 truncate text-13 font-semibold text-fg">
          {highlighted ?? name}
        </strong>
        {facts?.meta && (
          <small className="block min-w-0 truncate text-11 text-dim">
            {[facts.year, facts.platforms.join(", ")]
              .filter(Boolean)
              .join(" · ")}
            {facts.more > 0 && (
              <>
                {" "}
                <Tooltip
                  label={
                    details?.platformNames.length
                      ? details.platformNames.join(", ")
                      : details?.platforms.join(", ")
                  }
                >
                  <span className="rounded-4 bg-inset px-1 font-semibold text-dim tabular-nums">
                    +{facts.more}
                  </span>
                </Tooltip>
              </>
            )}
          </small>
        )}
        {(facts?.kind || lineage) && (
          <span className="flex min-w-0 items-center gap-1.5 text-11 text-muted">
            {facts?.kind && (
              <span
                className={statusPillClass({
                  tone: "brand",
                  className: "h-4.5 px-1.5",
                })}
              >
                {facts.kind}
              </span>
            )}
            {lineage && <span className="min-w-0 truncate">{lineage}</span>}
          </span>
        )}
      </span>
    </>
  );
}

/**
 * The frame of a result row, a button in a picker or a link in the header:
 * the hover fill, the row the arrow keys reached (`aria-selected`, with a
 * line at its edge), the focus ring inside, and 64px under a finger.
 */
export function gameResultRowClass(className?: string) {
  return cn(
    "group/row flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-10 px-2 py-2 text-left text-fg no-underline",
    "transition-[background-color,opacity] duration-(--motion-quick) hover:bg-hover",
    "aria-selected:bg-hover aria-selected:shadow-[inset_2px_0_0_var(--brand-blurple-bright)]",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-default disabled:hover:bg-transparent pointer-coarse:min-h-16",
    className,
  );
}

/**
 * The end of a picker's row: what pressing it does, or what it did.
 *
 *   add     a round "+" that fills with the accent under the pointer
 *   busy    the same circle, turning, while the game is being added
 *   added   a tick and a word ("Na lista", "Na cartela")
 *   pick    an empty circle, for a choice of several
 *   picked  the circle ticked
 *   open    a chevron, for a row that takes the game and closes
 *
 * `label` is the word: shown for `added`, read by a screen reader for the
 * others, so a row says what it does as well as what it is.
 */
export type GameRowState =
  "add" | "busy" | "added" | "pick" | "picked" | "open";

export function GameRowMark({
  state,
  label,
}: {
  state: GameRowState;
  label?: string;
}) {
  if (state === "added")
    return (
      <span className="inline-flex flex-none items-center gap-1 pr-1 text-11 font-semibold whitespace-nowrap text-success">
        <Check size={14} aria-hidden />
        {label}
      </span>
    );
  const hidden = label ? <span className="sr-only">{label}</span> : null;
  if (state === "open")
    return (
      <span className="flex-none pr-1 text-muted group-hover/row:text-fg">
        <ChevronRight size={16} aria-hidden />
        {hidden}
      </span>
    );
  if (state === "pick" || state === "picked")
    return (
      <span className="flex-none pr-1.5">
        <span
          aria-hidden
          className={cn(
            "grid size-5 place-items-center rounded-full border-[1.5px] border-line-strong text-white transition-colors duration-(--motion-quick)",
            state === "picked" && "border-brand bg-brand",
          )}
        >
          {state === "picked" && <Check size={12} strokeWidth={3} />}
        </span>
        {hidden}
      </span>
    );
  return (
    <span className="flex-none pr-0.5">
      <span
        aria-hidden
        className={cn(
          "grid size-8 place-items-center rounded-full border border-control text-dim transition-colors duration-(--motion-quick)",
          state === "add" &&
            "group-hover/row:border-brand group-hover/row:bg-brand group-hover/row:text-white group-focus-visible/row:border-brand group-focus-visible/row:bg-brand group-focus-visible/row:text-white",
        )}
      >
        {state === "busy" ? (
          <LoaderCircle size={15} className="spin" />
        ) : (
          <Plus size={16} />
        )}
      </span>
      {hidden}
    </span>
  );
}

/** A picker's row: the whole row is the button, so the target is the row. */
export function GameRowButton({
  name,
  coverUrl,
  fallbackUrl,
  details,
  lang,
  state,
  stateLabel,
  className,
  ...button
}: {
  name: string;
  coverUrl: string | null | undefined;
  fallbackUrl?: string | null;
  details?: GameResultDetails | null;
  lang: UiLang;
  state: GameRowState;
  stateLabel?: string;
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "type">) {
  return (
    <button
      type="button"
      data-ui
      data-game-row
      className={gameResultRowClass(className)}
      {...button}
    >
      <GameResult
        name={name}
        coverUrl={coverUrl}
        fallbackUrl={fallbackUrl}
        details={details}
        lang={lang}
      />
      <GameRowMark state={state} label={stateLabel} />
    </button>
  );
}

/** Rows standing in for results while they load, in the rows' own shape. */
export function GameResultSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0" aria-hidden>
      {Array.from({ length: rows }, (_, index) => (
        <li key={index} className="flex items-center gap-3 px-2 py-2">
          <span className="skeleton-block aspect-[3/4] w-10 flex-none rounded-5" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="skeleton-block h-3.5 w-[min(14rem,70%)]" />
            <span className="skeleton-block h-3 w-[min(9rem,45%)]" />
          </span>
        </li>
      ))}
    </ul>
  );
}
