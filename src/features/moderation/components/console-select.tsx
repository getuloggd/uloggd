"use client";

import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { cn } from "@/shared/utils/utils";
import { consoleSelectTriggerClass } from "./console-classes";

export type ConsoleOption = { value: string; label: string; icon?: ReactNode };

/**
 * A filter in one of the console's rows: a name, the current choice and a
 * menu drawn like every other menu on the site. The visible name is the
 * accessible name too, so "Motivo: Todos" is read the way it is seen.
 *
 * Filled as every field and select is (`--field-fill`), white in light
 * beside the console's white search, where the raised grey read as
 * switched off; a disabled one takes the well back, as a field does.
 */
export function ConsoleSelect({
  label,
  value,
  options,
  onChange,
  disabled,
  className,
}: {
  label: string;
  value: string;
  options: ConsoleOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        className={cn(
          consoleSelectTriggerClass,
          "bg-(--field-fill) disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60",
          className,
        )}
        aria-label={label}
        data-ui
      >
        <span className="text-muted">{label}</span>
        <span className="min-w-0 truncate text-fg">
          <Select.Value />
        </span>
        <Select.Icon className="ml-auto flex-none text-muted">
          <ChevronDown size={13} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className={menuPanelClass("max-h-[min(60dvh,420px)] overflow-y-auto")}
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
                <Select.ItemText>{option.label}</Select.ItemText>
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
