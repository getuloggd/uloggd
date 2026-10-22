import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/utils/utils";

/**
 * The site's buttons, as class strings, so a link, a button and a Base UI
 * trigger can all wear them and a Server Component can call them.
 *
 * Nine areas had drawn their own: heights of 36, 40 and 44px, radii of 8, 9
 * and 10, type from 11 to 14px, a neutral hover that went to the accent in
 * Settings and to the strong line everywhere else, and a danger that was a
 * tinted fill in some places and an outline in others. The sizes here are
 * measured from what they had in common:
 *
 * - `sm`, 32px, for dense rows (the console's), 40px under a finger;
 * - `md`, 40px, for the controls of a card, a panel or a toolbar;
 * - `lg`, 44px, for a dialog's answers, a form's submit and a page's call to
 *   action.
 *
 * Tones say how loud the action may be: `primary` for the one action a view
 * exists for, `neutral` for everything ordinary, `quiet` for the partner of a
 * pair (Cancelar beside Confirmar) and what only adjusts the view, `danger`
 * for what takes something away, a tinted fill.
 *
 * The neutral hover takes the edge to the dim text colour, as the comment
 * button's does (`reaction-classes.ts`), with the hover fill. It went to
 * `border-line-strong`, which is the very colour of `--control-border` in
 * every theme, so only the fill moved, one step that all but vanished in the
 * dark themes (#1c1a20 to #222027): "nem todos os botões têm hover"
 * (2026-10-21). The field outline is not used for it, since that edge means
 * a field (`control-border-contrast.test.mts`).
 *
 * The moderation console keeps its danger as an outline
 * (`consoleButtonClass`), since there the removal is one of several
 * decisions and must never be the loudest.
 *
 * Each area's own name (`settingsButtonClass`, `consoleButtonClass`,
 * `dialogActionClass`, `portalPrimary`, `primaryActionClass` and the rest) is
 * now a call into this, so they cannot drift apart again.
 *
 * A label stays on one line wherever the button sits in a row (it does not
 * shrink), and wraps, centred, only where a narrow column holds it full
 * width: a long Spanish label cut off past a phone's edge would push the
 * page sideways.
 */
const buttonVariants = cva(
  [
    "inline-flex flex-none cursor-pointer items-center justify-center gap-1.5 border",
    "text-center font-semibold no-underline",
    "transition-[background-color,border-color,color,scale] duration-(--motion-quick)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2",
    "active:not-disabled:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50",
  ],
  {
    variants: {
      tone: {
        primary:
          "border-brand bg-brand text-white hover:not-disabled:border-brand-bright hover:not-disabled:bg-brand-bright hover:text-white focus-visible:text-white focus-visible:outline-brand-bright",
        neutral:
          "border-control bg-raised text-fg hover:not-disabled:border-dim hover:not-disabled:bg-hover hover:text-fg focus-visible:outline-brand-bright",
        quiet:
          "border-transparent bg-transparent text-dim hover:not-disabled:bg-hover hover:not-disabled:text-fg focus-visible:outline-brand-bright",
        danger:
          "border-danger/40 bg-danger/10 text-danger hover:not-disabled:border-danger hover:not-disabled:bg-danger/20 hover:text-danger focus-visible:outline-danger",
      },
      size: {
        sm: "min-h-8 rounded-8 px-2.5 text-11 pointer-coarse:min-h-10",
        md: "min-h-10 rounded-8 px-3.5 text-12",
        lg: "min-h-11 gap-2 rounded-10 px-4 text-13",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

export type ButtonTone = NonNullable<
  VariantProps<typeof buttonVariants>["tone"]
>;
export type ButtonSize = NonNullable<
  VariantProps<typeof buttonVariants>["size"]
>;

export function buttonClass({
  tone,
  size,
  className,
}: { tone?: ButtonTone; size?: ButtonSize; className?: string } = {}) {
  return cn(buttonVariants({ tone, size }), className);
}

/**
 * A square button holding only an icon, at the labelled button's heights:
 * `sm` 32px, `md` 40px, `lg` 44px. An icon alone is a smaller target than a
 * word, so under a finger `sm` grows to 40px and `md` to 44px. Its label is
 * the `aria-label`, and a `Tooltip` says it to a pointer.
 */
const iconButtonVariants = cva(
  [
    "grid flex-none cursor-pointer place-items-center rounded-8 border border-transparent",
    "transition-[background-color,border-color,color] duration-(--motion-quick)",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2",
    "disabled:cursor-not-allowed disabled:opacity-50",
  ],
  {
    variants: {
      tone: {
        neutral:
          "text-muted hover:not-disabled:bg-hover hover:not-disabled:text-fg focus-visible:outline-brand-bright",
        danger:
          "text-danger hover:not-disabled:bg-danger/10 hover:not-disabled:text-danger focus-visible:outline-danger",
      },
      size: {
        sm: "size-8 pointer-coarse:size-10",
        md: "size-10 pointer-coarse:size-11",
        lg: "size-11 rounded-10",
      },
    },
    defaultVariants: { tone: "neutral", size: "md" },
  },
);

export type IconButtonTone = NonNullable<
  VariantProps<typeof iconButtonVariants>["tone"]
>;

export function iconButtonClass({
  tone,
  size,
  className,
}: {
  tone?: IconButtonTone;
  size?: ButtonSize;
  className?: string;
} = {}) {
  return cn(iconButtonVariants({ tone, size }), className);
}
