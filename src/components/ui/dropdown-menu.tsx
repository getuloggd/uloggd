"use client";

import { Menu as BaseMenu } from "@base-ui/react/menu";
import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { cn } from "@/shared/utils/utils";
import { eyebrowClass } from "@/components/ui/eyebrow";
import {
  popupPositionerClass,
  popupScrollClass,
} from "@/components/ui/popup-bounds";

/*
 * Every menu on the site is one panel and one kind of row. They were nine
 * stylesheet blocks with radii from 8 to 11px, three shadows, three entrance
 * animations and rows from 32 to 40px; they are the same panel now, and a
 * caller's className adjusts it (a wider panel, a grid row) through cn().
 *
 * Rows are at least 44px on a touch screen: the game card's quick menu had
 * 32px rows, small for a finger.
 */
export const menuPanelClass = (className?: string) =>
  cn(
    "z-(--layer-popover) min-w-47.5 max-w-[calc(100vw-24px)] rounded-10 border border-control bg-overlay p-1.25 text-fg outline-0",
    "shadow-[0_16px_42px_var(--overlay-shadow)] origin-(--transform-origin)",
    "animate-popover-in data-closed:animate-popover-out",
    className,
  );

const menuItemVariants = cva(
  [
    "flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-6 px-2.25 text-left",
    "text-11 font-medium text-dim no-underline outline-0 select-none",
    "data-highlighted:bg-hover data-highlighted:text-fg",
    "data-disabled:cursor-not-allowed data-disabled:opacity-60",
    "pointer-coarse:min-h-11 [&>svg]:flex-none",
    // A trailing icon (a chevron to a submenu, the tick on the current one)
    // sits at the end of the row.
    "[&>svg:last-child:not(:first-child)]:ml-auto",
  ],
  {
    variants: {
      tone: {
        default: "",
        danger:
          "text-danger data-highlighted:bg-danger/14 data-highlighted:text-danger",
        muted: "text-muted",
      },
    },
    defaultVariants: { tone: "default" },
  },
);

export type MenuItemTone = VariantProps<typeof menuItemVariants>["tone"];

export const menuItemClass = ({
  tone,
  className,
}: { tone?: MenuItemTone; className?: string } = {}) =>
  cn(menuItemVariants({ tone }), className);

/** Edge to edge across the panel's padding, like every divider in a panel. */
export const menuSeparatorClass = (className?: string) =>
  cn("-mx-1.25 my-1 h-px bg-line", className);

/** A menu's title: the site's small label, in the panel's padding. */
export const menuLabelClass = (className?: string) =>
  cn("px-2.25 pt-1.5 pb-1.5", eyebrowClass, className);

// Base UI takes a className or a function of the state; ours take strings.
type ClassName = string | ((state: never) => string) | undefined;
function merge(base: (className?: string) => string, className: ClassName) {
  return typeof className === "function"
    ? (state: never) => base(className(state))
    : base(className);
}

export const Root = BaseMenu.Root;
export const Portal = BaseMenu.Portal;
export const Group = BaseMenu.Group;
export function Separator({
  className,
  ...props
}: ComponentProps<typeof BaseMenu.Separator>) {
  return (
    <BaseMenu.Separator
      className={merge(menuSeparatorClass, className as ClassName) as never}
      {...props}
    />
  );
}
export const RadioGroup = BaseMenu.RadioGroup;
export const ItemIndicator = BaseMenu.CheckboxItemIndicator;
export const Arrow = BaseMenu.Arrow;
export const Sub = BaseMenu.SubmenuRoot;

/**
 * The previous menu API allowed a presentation label directly inside Content.
 * Base UI's GroupLabel is stricter and throws outside Group, while these labels
 * do not label a grouped set. Keep their existing semantics without inventing
 * an unnecessary group around the rest of the menu.
 */
export function Label({ className, ...props }: ComponentProps<"div">) {
  return (
    <div role="presentation" className={menuLabelClass(className)} {...props} />
  );
}

type ChildProps<T extends React.ElementType> = ComponentProps<T> & {
  asChild?: boolean;
  children?: ReactNode;
};

function withChild<T extends React.ElementType>(
  Component: T,
  { asChild, children, ...props }: ChildProps<T>,
) {
  const render = asChild && children ? (children as ReactElement) : undefined;
  const Primitive = Component as React.ElementType;
  return (
    <Primitive {...props} render={render}>
      {render ? undefined : children}
    </Primitive>
  );
}

export function Trigger(props: ChildProps<typeof BaseMenu.Trigger>) {
  return withChild(BaseMenu.Trigger, props);
}

const itemClass = (tone: MenuItemTone, className: unknown) =>
  merge(
    (extra) => menuItemClass({ tone, className: extra }),
    className as ClassName,
  ) as never;

export function Item({
  onSelect,
  tone,
  className,
  ...props
}: Omit<ChildProps<typeof BaseMenu.Item>, "onSelect"> & {
  onSelect?: ComponentProps<typeof BaseMenu.Item>["onClick"];
  tone?: MenuItemTone;
}) {
  return withChild(BaseMenu.Item, {
    ...props,
    className: itemClass(tone, className),
    // Menu rows own their look; the legacy control rules leave them alone.
    "data-ui": "",
    onClick: onSelect ?? props.onClick,
  } as ChildProps<typeof BaseMenu.Item>);
}

export function CheckboxItem({
  onSelect,
  tone,
  className,
  ...props
}: Omit<ChildProps<typeof BaseMenu.CheckboxItem>, "onSelect"> & {
  onSelect?: ComponentProps<typeof BaseMenu.CheckboxItem>["onClick"];
  tone?: MenuItemTone;
}) {
  return withChild(BaseMenu.CheckboxItem, {
    ...props,
    className: itemClass(tone, className),
    "data-ui": "",
    onClick: onSelect ?? props.onClick,
  } as ChildProps<typeof BaseMenu.CheckboxItem>);
}

export function RadioItem({
  tone,
  className,
  ...props
}: ChildProps<typeof BaseMenu.RadioItem> & { tone?: MenuItemTone }) {
  return withChild(BaseMenu.RadioItem, {
    ...props,
    className: itemClass(tone, className),
    "data-ui": "",
  } as ChildProps<typeof BaseMenu.RadioItem>);
}

export function SubTrigger({
  tone,
  className,
  ...props
}: ChildProps<typeof BaseMenu.SubmenuTrigger> & { tone?: MenuItemTone }) {
  return withChild(BaseMenu.SubmenuTrigger, {
    ...props,
    className: itemClass(tone, className),
    "data-ui": "",
  } as ChildProps<typeof BaseMenu.SubmenuTrigger>);
}

export const SubContent = Content;

export function Content({
  side,
  align,
  sideOffset,
  alignOffset,
  collisionPadding,
  ...props
}: ComponentProps<typeof BaseMenu.Popup> & {
  side?: ComponentProps<typeof BaseMenu.Positioner>["side"];
  align?: ComponentProps<typeof BaseMenu.Positioner>["align"];
  sideOffset?: ComponentProps<typeof BaseMenu.Positioner>["sideOffset"];
  alignOffset?: ComponentProps<typeof BaseMenu.Positioner>["alignOffset"];
  collisionPadding?: ComponentProps<
    typeof BaseMenu.Positioner
  >["collisionPadding"];
}) {
  return (
    <BaseMenu.Positioner
      className={popupPositionerClass("z-(--layer-popover)")}
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      collisionPadding={collisionPadding}
    >
      {/* Inside the window, scrolling what does not fit (`popup-bounds.ts`). */}
      <BaseMenu.Popup
        {...props}
        className={
          merge(
            (extra) => menuPanelClass(popupScrollClass(extra)),
            props.className as ClassName,
          ) as never
        }
      />
    </BaseMenu.Positioner>
  );
}
