"use client";

import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

export type FilterOption = {
  value: string;
  label: string;
  /**
   * Drawn beside the label. Every option in every select here carries one, so
   * a menu does not read as half-finished: some had icons and others did not,
   * which looks like a mistake even when each is individually fine.
   */
  icon?: ReactNode;
};

/**
 * A dropdown in a workspace's filter row: an icon, what it filters
 * ("Jogo:"), the current choice and a menu drawn like every other menu on
 * the site.
 *
 * The name stays on a phone. It used to be hidden there to save room, which
 * left "Todos" and "Mais recentes" told apart by their icons alone; two to a
 * row, the current choice is cut with an ellipsis before the name goes.
 */
export function FilterSelect({
  icon,
  label,
  value,
  options,
  onChange,
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger
        aria-label={label}
        data-ui
        className={cn(
          "inline-flex min-h-10 min-w-0 flex-[1_1_10rem] items-center gap-1.75 rounded-8 border border-field bg-raised px-2.5 text-11 font-[580] text-dim md:flex-none [&>svg]:flex-none",
          "transition-[background-color,border-color,color] duration-(--motion-quick)",
          "hover:border-field-hover hover:bg-hover hover:text-fg data-popup-open:border-brand data-popup-open:text-fg",
          "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
        )}
      >
        {icon}
        <span className="flex-none text-10 text-muted">{label}:</span>
        <span className="min-w-0 truncate text-fg md:max-w-47.5">
          <Select.Value />
        </span>
        <Select.Icon className="ml-auto flex-none text-muted md:ml-0.5">
          <ChevronDown size={13} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className={menuPanelClass(
            "max-h-[min(60dvh,360px)] min-w-(--anchor-width) overflow-y-auto",
          )}
          position="popper"
          sideOffset={6}
          collisionPadding={12}
        >
          <Select.Viewport>
            {options.map((option) => (
              <Select.Item
                key={option.value}
                value={option.value}
                className={menuItemClass({
                  className: "data-selected:text-fg [&_svg]:flex-none",
                })}
              >
                {option.icon}
                <Select.ItemText className="min-w-0 truncate">
                  {option.label}
                </Select.ItemText>
                <Select.ItemIndicator className="ml-auto text-brand-bright">
                  <Check size={13} aria-hidden />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
