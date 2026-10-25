import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/utils/utils";

/**
 * Text fields, their labels and the trigger of a select, as class strings,
 * so a Server Component (a route's skeleton) can read the same measurements.
 *
 * Fields drifted by area: 38 to 44px tall, a radius of 8 or 10, type from 12
 * to 14px, a focus ring in the accent or its bright step. This is the one
 * look an area's fields move onto, the sign-in page's, at two heights:
 *
 * - `md`, 40px, in a toolbar or a filter row;
 * - `lg`, 44px, in a form.
 *
 * The fill is `--field-fill`, the inset well in the dark themes and white in
 * light, where the grey well was the look of a disabled control (a disabled
 * field takes the well back, as well as fading). The outline is
 * `border-field`, the 3:1 boundary every field holds in every theme
 * (`control-border-contrast.test.mts` computes it over this fill). Focus is
 * one edge in the bright step, 3:1 in every theme: the border takes it and a
 * 1px outline is drawn just inside the border (`-outline-offset-2`), so the
 * two read as one 2px edge, and a text field keeps it after a click
 * (base.css). Until 2026-10-25 it was the site's 2px ring, 2px outside the
 * border, which beside the accent border read as a second outline around
 * the field. An outline rather than an inset shadow: it is drawn over what
 * a frame holds (the long editor's tabs and bar reach its edges and would
 * cover a shadow), it takes no room, and the danger border of an invalid
 * field stays visible outside it. A textarea grows with its text from the
 * base style, so the height here is a minimum, one line tall, never a fixed
 * box.
 *
 * The weight is stated, not inherited: base.css gives a field `font:
 * inherit`, and a field sits inside its label (`fieldLabelClass`, semibold),
 * so what was typed and the placeholder came out at 600.
 */
const fieldVariants = cva(
  [
    "w-full min-w-0 border border-field bg-(--field-fill) font-normal text-fg outline-none",
    "transition-colors duration-(--motion-quick) placeholder:text-muted hover:border-field-hover",
    "focus:border-brand-bright focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger",
  ],
  {
    variants: {
      size: {
        md: "min-h-10 rounded-8 px-3 py-2 text-13",
        lg: "min-h-11 rounded-10 px-3.5 py-2.5 text-14",
      },
    },
    defaultVariants: { size: "lg" },
  },
);

export type FieldSize = NonNullable<VariantProps<typeof fieldVariants>["size"]>;

export function fieldClass({
  size,
  className,
}: { size?: FieldSize; className?: string } = {}) {
  return cn(fieldVariants({ size }), className);
}

/** A label over its field, the field inside it: "E-mail", "Nome do app". */
export const fieldLabelClass =
  "flex min-w-0 flex-col gap-2 text-12 font-semibold text-dim";

/**
 * The trigger of a select (Base UI's `Select.Trigger`), drawn as a field:
 * the same fill, outline and focus edge, at the same two heights. Its edge
 * is the outline alone, 2px over the border and inside it, since the
 * trigger is a button: base.css hides an outline after a click, which it
 * would not do for a border, and focus comes back to the trigger when a
 * choice is made with the pointer. What it chooses
 * is named inside it, before the value (`selectTriggerLabelClass`), so a row
 * of them reads on a phone without a label above each. Each size states its
 * weight for the same reason as the field: a trigger is a button, which
 * takes its label's weight otherwise. The form's size reads as the field
 * beside it. The chosen option's icon (`Select.ValueIcon`) is muted, as the
 * chevron is, so the words carry the choice.
 */
const selectTriggerVariants = cva(
  [
    "inline-flex min-w-0 cursor-pointer items-center gap-2 border border-field bg-(--field-fill) text-fg [&>svg]:flex-none [&>svg]:text-muted",
    "transition-[background-color,border-color,color] duration-(--motion-quick)",
    "hover:border-field-hover hover:bg-hover data-popup-open:border-brand-bright",
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
    "disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60 aria-invalid:border-danger",
  ],
  {
    variants: {
      size: {
        md: "min-h-10 rounded-8 px-3 text-12 font-[580]",
        lg: "min-h-11 rounded-10 px-3.5 text-14 font-normal",
      },
    },
    defaultVariants: { size: "md" },
  },
);

export function selectTriggerClass({
  size,
  className,
}: { size?: FieldSize; className?: string } = {}) {
  return cn(selectTriggerVariants({ size }), className);
}

/** What a select chooses, written inside its trigger: "Ordem:", "Jogo:". */
export const selectTriggerLabelClass =
  "flex-none text-11 font-medium text-muted";
