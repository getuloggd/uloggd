"use client";

import { Select as BaseSelect } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import {
  Children,
  createContext,
  isValidElement,
  useContext,
  useState,
  type ComponentProps,
  type ReactElement,
  type ReactNode,
} from "react";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import {
  popupPositionerClass,
  withPopupScroll,
} from "@/components/ui/popup-bounds";
import { cn } from "@/shared/utils/utils";

/*
 * Every select on the site is one list (2026-10-21, the owner: "deveria ser
 * tudo a mesma cor"). Each caller used to bring its own: the menu's white
 * panel in the workspaces, a grey panel with a grey chosen row and a dark
 * tick from `composer.css` in the forms, and a third from the library's
 * sheet. The skin is here now and a caller adds only its size:
 *
 * - the list is the menu's panel (`menuPanelClass`): the overlay colour,
 *   white in light, the control border, radius and shadow, at least as wide
 *   as its trigger and never taller than 360px or the room it has;
 * - a row is the menu's row (`menuItemClass`), its icon at 14px, its text cut
 *   rather than wrapped, the hover the menu's;
 * - the chosen row is marked by the accent tick at its end and its text in
 *   the full colour, never by a fill.
 *
 * Icons: an option of a fixed set (an order, a visibility, a way to rate)
 * carries its own icon, which says what it is, and the trigger shows the
 * chosen one's (`ValueIcon`). An option that comes from data (a game, a
 * platform, a list) carries none, and its trigger keeps the setting's icon if
 * it has one. `select-skin.test.mts` holds both.
 */
export const selectPopupClass = (className?: string) =>
  menuPanelClass(
    cn("min-w-(--anchor-width) max-h-[min(60dvh,360px)]", className),
  );

export const selectItemClass = (className?: string) =>
  menuItemClass({
    className: cn("data-selected:text-fg [&>svg]:size-3.5", className),
  });

export const selectIndicatorClass = (className?: string) =>
  cn("ml-auto flex-none text-brand-bright", className);

// Base UI takes a className or a function of the state; the wrappers pass
// either on with the skin in front of the caller's classes.
type ClassName<State> =
  string | ((state: State) => string | undefined) | undefined;

function skin<State>(
  base: (className?: string) => string,
  className: ClassName<State>,
): string | ((state: State) => string) {
  return typeof className === "function"
    ? (state: State) => base(className(state))
    : base(className);
}

type RootProps = Record<string, unknown> & {
  children?: ReactNode;
  items?: ComponentProps<typeof BaseSelect.Root>["items"];
  modal?: boolean;
  onValueChange?: (value: string) => void;
};

/** The icons of the options, by value, and the value chosen now. */
const Chosen = createContext<{
  icons: Record<string, ReactNode>;
  value: unknown;
}>({ icons: {}, value: undefined });

function findItemText(node: ReactNode): ReactNode | undefined {
  let label: ReactNode | undefined;

  Children.forEach(node, (child) => {
    if (label !== undefined || !isValidElement(child)) return;

    if (child.type === BaseSelect.ItemText) {
      label = (child.props as { children?: ReactNode }).children;
      return;
    }

    label = findItemText((child.props as { children?: ReactNode }).children);
  });

  return label;
}

function collectItems(
  node: ReactNode,
  labels: Record<string, ReactNode>,
  icons: Record<string, ReactNode>,
) {
  Children.forEach(node, (child) => {
    if (!isValidElement(child)) return;

    const childProps = child.props as {
      children?: ReactNode;
      value?: unknown;
      label?: ReactNode;
      icon?: ReactNode;
    };

    if (child.type === Option && childProps.value != null) {
      labels[String(childProps.value)] = childProps.label;
      if (childProps.icon != null)
        icons[String(childProps.value)] = childProps.icon;
      return;
    }

    if (child.type === Item && childProps.value != null) {
      const label = findItemText(childProps.children);
      if (label !== undefined) labels[String(childProps.value)] = label;
      return;
    }

    collectItems(childProps.children, labels, icons);
  });
}

export function Root({
  children,
  items,
  modal = false,
  onValueChange,
  ...props
}: RootProps) {
  // The value an uncontrolled select was last given, so its trigger can show
  // the chosen option's icon too.
  const [picked, setPicked] = useState<unknown>(props.defaultValue);
  const inferredItems: Record<string, ReactNode> = {};
  const icons: Record<string, ReactNode> = {};
  collectItems(children, inferredItems, icons);
  const resolvedItems =
    items ??
    (Object.keys(inferredItems).length > 0 ? inferredItems : undefined);

  return (
    <Chosen.Provider
      value={{
        icons,
        value: props.value !== undefined ? props.value : picked,
      }}
    >
      <BaseSelect.Root
        {...props}
        items={resolvedItems}
        modal={modal}
        onValueChange={(value) => {
          if (value === null) return;
          setPicked(value);
          onValueChange?.(String(value));
        }}
      >
        {children}
      </BaseSelect.Root>
    </Chosen.Provider>
  );
}

/**
 * The chosen option's icon, for the trigger: drawn where the caller puts it
 * (before the value in a form, before the name in a filter row). `fallback`
 * is the setting's own icon, for a select whose options carry none.
 */
export function ValueIcon({ fallback }: { fallback?: ReactNode }) {
  const { icons, value } = useContext(Chosen);
  const icon = value != null ? icons[String(value)] : undefined;
  return <>{icon ?? fallback ?? null}</>;
}

/** The chosen option's name, cut rather than pushing the chevron out. */
export function Value({
  className,
  ...props
}: ComponentProps<typeof BaseSelect.Value>) {
  return (
    <BaseSelect.Value
      {...props}
      className={skin(
        (extra) => cn("min-w-0 flex-1 truncate text-left", extra),
        className,
      )}
    />
  );
}

/** The chevron at the trigger's end, the site's muted one by default. */
export function Icon({
  className,
  children,
  ...props
}: ComponentProps<typeof BaseSelect.Icon>) {
  return (
    <BaseSelect.Icon
      {...props}
      className={skin((extra) => cn("flex-none text-muted", extra), className)}
    >
      {children ?? <ChevronDown size={14} aria-hidden />}
    </BaseSelect.Icon>
  );
}

export const Portal = BaseSelect.Portal;
export const Viewport = BaseSelect.List;
export const ItemText = BaseSelect.ItemText;
export const Group = BaseSelect.Group;
export const Label = BaseSelect.GroupLabel;
export const Separator = "div";
export const ScrollUpButton = BaseSelect.ScrollUpArrow;
export const ScrollDownButton = BaseSelect.ScrollDownArrow;

/** The tick on the chosen row: the accent, at the row's end. */
export function ItemIndicator({
  className,
  children,
  ...props
}: ComponentProps<typeof BaseSelect.ItemIndicator>) {
  return (
    <BaseSelect.ItemIndicator
      {...props}
      className={skin(selectIndicatorClass, className)}
    >
      {children ?? <Check size={14} aria-hidden />}
    </BaseSelect.ItemIndicator>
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

export function Trigger(props: ChildProps<typeof BaseSelect.Trigger>) {
  return withChild(BaseSelect.Trigger, props);
}

export function Item({
  className,
  ...props
}: ChildProps<typeof BaseSelect.Item>) {
  return withChild(BaseSelect.Item, {
    ...props,
    className: skin(selectItemClass, className),
    // Rows own their look; the legacy control rules leave them alone.
    "data-ui": "",
  } as ChildProps<typeof BaseSelect.Item>);
}

/**
 * One option as every select draws it: its icon (for a fixed set), its name,
 * what the caller adds after it (a count, a region) and the tick. Beside such
 * an addition the tick keeps its place on every row, shown on the chosen one
 * alone, so the additions stand in one column.
 */
export function Option({
  value,
  label,
  icon,
  children,
  ...props
}: Omit<ComponentProps<typeof BaseSelect.Item>, "children" | "value"> & {
  value: string;
  label: ReactNode;
  icon?: ReactNode;
  children?: ReactNode;
}) {
  const trailing = children != null && children !== false;
  return (
    <Item value={value} {...props}>
      {icon}
      <ItemText className="min-w-0 flex-1 truncate">{label}</ItemText>
      {children}
      <ItemIndicator
        keepMounted={trailing}
        className={
          trailing ? "ml-0 invisible data-selected:visible" : undefined
        }
      />
    </Item>
  );
}

export function Content({
  side,
  align,
  sideOffset = 6,
  alignOffset,
  collisionPadding = 12,
  position = "popper",
  className,
  ...props
}: ComponentProps<typeof BaseSelect.Popup> & {
  side?: ComponentProps<typeof BaseSelect.Positioner>["side"];
  align?: ComponentProps<typeof BaseSelect.Positioner>["align"];
  sideOffset?: ComponentProps<typeof BaseSelect.Positioner>["sideOffset"];
  alignOffset?: ComponentProps<typeof BaseSelect.Positioner>["alignOffset"];
  collisionPadding?: number;
  position?: "popper" | "item-aligned";
}) {
  // Beside the trigger (`popper`), as every select on the site asks for.
  // Base UI's own default lays the list over the trigger with the chosen
  // option on it, but only for a mouse and only where it fits (a finger
  // always gets the list beside it), so one select would open in either
  // place depending on how it was opened. It stays as `item-aligned`.
  //
  // The list stays inside the window and scrolls (`popup-bounds.ts`); Base
  // UI scrolls the chosen option into view on opening, and the highlight
  // with the arrows, Home, End and typing.
  return (
    <BaseSelect.Positioner
      className={popupPositionerClass("ui-select-positioner")}
      side={side}
      align={align}
      sideOffset={sideOffset}
      alignOffset={alignOffset}
      collisionPadding={collisionPadding}
      alignItemWithTrigger={position === "item-aligned"}
    >
      <BaseSelect.Popup
        {...props}
        className={withPopupScroll(skin(selectPopupClass, className))}
      />
    </BaseSelect.Positioner>
  );
}
