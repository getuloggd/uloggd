"use client";

import { LoaderCircle, RotateCcw, Search, X } from "lucide-react";
import type { FormEvent } from "react";
import { SearchSubmit } from "@/features/search/components/search-submit";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The filters of a shelf of lists or awards, drawn the way the library's
 * and the captures' are: one bordered panel under the tabs, the search and
 * the selects inside it. The lists had them bare above their tabs, and the
 * awards bare with no search.
 *
 * On a phone the search takes a row and each select a row of its own under
 * it (`max-sm:basis-full`), as the captures' do; from 621px the selects
 * follow the search on its row while they fit, centred on it as the
 * library's are (the search is 44px, a select 40px), and wrap together
 * under it when they do not.
 */
export const collectionToolbarClass =
  "grid gap-2.5 rounded-12 border border-edge bg-panel p-2.25 sm:flex sm:flex-wrap sm:items-center sm:gap-2 sm:p-3";

/**
 * The search's box in that panel: the captures' field, 44px, ringed while
 * its field has focus.
 */
export const collectionSearchClass =
  "flex min-h-11 min-w-0 items-center gap-2 rounded-9 border border-field bg-(--field-fill) py-0.75 pr-0.75 pl-3 text-muted transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover focus-within:border-brand has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand sm:min-w-60 sm:flex-[1_1_260px]";

/** The selects after the search, and the button that clears them. */
export const collectionFiltersClass =
  "flex min-w-0 flex-wrap items-center gap-1.75 sm:flex-[0_1_auto]";

/**
 * Searches a shelf as it is typed into, the parent debouncing what it
 * sends; submitting only skips the wait, so the button is never a dead
 * control. The clear button keeps its slot while the field is empty, so
 * the submit never moves sideways.
 */
export function CollectionSearch({
  lang,
  value,
  onChange,
  onSubmit,
  onClear,
  pending = false,
  label,
  placeholder,
}: {
  lang: UiLang;
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onClear: () => void;
  pending?: boolean;
  /** What the field is named to a screen reader. */
  label: string;
  placeholder: string;
}) {
  const t = uiText(lang);
  return (
    <form
      role="search"
      className={collectionSearchClass}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      {/* The icon and the field in one label, so a press anywhere on the
          box's left side lands in the field. */}
      <label className="flex min-w-0 flex-1 cursor-text items-center gap-2 self-stretch">
        {pending ? (
          <LoaderCircle
            size={15}
            aria-hidden
            className="spin flex-none text-brand-bright"
          />
        ) : (
          <Search size={15} aria-hidden className="flex-none" />
        )}
        <input
          className="h-9 min-w-0 flex-1 border-0 bg-transparent text-12 font-medium text-fg outline-none placeholder:text-muted"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          maxLength={60}
          enterKeyHint="search"
          aria-label={label}
          placeholder={placeholder}
        />
      </label>
      <button
        type="button"
        data-ui
        data-hidden={!value || undefined}
        tabIndex={value ? undefined : -1}
        aria-hidden={!value || undefined}
        aria-label={t.clearSearch}
        className="grid size-6.5 flex-none place-items-center rounded-6 text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg data-hidden:pointer-events-none data-hidden:opacity-0"
        onClick={onClear}
      >
        <X size={14} aria-hidden />
      </button>
      <SearchSubmit lang={lang} pending={pending} className="self-stretch" />
    </form>
  );
}

/**
 * Takes a shelf back to everything, at the end of the selects: the
 * captures' button, there whenever something narrows the view.
 */
export function ClearFilters({
  lang,
  onClear,
}: {
  lang: UiLang;
  onClear: () => void;
}) {
  return (
    <button
      type="button"
      data-ui
      className={cn(
        "inline-flex min-h-10 flex-none items-center gap-1.75 rounded-8 border border-control bg-raised px-2.5 text-11 font-[580] text-muted max-sm:basis-full max-sm:justify-center",
        "transition-[background-color,border-color,color] duration-(--motion-quick) hover:border-brand hover:bg-brand-wash hover:text-fg",
        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
      )}
      onClick={onClear}
    >
      <RotateCcw size={14} aria-hidden />
      {uiText(lang).clear}
    </button>
  );
}
