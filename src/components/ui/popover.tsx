"use client";

import { Popover as BasePopover } from "@base-ui/react/popover";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import {
  popupPositionerClass,
  withPopupScroll,
} from "@/components/ui/popup-bounds";

/**
 * A small surface opened from a control, for things a menu cannot hold.
 *
 * The dropdown wrapper is a menu: its children are menu items, and a screen
 * reader is told so. A swatch grid and a set of modes is not a menu, and
 * putting it in one is how a control ends up announcing "menu item" about a
 * colour. This is the same wrapper shape, over Base UI's popover.
 */
export const Root = BasePopover.Root;
export const Portal = BasePopover.Portal;
export const Title = BasePopover.Title;
export const Description = BasePopover.Description;
export const Close = BasePopover.Close;

type ChildProps<T extends React.ElementType> = ComponentProps<T> & {
  asChild?: boolean;
  children?: ReactNode;
};

function withChild<T extends React.ElementType>(
  Component: T,
  { asChild, children, ...props }: ChildProps<T>,
) {
  const child = asChild && children ? (children as ReactElement) : undefined;
  const Primitive = Component as React.ElementType;
  return (
    <Primitive {...props} {...(child ? { render: child } : {})}>
      {child ? undefined : children}
    </Primitive>
  );
}

export function Trigger(props: ChildProps<typeof BasePopover.Trigger>) {
  return withChild(BasePopover.Trigger, props);
}

export function Content({
  side,
  align,
  sideOffset = 8,
  collisionPadding = 12,
  anchor,
  className,
  ...props
}: ComponentProps<typeof BasePopover.Popup> & {
  side?: ComponentProps<typeof BasePopover.Positioner>["side"];
  align?: ComponentProps<typeof BasePopover.Positioner>["align"];
  sideOffset?: number;
  collisionPadding?: number;
  /**
   * What it is drawn against when that is not its trigger: the `@` being
   * typed in an editor (a virtual element), or a toolbar button for a form
   * opened from a menu.
   */
  anchor?: ComponentProps<typeof BasePopover.Positioner>["anchor"];
}) {
  // Inside the window, scrolling what does not fit, as a menu does
  // (`popup-bounds.ts`).
  return (
    <BasePopover.Positioner
      className={popupPositionerClass("ui-popover-positioner")}
      side={side}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      anchor={anchor}
    >
      <BasePopover.Popup {...props} className={withPopupScroll(className)} />
    </BasePopover.Positioner>
  );
}
