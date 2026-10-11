import { cva, type VariantProps } from "class-variance-authority";
import {
  statusPillClass,
  type StatusPillTone,
} from "@/components/ui/status-pill";
import { cn } from "@/shared/utils/utils";

/**
 * The console's controls, as class strings.
 *
 * One button for the whole console, the settings button's shape: 40px tall
 * everywhere (a queue worked from a phone is worked with a thumb), the same
 * radius, type and states. The report buttons and the account buttons used to
 * be styled separately, at 36px, and neither had a pressed state.
 *
 * A plain module so the page skeleton, a server file, can read the same
 * measurements.
 */
const buttonVariants = cva(
  [
    "inline-flex min-h-10 min-w-0 flex-none items-center justify-center gap-1.5 rounded-8 border px-3.5",
    "text-11 font-semibold whitespace-nowrap no-underline",
    "transition-[background-color,border-color,color,scale] duration-(--motion-quick)",
    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    "active:not-disabled:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-45",
  ],
  {
    variants: {
      tone: {
        neutral:
          "border-control bg-raised text-dim hover:not-disabled:border-line-strong hover:not-disabled:bg-hover hover:not-disabled:text-fg",
        primary:
          "border-brand/45 bg-brand-wash text-brand-tonal hover:not-disabled:border-brand hover:not-disabled:bg-brand/20 hover:not-disabled:text-fg",
        danger:
          "border-danger/35 bg-transparent text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/12",
        quiet:
          "border-transparent bg-transparent text-muted hover:not-disabled:bg-hover hover:not-disabled:text-fg",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type ConsoleButtonTone = VariantProps<typeof buttonVariants>["tone"];

export function consoleButtonClass({
  tone,
  className,
}: { tone?: ConsoleButtonTone; className?: string } = {}) {
  return cn(buttonVariants({ tone }), className);
}

/** A section of the console: the queue, the accounts, the audit log. */
export const consoleSectionClass =
  "min-w-0 rounded-12 border border-edge bg-panel p-3.5 sm:p-4.5";

/**
 * A text field or note, the settings field's look: inset, the control
 * border, the accent on focus. Textareas grow with their text from the base
 * style, so nothing here fixes a height.
 */
export const consoleFieldClass = cn(
  "w-full min-w-0 rounded-8 border border-control bg-inset px-3 py-2.5 text-13 leading-normal text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-line-strong",
  "focus:border-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  "disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger",
);

/** A label over its field. */
export const consoleLabelClass =
  "flex min-w-0 flex-col gap-1.5 text-11 font-[560] text-dim";

/**
 * An inline link inside a card: plain text on a mouse, a 40px target under a
 * finger, where an 11px word is too small to hit.
 */
export const consoleLinkClass =
  "inline-flex min-w-0 items-center gap-1 rounded-6 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10";

/** A label over a small value: "Motivo", "Ficha". */
export const consoleEyebrowClass =
  "text-10 font-[650] tracking-[0.06em] text-muted uppercase";

/** The empty and waiting states inside a section. */
export const consoleEmptyClass =
  "m-0 grid min-h-24 place-items-center gap-2 rounded-10 border border-dashed border-line-strong p-5 text-center text-11 leading-normal text-muted";

/** The colour a report's state is drawn in, everywhere it is drawn. */
export function reportStatusTone(status: string): StatusPillTone {
  switch (status) {
    case "OPEN":
      return "danger";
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
  "inline-flex min-h-10 min-w-0 items-center gap-2 rounded-8 border border-control bg-raised px-3 text-11 font-semibold text-dim",
  "transition-[background-color,border-color,color] duration-(--motion-quick)",
  "hover:border-line-strong hover:bg-hover hover:text-fg data-popup-open:border-brand data-popup-open:text-fg",
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);
