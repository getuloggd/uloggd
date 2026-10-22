"use client";

import * as Select from "@/components/ui/select";
import {
  selectTriggerClass,
  selectTriggerLabelClass,
} from "@/components/ui/field";
import { tabCountClass } from "@/components/ui/tabs";
import { cn } from "@/shared/utils/utils";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export type FilterOption = {
  value: string;
  label: string;
  /**
   * Drawn beside the label, and in the trigger when it is the choice. An
   * option of a fixed set carries its own (an order, a visibility); one that
   * comes from data (a game) carries none, and the filter's `icon` stands in
   * the trigger. Some with icons and others without, or the same icon on
   * every row, read as a mistake (`select-skin.test.mts`).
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
 * ("Jogo:"), the current choice and the list every select draws
 * (`components/ui/select.tsx`).
 *
 * The icon is the chosen option's when the options carry one, so "Ordem"
 * shows the order in force; otherwise it is `icon`, the filter's own.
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
          className: cn("flex-auto md:flex-none", className),
        })}
      >
        <Select.ValueIcon fallback={icon} />
        <span className={selectTriggerLabelClass}>{label}:</span>
        <span className="min-w-0 truncate sm:max-w-47.5">
          <Select.Value />
        </span>
        <Select.Icon className="ml-auto md:ml-0.5">
          <ChevronDown size={13} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option
                key={option.value}
                value={option.value}
                label={option.label}
                icon={option.icon}
              >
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
              </Select.Option>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
