"use client";

import { Check, ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import * as Select from "@/components/ui/select";
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import {
  portalInput,
  portalLabel,
} from "@/features/developers/components/portal/portal-ui";
import { cn } from "@/shared/utils/utils";

/**
 * The ids a control is described by: its hint, and what is wrong with it
 * when it was refused. `id` is the control's own; the lines take it with
 * `-hint` and `-error`.
 */
export function fieldDescribedBy(
  id: string,
  { hint, error }: { hint?: unknown; error?: unknown },
) {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null];
  return ids.filter(Boolean).join(" ") || undefined;
}

/**
 * What is wrong with a field, in words under it. A red border alone says
 * nothing to someone who cannot tell the colours apart, and a screen reader
 * hears it through the control's `aria-describedby`.
 */
export function FieldError({
  id,
  className,
  children,
}: {
  id?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      id={id}
      className={cn("text-12 leading-snug font-normal text-danger", className)}
      data-field-error
    >
      {children}
    </span>
  );
}

/**
 * A labelled field of the Arcade forms: the control, what is wrong with it
 * when refused, then its hint. `htmlFor` is the control's id, and the lines
 * under it take ids from it (`fieldDescribedBy`).
 */
export function PortalField({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className={portalLabel}>
      <label htmlFor={htmlFor}>{label}</label>
      {children}
      {error && (
        <FieldError id={htmlFor && `${htmlFor}-error`}>{error}</FieldError>
      )}
      {hint && (
        <span
          id={htmlFor && `${htmlFor}-hint`}
          className="text-11 leading-snug font-normal text-muted"
        >
          {hint}
        </span>
      )}
    </div>
  );
}

/**
 * The Arcade forms' choices, on the portal's own field look: a select drawn
 * like the key lifetime menu, and a row of checkboxes with their words. The
 * same menu panel as every other menu on the site.
 */

export type PortalOption = { value: string; label: string };

export function PortalSelect({
  label,
  value,
  options,
  onChange,
  disabled,
  invalid,
  describedBy,
  className,
}: {
  /** The field's accessible name; the visible label sits above it. */
  label: string;
  value: string;
  options: PortalOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange} disabled={disabled}>
      <Select.Trigger
        className={cn(
          portalInput,
          "flex h-11 cursor-pointer items-center justify-between gap-2 text-left",
          className,
        )}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-ui
      >
        <span className="min-w-0 truncate">
          <Select.Value />
        </span>
        <Select.Icon className="flex-none text-muted">
          <ChevronDown size={15} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          className={menuPanelClass(
            "max-h-[min(60dvh,420px)] min-w-(--anchor-width) overflow-y-auto",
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
                  className: "data-selected:text-fg",
                })}
              >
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

/** A checkbox with its words and, under them, what it means. */
export function CheckRow({
  checked,
  onChange,
  disabled,
  title,
  detail,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  title: ReactNode;
  detail?: ReactNode;
}) {
  return (
    <label
      className={cn(
        "flex min-w-0 items-start gap-3 rounded-10 border border-line bg-inset px-3.5 py-3",
        disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
      )}
    >
      <Checkbox
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value === true)}
        className="mt-0.5 flex-none"
      />
      <span className="grid min-w-0 gap-0.5">
        <span className="text-13 font-semibold text-fg">{title}</span>
        {detail && (
          <span className="text-12 leading-relaxed font-normal text-dim">
            {detail}
          </span>
        )}
      </span>
    </label>
  );
}

/** "12/80": how much of a limit is used, under a field. */
export function Counter({ value, max }: { value: string; max: number }) {
  const used = [...value].length;
  return (
    <span
      className={cn(
        "self-end text-11 font-normal tabular-nums",
        used > max ? "text-danger" : "text-muted",
      )}
    >
      {used}/{max}
    </span>
  );
}
