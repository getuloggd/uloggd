"use client";

import { Minus, Plus, X } from "lucide-react";
import {
  forwardRef,
  useId,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import * as Dialog from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  dangerButtonClass,
  dialogClass,
  fieldLabelClass,
  iconButtonClass,
  inputClass,
  overlayClass,
  sheetClass,
} from "./studio-ui";
import { secondaryActionClass } from "@/components/shared/page-sections";
import { oneLine } from "./studio-blocks";

/**
 * The small controls the editor's panels are made of. The kit has no generic
 * button, field or stepper, and these are specific enough to the editor (a
 * label above, a count beside, a 44px target on touch) to live with it.
 */

const noSubscription = () => () => undefined;

/** The undo modifier as this keyboard writes it: "⌘" on Apple, "Ctrl+" elsewhere. */
export function usePlatformMod() {
  return useSyncExternalStore(
    noSubscription,
    () => (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘" : "Ctrl+"),
    () => "Ctrl+",
  );
}

/** An icon-only control: always labelled, with the label as its tooltip. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    label: string;
    tone?: "default" | "danger";
    /** Where the tooltip opens; beside a panel's rail, away from its edge. */
    tooltipSide?: "top" | "right" | "bottom" | "left";
  }
>(function IconButton(
  { label, tone, tooltipSide, className, children, ...props },
  ref,
) {
  return (
    <Tooltip label={label} side={tooltipSide}>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        data-ui
        data-motion="none"
        className={cn(
          iconButtonClass,
          tone === "danger" && "hover:bg-danger/12 hover:text-danger",
          className,
        )}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
});

export function Field({
  label,
  hint,
  children,
  count,
}: {
  label: string;
  hint?: ReactNode;
  count?: string;
  /** The control, given the id the label points at and the label's own id. */
  children: (id: string, labelId: string) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} id={`${id}-label`} className={fieldLabelClass}>
          {label}
        </label>
        {count && (
          <span className="text-10 text-muted tabular-nums">{count}</span>
        )}
      </div>
      {children(id, `${id}-label`)}
      {hint && <p className="text-11 leading-normal text-muted">{hint}</p>}
    </div>
  );
}

export function TextField({
  label,
  value,
  maxLength,
  placeholder,
  hint,
  onChange,
}: {
  label: string;
  value: string;
  maxLength: number;
  placeholder?: string;
  hint?: ReactNode;
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label} hint={hint} count={`${value.length}/${maxLength}`}>
      {(id) => (
        <input
          id={id}
          className={inputClass}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(event) => onChange(oneLine(event.target.value))}
        />
      )}
    </Field>
  );
}

/**
 * A row of mutually exclusive choices. Toggle buttons in a labelled group:
 * each says whether it is the current one, which is what a screen reader
 * needs, without the roving focus of a radio group nobody expects here.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span id={id} className={fieldLabelClass}>
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={id}
        className="flex min-w-0 flex-wrap gap-1 rounded-9 border border-line bg-inset p-0.75"
      >
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            data-ui
            data-motion="none"
            aria-pressed={option.value === value}
            onClick={() => onChange(option.value)}
            className="inline-flex min-h-8 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-7 px-2 text-11 font-semibold whitespace-nowrap text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-[0_1px_2px_var(--shadow-soft)] pointer-coarse:min-h-10"
          >
            {option.icon}
            {option.label}
          </button>
        ))}
      </div>
      {hint && <p className="text-11 leading-normal text-muted">{hint}</p>}
    </div>
  );
}

export function Stepper({
  label,
  value,
  min,
  max,
  lang,
  onChange,
  format,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  lang: UiLang;
  onChange: (value: number) => void;
  format?: (value: number) => string;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <span id={id} className={fieldLabelClass}>
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={id}
        className="flex flex-none items-center gap-1 rounded-9 border border-line bg-inset p-0.75"
      >
        <IconButton
          label={tri(lang, "Diminuir", "Decrease", "Disminuir")}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="size-8 pointer-coarse:size-10"
        >
          <Minus size={14} aria-hidden />
        </IconButton>
        <output
          aria-live="polite"
          className="min-w-10 text-center text-12 font-semibold text-fg tabular-nums"
        >
          {format ? format(value) : value}
        </output>
        <IconButton
          label={tri(lang, "Aumentar", "Increase", "Aumentar")}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="size-8 pointer-coarse:size-10"
        >
          <Plus size={14} aria-hidden />
        </IconButton>
      </div>
    </div>
  );
}

export function SwitchRow({
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 pointer-coarse:min-h-11">
      <span className="flex min-w-0 flex-col gap-0.5">
        <span id={id} className="text-12 font-medium text-fg">
          {label}
        </span>
        {description && (
          <span className="text-11 leading-normal text-muted">
            {description}
          </span>
        )}
      </span>
      <Switch
        aria-labelledby={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onChange}
      />
    </div>
  );
}

/** Several independent choices from a short set, at least one kept on. */
export function ChoiceChips<T extends string>({
  label,
  values,
  options,
  onChange,
  minimum = 1,
}: {
  label: string;
  values: readonly T[];
  options: readonly { value: T; label: string }[];
  onChange: (values: T[]) => void;
  minimum?: number;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span id={id} className={fieldLabelClass}>
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-1.5">
        {options.map((option) => {
          const on = values.includes(option.value);
          const locked = on && values.length <= minimum;
          return (
            <button
              key={option.value}
              type="button"
              data-ui
              data-motion="none"
              aria-pressed={on}
              aria-disabled={locked || undefined}
              onClick={() => {
                if (locked) return;
                // Kept in the registry's order, so the block reads the same
                // whichever was ticked first.
                onChange(
                  options
                    .map((candidate) => candidate.value)
                    .filter((candidate) =>
                      candidate === option.value
                        ? !on
                        : values.includes(candidate),
                    ),
                );
              }}
              className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-line bg-panel px-3 text-11 font-semibold text-dim transition-colors duration-(--motion-quick) hover:border-line-strong hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/45 aria-pressed:bg-brand-wash aria-pressed:text-brand-bright aria-disabled:cursor-not-allowed pointer-coarse:min-h-10"
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * A bottom sheet: a Base UI dialog drawn from the bottom edge, with its own
 * focus trap, Escape and a close button. Swipe is not needed to close it.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  lang,
  children,
  footer,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  lang: UiLang;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={sheetClass} aria-describedby={undefined}>
          <span
            aria-hidden
            className="mx-auto mt-2 h-1 w-9 flex-none rounded-full bg-line-strong"
          />
          <header className="flex flex-none items-center justify-between gap-3 border-b border-line py-2 pr-2 pl-4">
            <Dialog.Title className="min-w-0 truncate text-15 font-semibold">
              {title}
            </Dialog.Title>
            <Dialog.Close
              aria-label={uiText(lang).close}
              data-ui
              className={iconButtonClass}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {children}
          </div>
          {footer}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A question before something that cannot be taken back in one step. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirm,
  cancel,
  lang,
  onConfirm,
  icon,
  finalFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirm: string;
  /** The answer that keeps things as they are; "Cancel" unless given. */
  cancel?: string;
  lang: UiLang;
  onConfirm: () => void;
  icon?: ReactNode;
  /**
   * Where the focus goes when the dialog closes, when the button that opened
   * it may be gone (the thing it removed held it): an element, true for that
   * button, false to leave it.
   */
  finalFocus?: () => HTMLElement | boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={dialogClass} finalFocus={finalFocus}>
          {icon && (
            <span
              aria-hidden
              className="grid size-11 place-items-center rounded-10 bg-danger/10 text-danger"
            >
              {icon}
            </span>
          )}
          <div className="flex flex-col gap-1.5">
            <Dialog.Title className="text-17 font-semibold text-balance">
              {title}
            </Dialog.Title>
            <Dialog.Description className="text-13 leading-relaxed text-pretty text-dim">
              {description}
            </Dialog.Description>
          </div>
          <footer className="flex flex-wrap justify-end gap-2">
            <Dialog.Close
              data-ui
              className={cn(secondaryActionClass, "min-h-10 cursor-pointer")}
            >
              {cancel ?? uiText(lang).cancel}
            </Dialog.Close>
            <button
              type="button"
              data-ui
              className={dangerButtonClass}
              onClick={() => {
                onOpenChange(false);
                onConfirm();
              }}
            >
              {confirm}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
