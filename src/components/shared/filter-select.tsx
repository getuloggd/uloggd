"use client";

import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import {
  selectTriggerClass,
  selectTriggerLabelClass,
} from "@/components/ui/field";
import { tabCountClass } from "@/components/ui/tabs";
import { cn } from "@/shared/utils/utils";
import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export type FilterOption = {
  value: string;
  label: string;
  /**
   * Drawn beside the label. Every option in every select here carries one, so
   * a menu does not read as half-finished: some had icons and others did not,
   * which looks like a mistake even when each is individually fine.
   */
  icon?: ReactNode;
  /**
   * How many there are of it, already written in the reader's language
   * ("1.204"). The menu draws it as the site's count badge at the row's end,
   * outside the option's text, so the trigger shows the chosen name alone and
   * the number reads as a tab's or a search chip's does, not as "(10)" in the
   * name.
   */
  count?: string;
};

/**
 * A dropdown in a workspace's filter row: an icon, what it filters
 * ("Jogo:"), the current choice and a menu drawn like every other menu on
 * the site.
 *
 * The name stays on a phone. It used to be hidden there to save room, which
 * left "Todos" and "Mais recentes" told apart by their icons alone.
 *
 * In a wrapping row each trigger starts at its own content's width and grows
 * into what is left, so a row holds the selects that fit whole and the next
 * one wraps. Two used to share a phone's row at a fixed basis, each cutting
 * its choice ("Mais rec..."). Only a choice wider than a whole row (a long
 * game's name) is cut, and from 621px a choice stops at 190px, so a row's
 * selects still sit side by side. `className` sizes one for its row, such as
 * a row of its own on a phone.
 *
 * The trigger is the shared select trigger at the toolbar's height
 * (`selectTriggerClass`), the name inside it, as every filter row draws it.
 */
export function FilterSelect({
  icon,
  label,
  value,
  options,
  onChange,
  className,
}: {
  icon?: ReactNode;
  label: string;
  value: string;
  options: FilterOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      <Select.Trigger
        aria-label={label}
        data-ui
        className={selectTriggerClass({
          className: cn("flex-auto md:flex-none [&>svg]:text-muted", className),
        })}
      >
        {icon}
        <span className={selectTriggerLabelClass}>{label}:</span>
        <span className="min-w-0 truncate sm:max-w-47.5">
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
                {option.count != null && (
                  <span
                    className={tabCountClass({
                      count: option.count,
                      className: "ml-auto",
                    })}
                  >
                    {option.count}
                  </span>
                )}
                {/* Beside a count the tick keeps its place on every row,
                    shown on the chosen one alone, so the counts stand in one
                    column instead of the chosen row's moving left for it. */}
                <Select.ItemIndicator
                  keepMounted={option.count != null}
                  className={cn(
                    "text-brand-bright",
                    option.count == null
                      ? "ml-auto"
                      : "invisible data-selected:visible",
                  )}
                >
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
