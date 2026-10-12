"use client";

import {
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartVertical,
  Baseline,
  Circle,
  ImageIcon,
  ImageOff,
  Minus,
  Plus,
  X,
} from "lucide-react";
import Image from "next/image";
import {
  forwardRef,
  useContext,
  useId,
  useState,
  useSyncExternalStore,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import * as Dialog from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Tooltip } from "@/components/ui/tooltip";
import {
  imageSourceRequest,
  shapeImageSource,
  type LayoutMediaMap,
} from "@/features/profile/layout/block-data";
import {
  LAYOUT_LIMITS,
  type ImageSource,
  type LayoutBackground,
} from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { CanvasDataContext, useCanvasRead } from "./canvas-data";
import {
  normalizeHex,
  settleNumber,
  settledBackground,
  workingBackground,
} from "./studio-chrome-text";
import {
  barButtonClass,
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
 * With `compact`, the options are their icons and the words are the
 * tooltip and the accessible name, for a set the icon says (top, centre,
 * bottom; the corners) or one whose words do not fit a panel's width.
 *
 * The options share the row equally, but never below their own words: a
 * set that does not fit (a panel dragged narrow, a larger reading size)
 * wraps to a second row instead of drawing one label over the next.
 */
export function SegmentedField<T extends string>({
  label,
  value,
  options,
  onChange,
  hint,
  compact,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
  hint?: ReactNode;
  compact?: boolean;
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
        {options.map((option) => {
          const button = (
            <button
              key={option.value}
              type="button"
              data-ui
              data-motion="none"
              aria-pressed={option.value === value}
              aria-label={compact ? option.label : undefined}
              onClick={() => onChange(option.value)}
              className="inline-flex min-h-8 min-w-fit flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-7 px-2 text-11 font-semibold whitespace-nowrap text-dim transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright aria-pressed:bg-panel aria-pressed:text-fg aria-pressed:shadow-[0_1px_2px_var(--shadow-soft)] pointer-coarse:min-h-10"
            >
              {option.icon}
              {!compact && option.label}
            </button>
          );
          return compact ? (
            <Tooltip key={option.value} label={option.label}>
              {button}
            </Tooltip>
          ) : (
            button
          );
        })}
      </div>
      {hint && <p className="text-11 leading-normal text-muted">{hint}</p>}
    </div>
  );
}

/** The name the block forms know the segmented row by. */
export const Segmented = SegmentedField;

export type Corner = "none" | "sm" | "md" | "lg" | "xl" | "full";

const CORNER_NAMES: Record<Corner, readonly [string, string, string]> = {
  none: ["Retos", "Square", "Rectas"],
  sm: ["Leves", "Soft", "Leves"],
  md: ["Médios", "Medium", "Medias"],
  lg: ["Redondos", "Round", "Redondas"],
  xl: ["Bem redondos", "Rounder", "Muy redondas"],
  full: ["Círculo", "Circle", "Círculo"],
};

/** How far each corner bends in the glyph, of a 10-unit side. */
const CORNER_BEND: Record<Exclude<Corner, "full">, number> = {
  none: 0,
  sm: 2.5,
  md: 5,
  lg: 7.5,
  xl: 10,
};

/**
 * One corner of a box at a radius, from square to a quarter circle, the way
 * design tools draw a corner setting; a circle for "full".
 */
function CornerGlyph({ corner }: { corner: Corner }) {
  if (corner === "full") return <Circle size={15} aria-hidden />;
  const bend = CORNER_BEND[corner];
  const arc = bend ? `A${bend} ${bend} 0 0 1 ${3 + bend} 3` : "";
  return (
    <svg
      viewBox="0 0 16 16"
      width={15}
      height={15}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={`M3 13V${3 + bend}${arc}H13`} />
    </svg>
  );
}

/**
 * A box's corners, from the set its type allows. Icons, with the words as
 * the tooltip and the accessible name: five words in a row do not fit a
 * panel at its narrowest, and a corner drawn says it better than a name.
 */
export function CornersField<T extends Corner>({
  value,
  corners,
  lang,
  onChange,
}: {
  value: T;
  corners: readonly T[];
  lang: UiLang;
  onChange: (value: T) => void;
}) {
  return (
    <SegmentedField
      label={tri(lang, "Cantos", "Corners", "Esquinas")}
      value={value}
      compact
      options={corners.map((corner) => {
        const [pt, en, es] = CORNER_NAMES[corner as Corner];
        return {
          value: corner,
          label: tri(lang, pt, en, es),
          icon: <CornerGlyph corner={corner} />,
        };
      })}
      onChange={onChange}
    />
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
 * Marked as a sheet: on a phone it is the editor's panel rather than a
 * question, so the studio's notice rises above it (`NoticeToast`).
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
        <Dialog.Content
          className={sheetClass}
          aria-describedby={undefined}
          data-studio-sheet=""
        >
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

/**
 * A colour the owner picks: the swatch opens the platform's own picker (a
 * native colour input sits over it), the field takes "#rrggbb" typed or
 * pasted, and a nullable one has "none", which is the theme's colour again.
 * With `auto`, that null is named for what it does (the theme's text
 * colour, "Automática") and the swatch shows a letter in that colour, on
 * the theme's own surface, rather than the checkerboard of nothing.
 * The document only ever receives a valid colour: a half-typed one stays
 * in the field, marked invalid, until it is one or the field is left.
 */
export function ColorField({
  label,
  value,
  nullable,
  auto,
  lang,
  hint,
  onChange,
}: {
  label: string;
  /** "#rrggbb", or null for none. */
  value: string | null;
  /** Offers "none", and takes an emptied field as it. */
  nullable?: boolean;
  /** Null is the theme's text colour rather than none; implies `nullable`. */
  auto?: boolean;
  lang: UiLang;
  hint?: ReactNode;
  onChange: (value: string | null) => void;
}) {
  const [draft, setDraft] = useState(value ?? "");
  const [editing, setEditing] = useState(false);
  const clearable = nullable || auto;
  // The field follows the document while it is not being typed in (undo,
  // the picker, another field), and keeps what is typed while it is.
  const shown = editing ? draft : (value ?? "");
  const invalid = editing && draft !== "" && normalizeHex(draft) === null;
  const typed = (text: string) => {
    setDraft(text);
    if (text === "" && clearable) onChange(null);
    const hex = normalizeHex(text);
    if (hex) onChange(hex);
  };
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "relative grid size-9.5 flex-none place-items-center overflow-hidden rounded-8 border border-control bg-inset text-muted transition-colors duration-(--motion-quick) hover:border-line-strong focus-within:border-brand-bright focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-bright pointer-coarse:size-11",
              // A checkerboard says "none", whatever the theme behind it.
              value === null &&
                !auto &&
                "bg-[repeating-conic-gradient(var(--color-raised)_0_25%,transparent_0_50%)] bg-size-[10px_10px]",
              value === null && auto && "bg-panel text-fg",
            )}
            style={value ? { backgroundColor: value } : undefined}
          >
            {value === null &&
              (auto ? (
                <Baseline size={16} aria-hidden />
              ) : (
                <Minus size={14} aria-hidden />
              ))}
            <input
              type="color"
              aria-label={tri(
                lang,
                `${label}: abrir o seletor de cores`,
                `${label}: open the colour picker`,
                `${label}: abrir el selector de color`,
              )}
              value={value ?? "#808080"}
              onChange={(event) => {
                setEditing(false);
                onChange(event.target.value);
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
          </span>
          <input
            id={id}
            className={cn(inputClass, "flex-1 font-mono tabular-nums")}
            value={shown}
            placeholder={
              auto
                ? tri(lang, "Automática", "Automatic", "Automático")
                : nullable
                  ? tri(lang, "Nenhuma", "None", "Ninguno")
                  : "#000000"
            }
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={invalid || undefined}
            onFocus={() => {
              setDraft(value ?? "");
              setEditing(true);
            }}
            onBlur={() => setEditing(false)}
            onChange={(event) => typed(event.target.value)}
          />
          {clearable && value !== null && (
            <IconButton
              label={
                auto
                  ? tri(
                      lang,
                      "Usar a cor automática",
                      "Use the automatic colour",
                      "Usar el color automático",
                    )
                  : tri(lang, "Sem cor", "No colour", "Sin color")
              }
              onClick={() => {
                setEditing(false);
                onChange(null);
              }}
              className="size-9.5 pointer-coarse:size-11"
            >
              <X size={15} aria-hidden />
            </IconButton>
          )}
        </div>
      )}
    </Field>
  );
}

/**
 * A number with bounds and a unit. The arrows step it (the browser's own
 * on a number input); what is typed reaches the document once it is a
 * number, kept to the bounds and the step; an emptied field is left alone
 * until it is filled or left, when it shows the value again.
 */
export function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  hint,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Shown after the number: "px", "%", "°". */
  unit?: string;
  hint?: ReactNode;
  onChange: (value: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  return (
    <Field label={label} hint={hint}>
      {(id) => (
        <div className="relative min-w-0">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            className={cn(inputClass, "tabular-nums", unit && "pr-9")}
            value={shown}
            min={min}
            max={max}
            step={step}
            onChange={(event) => {
              const text = event.target.value;
              setDraft(text);
              const next = settleNumber(text, { min, max, step });
              if (next !== null && next !== value) onChange(next);
            }}
            onBlur={() => setDraft(null)}
          />
          {unit && (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 right-7 grid place-items-center text-11 text-muted"
            >
              {unit}
            </span>
          )}
        </div>
      )}
    </Field>
  );
}

/**
 * A value on a range, as a native slider with the number beside it: the
 * arrows step it, Home and End go to the ends, Page Up and Down jump.
 */
export function SliderField({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (value: number) => void;
}) {
  return (
    <Field label={label} count={`${value}${unit ?? ""}`}>
      {(id) => (
        <input
          id={id}
          type="range"
          className="h-9 w-full min-w-0 cursor-pointer accent-brand focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:h-11"
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(Number(event.target.value))}
        />
      )}
    </Field>
  );
}

/**
 * How a form asks for an image: the workspace opens its picker (uploads,
 * the owner's screenshots, the catalogue's covers) and calls `choose` with
 * what the owner picked; closing the picker without picking calls nothing.
 */
export type PickImage = (
  current: ImageSource | null,
  choose: (source: ImageSource) => void,
) => void;

/** The current source's name, beside its picture or in its place. */
function sourceName(lang: UiLang, source: ImageSource) {
  switch (source.kind) {
    case "media":
      return tri(lang, "Imagem enviada", "Uploaded image", "Imagen subida");
    case "screenshot":
      return uiText(lang).screenshot;
    case "cover":
      return tri(
        lang,
        `Capa de ${slugTitle(source.slug)}`,
        `Cover of ${slugTitle(source.slug)}`,
        `Portada de ${slugTitle(source.slug)}`,
      );
  }
}

function SourceThumb({
  url,
  width,
  height,
  veiled,
}: {
  url: string;
  width: number | null;
  height: number | null;
  veiled?: boolean;
}) {
  return (
    <Image
      src={url}
      alt=""
      width={width || 640}
      height={height || 360}
      unoptimized
      className={cn("size-full rounded-7 object-cover", veiled && "blur-sm")}
    />
  );
}

function MissingThumb({ lang }: { lang: UiLang }) {
  return (
    <span className="grid size-full place-items-center rounded-7 bg-raised text-muted">
      <ImageOff size={16} aria-hidden />
      <span className="sr-only">
        {tri(
          lang,
          "Imagem não encontrada",
          "Image not found",
          "Imagen no encontrada",
        )}
      </span>
    </span>
  );
}

type RemoteSource = Extract<ImageSource, { kind: "screenshot" | "cover" }>;

/**
 * A screenshot's or a cover's picture, read through the session's cache.
 * Outside the workspace (nothing to read with) the name stands for it.
 */
function RemoteThumb({ source, lang }: { source: RemoteSource; lang: UiLang }) {
  const data = useContext(CanvasDataContext);
  if (!data) return <MissingThumb lang={lang} />;
  return <RemoteThumbRead source={source} lang={lang} />;
}

function RemoteThumbRead({
  source,
  lang,
}: {
  source: RemoteSource;
  lang: UiLang;
}) {
  const { bundle } = useContext(CanvasDataContext)!;
  const read = useCanvasRead<unknown>(imageSourceRequest(source, bundle)!);
  if (read.status === "loading")
    return <span className="skeleton-block size-full rounded-7" aria-hidden />;
  const image =
    read.status === "ready"
      ? shapeImageSource(source, read.value, bundle)
      : null;
  return image ? (
    <SourceThumb
      url={image.url}
      width={image.width}
      height={image.height}
      veiled={image.veiled}
    />
  ) : (
    <MissingThumb lang={lang} />
  );
}

/**
 * An image's source and its description: what it is now (the picture, small,
 * and its name), "Trocar" to pick another through the workspace's picker,
 * and the alt text visitors' screen readers get.
 */
export function ImageSourceField({
  source,
  alt,
  lang,
  media,
  pickImage,
  onChange,
  onAltChange,
}: {
  source: ImageSource | null;
  /** The description; left out when the form has no alt of its own (a background). */
  alt?: string;
  lang: UiLang;
  /** The owner's uploads by id, for a `media` source's picture. */
  media?: LayoutMediaMap;
  pickImage: PickImage;
  onChange: (source: ImageSource | null) => void;
  onAltChange?: (alt: string) => void;
}) {
  const data = useContext(CanvasDataContext);
  const asset =
    source?.kind === "media"
      ? (media?.[source.id] ?? data?.bundle.layoutMedia?.[source.id])
      : undefined;
  return (
    <>
      <div className="flex min-w-0 flex-col gap-2">
        <span className={fieldLabelClass}>
          {tri(lang, "Imagem", "Image", "Imagen")}
        </span>
        <div className="flex min-w-0 items-center gap-3">
          <span
            className="aspect-video h-auto w-24 flex-none overflow-hidden rounded-7 border border-line bg-inset"
            aria-hidden={source === null || undefined}
          >
            {source === null ? (
              <span className="grid size-full place-items-center text-muted">
                <ImageIcon size={16} aria-hidden />
              </span>
            ) : source.kind === "media" ? (
              asset ? (
                <SourceThumb
                  url={asset.url}
                  width={asset.width}
                  height={asset.height}
                />
              ) : (
                <MissingThumb lang={lang} />
              )
            ) : (
              <RemoteThumb source={source} lang={lang} />
            )}
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <span className="truncate text-12 text-fg">
              {source
                ? sourceName(lang, source)
                : tri(lang, "Nenhuma imagem", "No image", "Ninguna imagen")}
            </span>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-ui
                data-studio-pick-image
                onClick={() => pickImage(source, onChange)}
                className={cn(barButtonClass, "min-h-8 px-2.5 text-11")}
              >
                {source
                  ? tri(lang, "Trocar", "Change", "Cambiar")
                  : tri(lang, "Escolher", "Choose", "Elegir")}
              </button>
              {source && (
                <button
                  type="button"
                  data-ui
                  onClick={() => onChange(null)}
                  className={cn(barButtonClass, "min-h-8 px-2.5 text-11")}
                >
                  <X size={13} aria-hidden />
                  {tri(lang, "Tirar", "Clear", "Quitar")}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
      {alt !== undefined && onAltChange && (
        <TextField
          label={tri(
            lang,
            "Descrição da imagem",
            "Image description",
            "Descripción de la imagen",
          )}
          value={alt}
          maxLength={LAYOUT_LIMITS.alt}
          hint={tri(
            lang,
            "Lida por leitores de tela no lugar da imagem.",
            "Read by screen readers in place of the image.",
            "Leída por lectores de pantalla en lugar de la imagen.",
          )}
          onChange={onAltChange}
        />
      )}
    </>
  );
}

/**
 * What sits behind a page, a section or a block: a colour, an image or
 * both. Setting either makes the background; "Sem fundo" takes it away, and
 * so does clearing both, so a document never keeps an empty one. Once there
 * is one, its tone says which theme the site's own text takes over it;
 * automatic works it out from the colour and the image's darkening.
 */
export function BackgroundField({
  value,
  lang,
  media,
  pickImage,
  onChange,
}: {
  value: LayoutBackground | null;
  lang: UiLang;
  media?: LayoutMediaMap;
  pickImage: PickImage;
  onChange: (value: LayoutBackground | null) => void;
}) {
  const working = workingBackground(value);
  const patch = (changes: Partial<LayoutBackground>) =>
    onChange(settledBackground({ ...working, ...changes }));
  return (
    <>
      <ColorField
        label={tri(lang, "Cor de fundo", "Background colour", "Color de fondo")}
        value={working.color}
        nullable
        lang={lang}
        onChange={(color) => patch({ color })}
      />
      <ImageSourceField
        source={working.media}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={(source) => patch({ media: source })}
      />
      {working.media && (
        <>
          <SegmentedField
            label={tri(lang, "Enquadramento", "Fit", "Encuadre")}
            value={working.fit}
            options={[
              {
                value: "cover",
                label: tri(lang, "Preencher", "Fill", "Rellenar"),
              },
              {
                value: "contain",
                label: tri(lang, "Inteira", "Whole", "Entera"),
              },
            ]}
            onChange={(fit) => patch({ fit })}
          />
          <SegmentedField
            label={tri(lang, "Posição", "Position", "Posición")}
            value={working.position}
            compact
            options={[
              {
                value: "top",
                label: tri(lang, "Topo", "Top", "Arriba"),
                icon: <AlignStartVertical size={15} aria-hidden />,
              },
              {
                value: "center",
                label: tri(lang, "Centro", "Centre", "Centro"),
                icon: <AlignCenterVertical size={15} aria-hidden />,
              },
              {
                value: "bottom",
                label: tri(lang, "Base", "Bottom", "Abajo"),
                icon: <AlignEndVertical size={15} aria-hidden />,
              },
            ]}
            onChange={(position) => patch({ position })}
          />
          <SliderField
            label={tri(lang, "Escurecer", "Darken", "Oscurecer")}
            value={working.dim}
            min={0}
            max={80}
            step={5}
            unit="%"
            onChange={(dim) => patch({ dim })}
          />
        </>
      )}
      {value !== null && (
        <SegmentedField
          label={tri(lang, "Tom do fundo", "Background tone", "Tono del fondo")}
          value={working.tone}
          options={[
            {
              value: "auto",
              label: tri(lang, "Automático", "Automatic", "Automático"),
            },
            { value: "light", label: tri(lang, "Claro", "Light", "Claro") },
            { value: "dark", label: tri(lang, "Escuro", "Dark", "Oscuro") },
          ]}
          onChange={(tone) => patch({ tone })}
          hint={tri(
            lang,
            "Decide a cor do texto por cima: escuro num fundo claro, claro num escuro. O automático segue a cor de fundo, e uma imagem escurecida em 50% ou mais conta como escura.",
            "Decides the colour of the text over it: dark on a light background, light on a dark one. Automatic follows the background colour, and an image darkened by 50% or more counts as dark.",
            "Decide el color del texto encima: oscuro sobre un fondo claro, claro sobre uno oscuro. El automático sigue el color de fondo, y una imagen oscurecida un 50% o más cuenta como oscura.",
          )}
        />
      )}
      {value !== null && (
        <button
          type="button"
          data-ui
          data-studio-no-background
          onClick={() => onChange(null)}
          className={cn(barButtonClass, "self-start")}
        >
          <X size={14} aria-hidden />
          {tri(lang, "Sem fundo", "No background", "Sin fondo")}
        </button>
      )}
    </>
  );
}
