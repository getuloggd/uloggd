"use client";

import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import * as Select from "@/components/ui/select";
import {
  selectTriggerClass,
  selectTriggerLabelClass,
} from "@/components/ui/field";
import { cn } from "@/shared/utils/utils";

export type ConsoleOption = { value: string; label: string; icon?: ReactNode };

/**
 * A filter in one of the console's rows: a name, the current choice and the
 * list every select draws (`components/ui/select.tsx`). The visible name is
 * the accessible name too, so "Motivo: Todos" is read the way it is seen.
 *
 * The shared trigger (`selectTriggerClass`) at the console rows' 36px, the
 * name inside it as a workspace's filter row draws it. A fixed set gives each
 * option its icon and the trigger shows the chosen one's; a list from data
 * (the staff, the checks) carries none.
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
        className={selectTriggerClass({
          className: cn("min-h-9 pointer-coarse:min-h-10", className),
        })}
        aria-label={label}
        data-ui
      >
        <Select.ValueIcon />
        <span className={selectTriggerLabelClass}>{label}</span>
        <Select.Value />
        <Select.Icon className="ml-auto">
          <ChevronDown size={13} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="max-h-[min(60dvh,420px)]">
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option
                key={option.value}
                value={option.value}
                label={option.label}
                icon={option.icon}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
