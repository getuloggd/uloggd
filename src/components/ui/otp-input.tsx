"use client";

import { useEffect, useImperativeHandle, useRef } from "react";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  OTP_LENGTH,
  otpBackspace,
  otpDelete,
  otpInput,
  otpMove,
  otpPaste,
  otpReachable,
  type OtpEdit,
} from "./otp-input-model";

/** What a caller can ask of the field: focus where the next digit goes. */
export type OtpInputHandle = { focus: () => void };

/*
 * A cell is never narrower than its digit's type size (min-w-6 against
 * text-24), and the row's gap tightens on a phone, so the six cells fit a
 * 320px screen at the largest reading size. Both are in rem, so they grow
 * with that setting. Anything that still overflows (a narrower screen) runs
 * off the end only, never past the start, which is where the code begins.
 */
const rowClass =
  "flex w-full min-w-0 items-center justify-center-safe gap-1.5 sm:gap-3";

const cellClass = cn(
  "h-13 w-0 min-w-6 max-w-14 flex-1 rounded-10 border border-field bg-(--field-fill) p-0 sm:h-14",
  "text-center text-24 font-semibold text-fg tabular-nums caret-brand-bright outline-none",
  "transition-[border-color,background-color] duration-(--motion-quick)",
  "hover:not-disabled:not-focus:not-aria-invalid:border-field-hover data-filled:not-focus:not-aria-invalid:border-field-hover",
  "focus:border-brand-bright focus:bg-panel focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
  "aria-invalid:border-danger aria-invalid:bg-danger/5",
  "disabled:cursor-not-allowed disabled:bg-inset disabled:opacity-60",
);

/**
 * A six-digit one-time code, one cell per digit, holding one value string.
 *
 * Typing moves on, Backspace steps back and clears, the arrows, Home and End
 * move between cells; a code pasted into any cell, with or without a space
 * or a dash in the middle, fills all of them. The first cell carries
 * `autocomplete="one-time-code"`, which is what iOS and Android look for to
 * offer the code from a message, and the autofill lands whole there. Only
 * the cell where the next digit goes is in the tab order, so Tab enters and
 * leaves the code once rather than six times.
 *
 * `onComplete` runs when the last digit lands; submitting is the caller's
 * choice (the sign-in step does, settings dialogs that also want a password
 * do not). `invalid` marks every cell and shakes the row once, unless the
 * reader asked for less motion in the settings or the system.
 */
export function OtpInput({
  ref,
  value,
  onChange,
  onComplete,
  lang,
  label,
  labelledBy,
  describedBy,
  disabled = false,
  invalid = false,
  autoFocus = false,
  className,
  length = OTP_LENGTH,
}: {
  ref?: React.Ref<OtpInputHandle>;
  value: string;
  onChange: (value: string) => void;
  onComplete?: (value: string) => void;
  /** For each cell's name: "Dígito 1 de 6". */
  lang: UiLang;
  /** The group's name, when no visible label names it (`labelledBy`). */
  label?: string;
  labelledBy?: string;
  describedBy?: string;
  disabled?: boolean;
  invalid?: boolean;
  autoFocus?: boolean;
  className?: string;
  length?: number;
}) {
  const group = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLInputElement | null)[]>([]);
  // The value as the last edit left it. A cell that takes focus decides
  // whether it may keep it before the parent has rendered the new value.
  const latest = useRef(value);
  const still = useStill();
  const reachable = otpReachable(value, length);

  useEffect(() => {
    latest.current = value;
  }, [value]);

  function focusCell(index: number) {
    const cell = cells.current[index];
    if (!cell) return;
    if (document.activeElement === cell) cell.select();
    else cell.focus();
  }

  useImperativeHandle(ref, () => ({
    focus: () => focusCell(otpReachable(latest.current, length)),
  }));

  // Once per refusal: the caller clears `invalid` when the code is edited.
  useEffect(() => {
    if (!invalid || still) return;
    group.current?.animate(
      [0, -6, 5, -3, 2, 0].map((x) => ({ transform: `translateX(${x}px)` })),
      {
        duration: MOTION_MS.slow,
        easing: `cubic-bezier(${EASE_OUT.join(",")})`,
      },
    );
  }, [invalid, still]);

  function apply(edit: OtpEdit | null) {
    if (!edit) return;
    const before = latest.current;
    latest.current = edit.value;
    if (edit.value !== before) {
      onChange(edit.value);
      if (edit.value.length === length) onComplete?.(edit.value);
    }
    focusCell(edit.focus);
  }

  return (
    <div
      ref={group}
      role="group"
      aria-label={label}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className={cn(rowClass, className)}
    >
      {Array.from({ length }, (_, index) => (
        <input
          key={index}
          ref={(node) => {
            cells.current[index] = node;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          size={1}
          aria-label={tri(
            lang,
            `Dígito ${index + 1} de ${length}`,
            `Digit ${index + 1} of ${length}`,
            `Dígito ${index + 1} de ${length}`,
          )}
          aria-invalid={invalid || undefined}
          value={value[index] ?? ""}
          tabIndex={index === reachable ? 0 : -1}
          disabled={disabled}
          autoFocus={autoFocus && index === 0}
          data-filled={value[index] ? "" : undefined}
          data-ui
          className={cellClass}
          onFocus={(event) => {
            // No typing past the first empty cell: the code has no gaps.
            const furthest = otpReachable(latest.current, length);
            if (index > furthest) focusCell(furthest);
            else event.currentTarget.select();
          }}
          onChange={(event) =>
            apply(otpInput(latest.current, index, event.target.value, length))
          }
          onPaste={(event) => {
            event.preventDefault();
            apply(
              otpPaste(
                latest.current,
                index,
                event.clipboardData.getData("text"),
                length,
              ),
            );
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Backspace" || event.key === "Delete") {
              event.preventDefault();
              apply(
                event.key === "Backspace"
                  ? otpBackspace(latest.current, index)
                  : otpDelete(latest.current, index),
              );
              return;
            }
            const target = otpMove(latest.current, index, event.key, length);
            if (target === null) return;
            event.preventDefault();
            focusCell(target);
          }}
        />
      ))}
    </div>
  );
}
