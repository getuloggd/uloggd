import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { IconTile } from "@/components/shared/page-sections";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The pieces the account and security tabs share beside `SettingsCard`: the
 * short "fact" card of the General tab, the text field, the list skeleton,
 * the notice and the icon button. Utilities on the tokens, like the card.
 */

/**
 * Escape in a row that is asking something (clear? remove? what name?): the
 * row's own cancel answer, from whichever of its controls has focus. The
 * caller runs the cancel button's own handler, so focus lands where that
 * button sends it. Escape while an input method is composing a word (typing
 * a passkey's name in Japanese, say) only ends the composition. Safari sends
 * the keydown that ends a composition with `isComposing` already false and
 * the key code 229 that input methods use, so that counts as composing too.
 */
export function cancelsRow(event: React.KeyboardEvent) {
  if (
    event.key !== "Escape" ||
    event.nativeEvent.isComposing ||
    event.nativeEvent.keyCode === 229
  )
    return false;
  event.preventDefault();
  return true;
}

const factToneTile = {
  default: "",
  success: "border-success/25 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
} as const;

/**
 * One fact about the account: what it is (a small heading in capitals), the
 * value, a line about it, and at most one action. The General tab is four of
 * these, so they share one shape and one height, and "Como você entra" reads
 * like the others instead of as a different kind of card.
 */
export function SettingsFactCard({
  id,
  icon,
  label,
  tone = "default",
  action,
  children,
  className,
}: {
  /** The heading's id, which is also the card's address in the search. */
  id: string;
  icon: LucideIcon;
  label: ReactNode;
  tone?: keyof typeof factToneTile;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-12 border border-edge bg-panel p-4 sm:flex-row sm:items-start sm:gap-3.5 sm:p-5",
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-start gap-3.5">
        <IconTile icon={icon} className={factToneTile[tone]} />
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <h2
            id={id}
            className="m-0 text-10 font-[650] tracking-[0.07em] text-muted uppercase"
          >
            {label}
          </h2>
          {children}
        </div>
      </div>
      {action}
    </section>
  );
}

/** The value line of a fact card. Breaks a long @handle instead of overflowing. */
export const factValueClass = "m-0 text-14 font-[620] wrap-anywhere text-fg";

/** The sentence under a fact card's value. */
export const factNoteClass =
  "m-0 text-11 leading-normal text-pretty text-muted";

/**
 * Every text field in these cards and their dialogs. The ring is the same
 * 2px brand outline the other settings inputs draw, so focus looks the same
 * everywhere. A text field keeps it after a click too (base.css), and it is
 * the cue that counts: next to the 3:1 outline the accent edge alone is
 * hard to tell from rest.
 */
export const settingsInputClass = cn(
  "h-11 w-full min-w-0 rounded-8 border border-field bg-inset px-3 text-13 text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover",
  "focus:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  "disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-danger",
);

/** A code typed digit by digit: centred, spaced, in figures of one width. */
export const settingsCodeInputClass = cn(
  settingsInputClass,
  "text-center text-17 tracking-[0.18em] tabular-nums",
);

export const settingsLabelClass =
  "flex min-w-0 flex-col gap-1.5 text-11 font-[560] text-dim";

const noticeVariants = cva(
  "m-0 flex items-start gap-2 rounded-9 border px-3 py-2.5 text-11 leading-normal text-pretty [&>svg]:mt-px [&>svg]:flex-none",
  {
    variants: {
      tone: {
        neutral: "border-edge bg-inset text-dim",
        success: "border-success/30 bg-success/5 text-success",
        warning: "border-warning/30 bg-warning/5 text-warning",
        danger: "border-danger/30 bg-danger/5 text-danger",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

/** A boxed line inside a card: a heads-up, a result, a failure. */
export function settingsNoticeClass({
  tone,
  className,
}: VariantProps<typeof noticeVariants> & { className?: string } = {}) {
  return cn(noticeVariants({ tone }), className);
}

const iconButtonVariants = cva(
  [
    "grid size-10 flex-none place-items-center rounded-8 border border-transparent pointer-coarse:size-11",
    "transition-[background-color,border-color,color] duration-(--motion-quick)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-not-allowed disabled:opacity-45",
  ],
  {
    variants: {
      tone: {
        neutral:
          "text-muted hover:not-disabled:bg-hover hover:not-disabled:text-fg",
        danger: "text-danger hover:not-disabled:bg-danger/10",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

/** A square button holding only an icon: 40px, 44px on a touch screen. */
export function settingsIconButtonClass({
  tone,
  className,
}: VariantProps<typeof iconButtonVariants> & { className?: string } = {}) {
  return cn(iconButtonVariants({ tone }), className);
}

/**
 * Rows standing in for a list that is still loading, shaped like the rows it
 * will hold so the card does not grow in steps. Announced once, in words,
 * rather than as a spinner with no name.
 */
export function SettingsListSkeleton({
  lang,
  rows = 1,
  className,
}: {
  lang: UiLang;
  rows?: number;
  className?: string;
}) {
  return (
    <div role="status" className={cn("flex flex-col gap-1.5", className)}>
      <span className="sr-only">{uiText(lang).loading}</span>
      {Array.from({ length: rows }, (_, index) => (
        <span
          key={index}
          aria-hidden
          className="flex min-h-14 items-center gap-3 rounded-9 border border-edge bg-raised px-3.5 py-2.5"
        >
          <span className="skeleton-block size-5 flex-none rounded-6" />
          <span className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="skeleton-block h-3 w-[38%] max-w-40" />
            <span className="skeleton-block h-2.5 w-[60%] max-w-60" />
          </span>
        </span>
      ))}
    </div>
  );
}

/** "1 sessão ativa", "3 sessões ativas": the count with the right noun. */
export function countLabel(
  lang: UiLang,
  count: number,
  one: [pt: string, en: string, es: string],
  other: [pt: string, en: string, es: string],
) {
  const words = count === 1 ? one : other;
  return `${count} ${tri(lang, ...words)}`;
}
