"use client";

import { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
import { Check } from "lucide-react";
import type { ComponentProps } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * The box. Empty, it is a field: the field's fill (`--field-fill`, the inset
 * well in the dark themes and white in light) inside the 3:1 outline. In
 * light the grey well is the look of a disabled control, and an enabled box
 * beside the white text fields (the search filters') read as switched off;
 * a disabled one takes the well back, as a disabled field does. Ticked, it
 * is the accent edged in the bright step, which holds 3:1 where the accent
 * alone does not (gray's lighter surfaces), with a white tick
 * (`choice-controls.test.mts`).
 *
 * Hovered, it answers ticked or not: empty, the outline takes the field's
 * hover step; ticked, the accent its bright step, as the switch does. And it
 * answers from the label around it, since the label's whole row is what
 * ticks it ("Guardei os códigos", the line before deleting the account):
 * only the empty box hovered, and only under the pointer on the box itself
 * (2026-10-21). That one reads its hover the way `hover:` does, only where
 * the device can hover, so a tap does not leave a box looking hovered.
 */
export const checkboxClass =
  "grid size-4.5 flex-none cursor-pointer place-items-center rounded-5 border border-field bg-(--field-fill) p-0 text-transparent transition-[background-color,border-color,color] duration-(--motion-quick) ease-(--ease-out) hover:not-data-checked:not-data-disabled:border-field-hover hover:data-checked:not-data-disabled:bg-brand-bright [@media(hover:hover)]:in-[label:hover]:not-data-checked:not-data-disabled:border-field-hover [@media(hover:hover)]:in-[label:hover]:data-checked:not-data-disabled:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-checked:border-brand-bright data-checked:bg-brand data-checked:text-white data-disabled:cursor-not-allowed data-disabled:opacity-50 data-disabled:not-data-checked:bg-inset";

/** The tick, which grows in when the box is ticked. */
export const checkboxIndicatorClass =
  "grid scale-[0.68] place-items-center opacity-0 transition-[opacity,scale] duration-(--motion-quick) ease-(--ease-out) data-checked:scale-100 data-checked:opacity-100";

/**
 * Base UI's checkbox, drawn by the classes above. `ui-checkbox` and
 * `ui-checkbox-indicator` are hooks only, for the specs.
 */
export function Checkbox({
  className,
  ...props
}: ComponentProps<typeof BaseCheckbox.Root>) {
  return (
    <BaseCheckbox.Root
      data-ui
      className={cn("ui-checkbox", checkboxClass, className)}
      {...props}
    >
      <BaseCheckbox.Indicator
        className={cn("ui-checkbox-indicator", checkboxIndicatorClass)}
        keepMounted
      >
        <Check size={12} strokeWidth={3} />
      </BaseCheckbox.Indicator>
    </BaseCheckbox.Root>
  );
}
