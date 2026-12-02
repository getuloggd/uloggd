"use client";

import { Search, X } from "lucide-react";
import {
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { fieldClass } from "@/components/ui/field";
import { tabCountClass } from "@/components/ui/tabs";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The parts every "add a game" dialog is built from, so they read as one
 * thing: the dialog skin's editor (`editorDialogClass`) at a fixed height
 * (`gamePickerHeightClass`),
 * the whole screen less a strip on a phone, so it does not jump as results
 * come and go; a search field under its header; a body that scrolls alone,
 * in sections ("Na sua biblioteca", "Do catálogo") whose names stay at its
 * top; one way of saying it is loading, empty or failed; and the arrow keys
 * walking the rows from the field (`useGamePickerKeys`). The rows are
 * `GameRowButton` (`game-result.tsx`).
 */
export const gamePickerHeightClass =
  "max-sm:h-[calc(100dvh-20px)] sm:h-[min(680px,calc(100dvh-48px))]";

/**
 * Down from the field goes to the first row, the arrows walk the rows, and
 * up from the first goes back to the field. Rows that cannot be pressed (a
 * game already added) are stepped over.
 */
export function useGamePickerKeys() {
  const fieldRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rows = () => [
    ...(listRef.current?.querySelectorAll<HTMLElement>(
      "[data-game-row]:not(:disabled)",
    ) ?? []),
  ];
  function onFieldKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "ArrowDown") return;
    const first = rows()[0];
    if (!first) return;
    event.preventDefault();
    first.focus();
  }
  function onListKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = rows();
    const at = all.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && at === 0) fieldRef.current?.focus();
    else
      all[
        Math.min(all.length - 1, at + (event.key === "ArrowDown" ? 1 : -1))
      ]?.focus();
  }
  return { fieldRef, listRef, onFieldKeyDown, onListKeyDown };
}

export function GamePickerSearch({
  value,
  onChange,
  label,
  placeholder,
  lang,
  ref,
  onKeyDown,
  manualFocus = false,
  children,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  /** What the field is for, read by a screen reader. */
  label: string;
  placeholder?: string;
  lang: UiLang;
  ref?: RefObject<HTMLInputElement | null>;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** The caller focuses the field itself, once its popover is drawn. */
  manualFocus?: boolean;
  /** Under the field: a note on what is searched, a limit reached. */
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-none flex-col gap-2 border-b border-line px-4 py-3 sm:px-5",
        className,
      )}
    >
      <label className="relative flex items-center">
        <Search
          size={16}
          aria-hidden
          className="pointer-events-none absolute left-3.5 text-muted"
        />
        <input
          ref={ref}
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKeyDown}
          placeholder={
            placeholder ??
            tri(lang, "Buscar jogos", "Search games", "Buscar juegos")
          }
          aria-label={label}
          maxLength={80}
          enterKeyHint="search"
          autoComplete="off"
          autoFocus={!manualFocus}
          className={fieldClass({
            size: "lg",
            className:
              "pr-11 pl-10 [&::-webkit-search-cancel-button]:appearance-none",
          })}
        />
        {value && (
          <button
            type="button"
            data-ui
            onClick={() => {
              onChange("");
              ref?.current?.focus();
            }}
            aria-label={tri(
              lang,
              "Limpar busca",
              "Clear search",
              "Borrar búsqueda",
            )}
            className="absolute right-1.5 grid size-8 cursor-pointer place-items-center rounded-8 text-muted hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright pointer-coarse:size-10 pointer-coarse:right-0.5"
          >
            <X size={15} aria-hidden />
          </button>
        )}
      </label>
      {children}
    </div>
  );
}

/** The scrolling body under the field; the arrow keys walk its rows. */
export function GamePickerBody({
  listRef,
  onKeyDown,
  busy,
  children,
  className,
}: {
  listRef?: RefObject<HTMLDivElement | null>;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  busy?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      ref={listRef}
      onKeyDown={onKeyDown}
      aria-busy={busy || undefined}
      className={cn(
        "min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-[max(16px,env(safe-area-inset-bottom))] sm:px-3 sm:pb-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * A group of rows under its name and count. The name stays at the top of
 * the body while its rows scroll under it.
 */
export function GamePickerSection({
  label,
  count,
  children,
}: {
  label: ReactNode;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section className="mt-1 first:mt-0">
      <h3 className="sticky top-0 z-1 m-0 flex items-center gap-2 bg-panel px-2 pt-2.5 pb-1.5 text-11 font-semibold text-muted">
        <span className="min-w-0 truncate">{label}</span>
        {count != null && <span className={tabCountClass()}>{count}</span>}
      </h3>
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">{children}</ul>
    </section>
  );
}

/**
 * What the body says instead of rows: a hint before anything is typed,
 * nothing found, a limit reached. An icon over a line or two of muted text.
 */
export function GamePickerNote({
  icon,
  title,
  children,
  status,
  className,
}: {
  icon?: ReactNode;
  title?: ReactNode;
  children?: ReactNode;
  /** Said by a screen reader when it replaces results. */
  status?: boolean;
  className?: string;
}) {
  return (
    <div
      role={status ? "status" : undefined}
      className={cn(
        "flex flex-col items-center gap-2 px-6 py-10 text-center text-12 text-pretty text-muted",
        className,
      )}
    >
      {icon && (
        <span
          aria-hidden
          className="mb-1 grid size-10 place-items-center rounded-12 bg-inset text-dim"
        >
          {icon}
        </span>
      )}
      {title && <p className="m-0 text-13 font-semibold text-dim">{title}</p>}
      {children && <p className="m-0 max-w-80">{children}</p>}
    </div>
  );
}
