"use client";

import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * Hover/focus hint for icon-only controls, replacing the native `title`
 * attribute, which cannot be styled, takes about a second to appear, and is
 * skipped by several screen readers.
 *
 * The trigger keeps an `aria-label` of its own for assistive tech, so the
 * tooltip itself is purely visual (`aria-hidden` content) and never becomes
 * the only way to know what a control does.
 *
 * `className` goes on the positioner, for a control that is icon-only at
 * some widths alone: a comment's "Responder" shows its word from 700px, and
 * a hint repeating a word on screen is noise (`min-[700px]:hidden`).
 *
 * `container` is where the hint is drawn instead of the body: an element in
 * full screen shows only what is inside it, so a player's controls hand it
 * their frame while it fills the screen.
 */
export function Tooltip({
  label,
  children,
  side = "top",
  sideOffset = 6,
  className,
  container,
}: {
  label: ReactNode;
  children: ReactElement;
  side?: "top" | "right" | "bottom" | "left";
  sideOffset?: number;
  className?: string;
  container?: HTMLElement | null;
}) {
  if (!label) return children;
  return (
    <BaseTooltip.Root>
      <BaseTooltip.Trigger render={children} />
      <BaseTooltip.Portal container={container ?? undefined}>
        <BaseTooltip.Positioner
          className={cn("app-tooltip-positioner", className)}
          side={side}
          sideOffset={sideOffset}
          collisionPadding={8}
        >
          <BaseTooltip.Popup className="app-tooltip">
            {label}
            <BaseTooltip.Arrow className="app-tooltip-arrow" />
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
  );
}

export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={350} closeDelay={0} timeout={300}>
      {children}
    </BaseTooltip.Provider>
  );
}
