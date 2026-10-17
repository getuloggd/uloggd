"use client";

import { Toggle as BaseToggle } from "@base-ui/react/toggle";
import type { ComponentProps } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * A button that stays pressed. At rest it is a quiet outline, as a button
 * with a label may be; pressed, it takes the accent's wash and an edge in the
 * bright step, which holds 3:1 on every surface in every theme, so being on
 * is not left to a faint tint (`choice-controls.test.mts`). The caller sets
 * the size and the type; `ui-toggle` is a hook only.
 */
export const toggleClass =
  "cursor-pointer rounded-8 border border-edge bg-transparent text-muted transition-[background-color,border-color,color] duration-(--motion-quick) ease-(--ease-out) hover:not-disabled:not-data-pressed:border-line-strong hover:not-disabled:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 data-pressed:border-brand-bright data-pressed:bg-brand-wash data-pressed:text-brand-tonal";

export function Toggle({
  className,
  ...props
}: ComponentProps<typeof BaseToggle>) {
  return (
    <BaseToggle
      data-ui
      className={cn("ui-toggle", toggleClass, className)}
      {...props}
    />
  );
}
