"use client";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import { Check, ChevronDown } from "lucide-react";

export function AwardSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      {/* 42px and 14px, the height and type of the awards form's text
          fields it sits between. */}
      <Select.Trigger
        className={selectTriggerClass({
          className:
            "editor-select-trigger awards-select-trigger min-h-10.5 w-full justify-between text-14",
        })}
        aria-label={label}
        data-ui
      >
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={14} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className="editor-select-menu awards-select-menu"
          position="popper"
          sideOffset={6}
          collisionPadding={12}
        >
          <Select.Viewport>
            {options.map((o) => (
              <Select.Item
                className="editor-select-option awards-select-option"
                value={o.value}
                key={o.value}
              >
                <Select.ItemText className="awards-select-option-label">
                  {o.label}
                </Select.ItemText>
                <Select.ItemIndicator className="awards-select-option-indicator">
                  <Check size={13} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}
