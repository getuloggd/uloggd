import {
  buttonClass,
  type ButtonSize,
  type ButtonTone,
} from "@/components/ui/button";
import { emptyStateClass } from "@/components/shared/empty-state";
import {
  statusPillClass,
  type StatusPillTone,
} from "@/components/ui/status-pill";
import { cn } from "@/shared/utils/utils";

/**
 * The console's controls, as class strings.
 *
 * One button for the whole console, the site's (`buttonClass`): 40px tall
 * by default (a queue worked from a phone is worked with a thumb), with the
 * compact size for dense rows that still grows to 40px under a finger.
 *
 * Tones say what a button does, in order of how loud it may be: `solid` is
 * the one decision a view exists for (Resolver, the site's primary), `primary`
 * a tinted step towards it, `neutral` everything ordinary, `danger` what
 * takes something away, `quiet` what only adjusts the view. Resolver used to
 * be a pale outline beside a red Banir, so the most frequent decision read as
 * the least important one. Two tones are the console's own, drawn over the
 * site's: the tinted step, and the danger as an outline rather than the
 * site's tinted fill, since here a removal is one decision among several and
 * must never be the loudest thing on screen.
 *
 * A plain module so the page skeleton, a server file, can read the same
 * measurements.
 */
const consoleTones = {
  neutral: { tone: "neutral", className: "" },
  solid: { tone: "primary", className: "" },
  primary: {
    tone: "neutral",
    className:
      "border-brand/45 bg-brand-wash text-brand-tonal hover:not-disabled:border-brand hover:not-disabled:bg-brand/20 hover:not-disabled:text-fg",
  },
  danger: {
    tone: "danger",
    className:
      "border-danger/35 bg-transparent hover:not-disabled:bg-danger/12",
  },
  quiet: { tone: "quiet", className: "" },
} as const satisfies Record<string, { tone: ButtonTone; className: string }>;

export type ConsoleButtonTone = keyof typeof consoleTones;

export function consoleButtonClass({
  tone = "neutral",
  size,
  className,
}: {
  tone?: ConsoleButtonTone;
  size?: Extract<ButtonSize, "sm" | "md">;
  className?: string;
} = {}) {
  const own = consoleTones[tone];
  return buttonClass({
    tone: own.tone,
    size,
    className: cn("min-w-0", own.className, className),
  });
}

/** A square icon button: the size of its text neighbours, 40px under a finger. */
export function consoleIconButtonClass(className?: string) {
  return cn(
    "grid size-9 flex-none place-items-center rounded-8 text-muted pointer-coarse:size-10",
    "transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-not-allowed disabled:opacity-45",
    className,
  );
}

/** A section of the console: the accounts, the audit log, the case list. */
export const consoleSectionClass =
  "min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-4.5";

/** The frame a whole view sits in, edge to edge, with its own toolbar. */
export const consolePanelClass =
  "min-w-0 overflow-hidden rounded-12 border border-edge bg-panel";

/**
 * A text field or note, the settings field's look: the field fill, the field
 * outline, the accent on focus. Textareas grow with their text from the base
 * style, so nothing here fixes a height.
 */
export const consoleFieldClass = cn(
  "w-full min-w-0 rounded-8 border border-field bg-(--field-fill) px-3 py-2.5 text-13 leading-normal text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover",
  "focus:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  "disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger",
);

/** A label over its field. */
export const consoleLabelClass =
  "flex min-w-0 flex-col gap-1.5 text-11 font-medium text-dim";

/**
 * An inline link inside a case: plain text on a mouse, a 40px target under a
 * finger, where an 11px word is too small to hit.
 */
export const consoleLinkClass =
  "inline-flex min-w-0 items-center gap-1 rounded-6 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10";

/** A label over a small value or a section of a case: "Denúncias", "Autor". */
export const consoleEyebrowClass =
  "text-11 font-semibold tracking-[0.04em] text-muted uppercase";

/**
 * The empty and waiting states inside a section: the site's inline empty
 * state (`EmptyState variant="inline"`), as a class for a bare paragraph.
 */
export const consoleEmptyClass = emptyStateClass({ variant: "inline" });

/** The colour a report's state is drawn in, everywhere it is drawn. */
export function reportStatusTone(status: string): StatusPillTone {
  switch (status) {
    case "OPEN":
      return "neutral";
    case "REVIEWING":
      return "brand";
    case "RESOLVED":
      return "success";
    default:
      return "neutral";
  }
}

export function reportStatusPillClass(status: string, className?: string) {
  return statusPillClass({ tone: reportStatusTone(status), className });
}

/** The trigger of a filter select in the console's filter rows. */
export const consoleSelectTriggerClass = cn(
  "inline-flex min-h-9 min-w-0 items-center gap-2 rounded-8 border border-field bg-raised px-3 text-12 font-semibold text-dim pointer-coarse:min-h-10",
  "transition-[background-color,border-color,color] duration-(--motion-quick)",
  "hover:border-field-hover hover:bg-hover hover:text-fg data-popup-open:border-brand data-popup-open:text-fg",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);
