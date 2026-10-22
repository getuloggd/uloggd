"use client";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import type { LucideIcon } from "lucide-react";

/** One of the form's fixed choices, with the mark it is shown by. */
export type AwardSelectOption = {
  value: string;
  label: string;
  icon: LucideIcon;
};

export function AwardSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: AwardSelectOption[];
  onChange: (value: string) => void;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      {/* 42px and 14px, the height and type of the awards form's text
          fields it sits between. */}
      <Select.Trigger
        className={selectTriggerClass({
          className: "editor-select-trigger min-h-10.5 w-full text-14",
        })}
        aria-label={label}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon />
      </Select.Trigger>
      <Select.Portal>
        <Select.Content>
          <Select.Viewport>
            {options.map((option) => (
              <Select.Option
                key={option.value}
                value={option.value}
                label={option.label}
                icon={<option.icon size={14} aria-hidden />}
              />
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
