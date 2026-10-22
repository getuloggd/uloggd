"use client";

import { forwardRef, type ButtonHTMLAttributes, type MouseEvent } from "react";
import { cn } from "@/shared/utils/utils";

type SwitchProps = Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "aria-checked" | "onChange" | "role"
> & {
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
};

/**
 * The track. Off, it is the inset well inside the 3:1 outline every field
 * draws, in light too, where a checkbox and a text field are white: a grey
 * track is what an off switch looks like everywhere, and the muted thumb
 * holds 3:1 on it. On, it is the accent edged in the bright step: the accent
 * alone is under 3:1 on gray's lighter surfaces, and the edge holds it on
 * every surface in every theme (`choice-controls.test.mts`).
 *
 * Hovered, it answers in both states: off, the outline takes the field's
 * hover step; on, the accent takes its bright step, as the primary button
 * does. A switch that was on had no hover at all (2026-10-21).
 */
export const switchClass =
  "relative inline-flex h-5.5 w-10 flex-none cursor-pointer appearance-none items-center justify-start rounded-full border border-field bg-inset p-0.5 transition-[background-color,border-color] duration-(--motion-quick) ease-(--ease-out) hover:not-data-checked:not-disabled:border-field-hover hover:data-checked:not-disabled:bg-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-50 data-checked:border-brand-bright data-checked:bg-brand";

/**
 * The thumb: the muted text colour while off, which reads on the well in
 * every theme (a white thumb on the light theme's pale track all but
 * vanished), and white on the accent while on, 18px along.
 */
export const switchThumbClass =
  "block size-4 flex-none rounded-full bg-muted transition-[translate,background-color] duration-(--motion-quick) ease-(--ease-out)";
export const switchThumbOnClass = "translate-x-4.5 bg-white";

/**
 * A small shadcn-style switch kept intentionally native: a button with the
 * switch ARIA contract has no hidden form control that can inherit unrelated
 * input sizing from a parent form or modal. `ui-switch` and `ui-switch-thumb`
 * are hooks only; the look is the classes above.
 */
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(
  function Switch(
    { checked, className, disabled, onClick, onCheckedChange, type, ...props },
    ref,
  ) {
    function toggle(event: MouseEvent<HTMLButtonElement>) {
      onClick?.(event);
      if (!event.defaultPrevented && !disabled) onCheckedChange?.(!checked);
    }

    return (
      <button
        data-ui
        {...props}
        ref={ref}
        type={type ?? "button"}
        role="switch"
        aria-checked={checked}
        data-checked={checked || undefined}
        data-disabled={disabled || undefined}
        disabled={disabled}
        className={cn("ui-switch", switchClass, className)}
        onClick={toggle}
      >
        <span
          className={cn(
            "ui-switch-thumb",
            switchThumbClass,
            checked && switchThumbOnClass,
          )}
          aria-hidden
        />
      </button>
    );
  },
);
