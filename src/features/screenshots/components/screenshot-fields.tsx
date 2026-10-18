import type { ReactNode } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * The fields a capture is described with, shared by the form that publishes
 * one and the dialog that edits it, so the two ask the same questions in the
 * same words and the same limits: the edit dialog used to stop a description
 * at 1000 characters that publishing had allowed up to 2200.
 */

/** How long a capture's description may be, here and in the API. */
export const SHOT_DESCRIPTION_MAX = 2200;

/** A label over its field. */
export const shotFieldLabelClass = "text-11 font-semibold text-dim";

/**
 * A text field: the field fill, the 3:1 field outline, the accent ring on
 * focus. The base style grows a textarea with its text, so nothing here
 * fixes a height.
 */
export const shotTextFieldClass = cn(
  "w-full min-w-0 rounded-8 border border-field bg-(--field-fill) px-3 py-2.5 text-13 leading-[1.55] text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:not-focus:border-field-hover",
  "focus:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand",
  "disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60",
);

export function ShotDescriptionField({
  id,
  label,
  value,
  placeholder,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  placeholder: string;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid min-w-0 gap-1.75">
      <label htmlFor={id} className={shotFieldLabelClass}>
        {label}
      </label>
      <textarea
        id={id}
        value={value}
        rows={3}
        maxLength={SHOT_DESCRIPTION_MAX}
        placeholder={placeholder}
        disabled={disabled}
        aria-describedby={`${id}-count`}
        className={shotTextFieldClass}
        onChange={(event) => onChange(event.target.value)}
      />
      <small
        id={`${id}-count`}
        className="justify-self-end text-10 text-muted tabular-nums"
      >
        {value.length}/{SHOT_DESCRIPTION_MAX}
      </small>
    </div>
  );
}

/**
 * A select with its name over it. The shared selects name themselves for a
 * screen reader; this is the name a sighted reader sees.
 */
export function ShotSelectField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="grid min-w-0 content-start gap-1.75">
      <span className={shotFieldLabelClass}>{label}</span>
      {children}
    </div>
  );
}
