"use client";

import {
  ChevronDown,
  RectangleHorizontal,
  RectangleVertical,
  RotateCcwSquare,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import { portalLabel } from "@/features/developers/components/portal/portal-ui";
import { ORIENTATIONS, type Orientation } from "@/features/arcade/contracts";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { orientationLabel } from "../moderation/arcade-labels";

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
 * The Arcade forms' choices: a select on the shared trigger at the portal
 * fields' 44px (`selectTriggerClass`, the same fill, outline and ring as
 * `portalInput`), with the list every select draws, and a row of checkboxes
 * with their words. A fixed set gives each option its icon, shown in the
 * trigger for the chosen one; a list from data (the releases) carries none.
 */

export type PortalOption = { value: string; label: string; icon?: ReactNode };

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
        className={selectTriggerClass({
          size: "lg",
          className: cn("w-full", className),
        })}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={15} aria-hidden />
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

/** The mark of each orientation a game asks for. */
const ORIENTATION_ICONS: Record<Orientation, LucideIcon> = {
  any: RotateCcwSquare,
  landscape: RectangleHorizontal,
  portrait: RectangleVertical,
};

/** The orientations as both forms offer them, each with its mark. */
export function orientationOptions(lang: UiLang): PortalOption[] {
  return ORIENTATIONS.map((one) => {
    const Mark = ORIENTATION_ICONS[one];
    return {
      value: one,
      label: orientationLabel(one, lang),
      icon: <Mark size={14} aria-hidden />,
    };
  });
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
