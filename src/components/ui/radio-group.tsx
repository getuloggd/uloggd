"use client";

import { Radio as BaseRadio } from "@base-ui/react/radio";
import { RadioGroup as BaseRadioGroup } from "@base-ui/react/radio-group";
import type { ComponentProps } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * A radio item has no look of its own: each group draws its options (a row
 * with `ChoiceDot`, a segment, a pill), on the item itself or on a box inside
 * it. It is a span, so it is told it is a control: without the cursor and
 * `select-none` it takes the text caret and its label selects on a drag.
 * These are utilities, so a caller's classes win over them; `ui-radio-group`,
 * `ui-radio-item` and `ui-radio-indicator` are hooks only.
 */
export const radioItemClass =
  "relative cursor-pointer select-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-disabled:cursor-not-allowed data-disabled:opacity-50";

/** Kept in the tree for Base UI's state, never drawn. */
const radioIndicatorClass = "pointer-events-none absolute size-px opacity-0";

export function RadioGroup<Value>({
  className,
  ...props
}: ComponentProps<typeof BaseRadioGroup<Value>>) {
  return (
    <BaseRadioGroup<Value>
      className={cn("ui-radio-group min-w-0", className)}
      {...props}
    />
  );
}

export function RadioGroupItem<Value>({
  className,
  children,
  ...props
}: ComponentProps<typeof BaseRadio.Root<Value>>) {
  return (
    <BaseRadio.Root<Value>
      data-ui
      className={cn("ui-radio-item", radioItemClass, className)}
      {...props}
    >
      {children}
      <BaseRadio.Indicator
        className={cn("ui-radio-indicator", radioIndicatorClass)}
        keepMounted
      />
    </BaseRadio.Root>
  );
}
