"use client";

import * as Dialog from "@/components/ui/dialog";
import * as Select from "@/components/ui/select";
import { selectTriggerClass } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import { tabCountClass } from "@/components/ui/tabs";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  ArrowDownAZ,
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
  Flame,
  Heart,
  Hourglass,
  Library,
  LoaderCircle,
  Search,
  SlidersHorizontal,
  Star,
  TextSearch,
  TrendingUp,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import type { CatalogOption } from "@/integrations/igdb/igdb";
import type { Text } from "@/features/catalog/catalog-filter-definitions";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The search page's filter controls: the toolbar's buttons and chips, the
 * sort menu, and the drawer with what goes in it. Every scope of the search
 * uses these, so "Filtros" opens the same drawer and the sort reads the same
 * on the games tab and on the people tab.
 *
 * They replace the `catalog-filter-*`, `catalog-sort-*` and
 * `catalog-segmented-filter` rules of catalog.css, which drew a centred modal
 * on a desktop, a selected segment and off switches that could not be told
 * apart in the light theme, and a search box wider than the text above it.
 */

/** A [pt-BR, en, es] label in the reader's language. */
export function say(lang: UiLang, text: Text) {
  return tri(lang, text[0], text[1], text[2]);
}

const focusRing =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/** One height for everything on the toolbar, 40px under a finger. */
const toolbarControlClass = cn(
  "inline-flex h-9.5 flex-none items-center gap-2 rounded-10 border px-3 text-12 font-semibold whitespace-nowrap pointer-coarse:h-10",
  "transition-[background-color,border-color,color] duration-(--motion-quick)",
  focusRing,
);

const filtersButtonClass = cn(
  toolbarControlClass,
  "border-control bg-raised text-dim hover:border-line-strong hover:bg-hover hover:text-fg [&>svg]:text-muted",
);

/**
 * A toggle on the toolbar: "Demos", "Lançados", "Jogados". Pressed, it takes
 * the accent's wash and edge, the way a chosen option does in the drawer.
 * The toolbar's own 12px of padding, as "Filtros" and the order have: at
 * 14px the six a signed-in reader has were 24px wider, which Spanish's
 * longer words could not spare beside the rail at 1440px.
 */
export const quickChipClass = cn(
  toolbarControlClass,
  "gap-1.5 rounded-full [&>svg]:flex-none",
  "border-control bg-transparent text-dim hover:border-line-strong hover:text-fg",
  "aria-pressed:border-brand/55 aria-pressed:bg-brand-wash aria-pressed:text-fg",
);

/** The count beside a label, drawn like every count badge on the site. */
export function Count({ value, lang }: { value: number; lang: UiLang }) {
  return (
    <span className={tabCountClass({ count: value })}>
      {value.toLocaleString(lang)}
    </span>
  );
}

/** "Filtros" with how many are on; opens the drawer of its Dialog.Root. */
export function FiltersTrigger({
  lang,
  count,
}: {
  lang: UiLang;
  count: number;
}) {
  return (
    <Dialog.Trigger asChild>
      <button type="button" className={filtersButtonClass} data-ui>
        <SlidersHorizontal size={15} aria-hidden />
        {tri(lang, "Filtros", "Filters", "Filtros")}
        {count > 0 && <Count value={count} lang={lang} />}
      </button>
    </Dialog.Trigger>
  );
}

export type SortOption = { value: string; label: string };

/**
 * The mark of each order, by what it orders by, so "Mais recentes" wears the
 * same one on every tab (and as the library's and the gallery's do). An order
 * this table does not know draws none, which `select-skin.test.mts` would
 * not catch: a new order comes here with its mark.
 */
const SORT_ICONS: Record<string, LucideIcon> = {
  popular: Flame,
  trending: TrendingUp,
  rating: Star,
  votes: UsersRound,
  newest: ArrowDownWideNarrow,
  recent: ArrowDownWideNarrow,
  oldest: ArrowUpNarrowWide,
  hype: Hourglass,
  name: ArrowDownAZ,
  likes: Heart,
  relevance: TextSearch,
  catalog: Library,
};

/** The order of the results, on the right of the toolbar. */
export function SortSelect({
  lang,
  value,
  options,
  onChange,
  className,
}: {
  lang: UiLang;
  value: string;
  options: SortOption[];
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <Select.Root value={value} onValueChange={onChange}>
      {/* The toolbar's height and corners, beside "Filtros". */}
      <Select.Trigger
        className={selectTriggerClass({
          className: cn(
            "h-9.5 min-h-0 justify-between rounded-10 pointer-coarse:h-10 sm:min-w-43",
            className,
          ),
        })}
        aria-label={tri(
          lang,
          "Ordenar resultados",
          "Sort results",
          "Ordenar resultados",
        )}
        data-ui
      >
        <Select.ValueIcon />
        <Select.Value />
        <Select.Icon>
          <ChevronDown size={13} aria-hidden />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="max-h-[min(60dvh,420px)]">
          <Select.Viewport>
            {options.map((option) => {
              const Mark = SORT_ICONS[option.value];
              return (
                <Select.Option
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  icon={Mark && <Mark size={14} aria-hidden />}
                />
              );
            })}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

/**
 * The drawer the "Filtros" button opens: a sheet from the bottom on a phone,
 * a panel down the right edge from 621px, with the results still beside it.
 * Not a centred modal: the filters are a long list read top to bottom, and a
 * card in the middle of a wide screen gave them a third of its height.
 *
 * The head and the foot stay put; only the filters scroll. Nothing applies
 * until "Aplicar filtros", so a half-chosen set never reaches the address.
 */
export function FilterDrawerContent({
  lang,
  canClear,
  onClear,
  note,
  canApply,
  applyLabel,
  onApply,
  className,
  children,
}: {
  lang: UiLang;
  canClear: boolean;
  onClear: () => void;
  note: ReactNode;
  canApply: boolean;
  applyLabel: string;
  onApply: () => void;
  className?: string;
  children: ReactNode;
}) {
  const t = uiText(lang);
  return (
    <Dialog.Portal>
      {/* Against the right edge from 621px: the scrollbar's strip beside
          the drawer takes the drawer's surface, not the veil's grey. */}
      <Dialog.Overlay
        className={dialogBackdropClass(undefined, "drawer")}
        data-catalog-filter-overlay
      />
      <Dialog.Content
        className={cn(
          // Phone: a sheet from the bottom edge, rising from it.
          "fixed inset-x-0 bottom-0 z-(--layer-dialog) flex max-h-[min(85dvh,720px)] flex-col overflow-hidden rounded-t-16 border border-b-0 border-control bg-panel text-fg outline-none",
          "shadow-[0_28px_80px_var(--shadow-modal)]",
          "transition-[opacity,translate] duration-(--motion-normal) ease-(--ease-out)",
          "data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0 data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0",
          // From 621px: the whole height of the window, against its right edge.
          // Its shadow falls to the left, onto the page: cast every way it
          // also greyed the scrollbar's strip beside it in light.
          "sm:top-0 sm:left-auto sm:max-h-none sm:w-[min(440px,calc(100vw-48px))] sm:rounded-none sm:border-0 sm:border-l sm:shadow-[-28px_0_80px_var(--shadow-modal)]",
          "sm:data-[ending-style]:translate-x-6 sm:data-[ending-style]:translate-y-0 sm:data-[starting-style]:translate-x-6 sm:data-[starting-style]:translate-y-0",
          className,
        )}
        aria-describedby={undefined}
        data-catalog-filters
      >
        <header className="flex flex-none items-center justify-between gap-3 border-b border-line py-3 pr-3 pl-4.5 sm:pl-5">
          <Dialog.Title className={dialogTitleClass}>
            {tri(lang, "Filtros", "Filters", "Filtros")}
          </Dialog.Title>
          <div className="flex flex-none items-center gap-1">
            {canClear && (
              <button
                type="button"
                className={cn(
                  "inline-flex min-h-9 items-center rounded-8 px-2.5 text-12 font-semibold text-muted transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg pointer-coarse:min-h-10",
                  focusRing,
                )}
                onClick={onClear}
                data-ui
              >
                {t.clear}
              </button>
            )}
            <Dialog.Close
              className={cn(dialogCloseClass, "m-0")}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">
          {children}
        </div>
        <footer
          className="flex flex-none items-center justify-between gap-3 border-t border-line-strong bg-panel px-4.5 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5 sm:pb-3"
          data-catalog-filter-actions
        >
          <span className="min-w-0 text-11 text-muted">{note}</span>
          <button
            type="button"
            className={dialogActionClass({
              tone: "primary",
              className: "min-h-10 flex-none px-4.5 text-12",
            })}
            disabled={!canApply}
            onClick={onApply}
            data-ui
          >
            {applyLabel}
          </button>
        </footer>
      </Dialog.Content>
    </Dialog.Portal>
  );
}

/**
 * One of the drawer's groups. Its heading stays at the top while the group
 * scrolls under it, so the reader knows where in the long list they are, and
 * says how many of its filters are on.
 */
export function FilterSection({
  lang,
  title,
  count,
  children,
}: {
  lang: UiLang;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className="border-b border-line last:border-b-0"
      data-filter-section
    >
      <h3
        id={id}
        className="sticky top-0 z-1 m-0 flex min-h-11 items-center gap-2 bg-panel px-4.5 text-13 font-[650] tracking-[-0.01em] text-fg sm:px-5"
      >
        {title}
        {count > 0 && <Count value={count} lang={lang} />}
      </h3>
      <div className="grid gap-4 px-4.5 pt-1 pb-4.5 sm:px-5">{children}</div>
    </section>
  );
}

/**
 * The words over a control, and what is worth knowing about its data: "onde
 * informado" where only part of the catalogue says, "estimativa do IGDB"
 * where the number is IGDB's.
 */
export function FilterLabel({
  id,
  children,
  notes = [],
}: {
  id?: string;
  children: ReactNode;
  notes?: string[];
}) {
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span id={id} className="text-12 font-semibold text-dim">
        {children}
      </span>
      <Notes notes={notes} />
    </span>
  );
}

/**
 * What is worth knowing about a filter's data, beside its name, as the
 * site's short states are: "estimativa do IGDB" where the number is
 * IGDB's.
 */
function Notes({ notes }: { notes: string[] }) {
  return notes.map((note) => (
    <span key={note} className={statusPillClass()}>
      {note}
    </span>
  ));
}

export type Choice<V extends string = string> = {
  value: V;
  label: ReactNode;
  /** Said when the label is only a picture. */
  name?: string;
};

/**
 * One value out of a few. "segmented" for two or three short ones that share
 * the row equally; "pills" for more, or longer, which wrap.
 *
 * The look is on a box inside each item, as in Settings; the item lays it
 * out and carries `group` for its checked state.
 */
export function ChoiceGroup<V extends string>({
  label,
  labelledBy,
  notes,
  value,
  options,
  onChange,
  layout = "segmented",
}: {
  /** Drawn over the choices; or name them by a label drawn elsewhere. */
  label?: string;
  labelledBy?: string;
  notes?: string[];
  /** A value no option has leaves them all unticked. */
  value: string;
  options: Choice<V>[];
  onChange: (value: V) => void;
  layout?: "segmented" | "pills";
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-2">
      {label !== undefined && (
        <FilterLabel id={id} notes={notes}>
          {label}
        </FilterLabel>
      )}
      <RadioGroup
        aria-labelledby={labelledBy ?? id}
        value={value}
        onValueChange={(next) => onChange(next as V)}
        className={
          layout === "segmented"
            ? "grid auto-cols-fr grid-flow-col gap-1 rounded-10 border border-edge bg-inset p-1"
            : "flex min-w-0 flex-wrap gap-1.5"
        }
      >
        {options.map((option) => (
          <RadioGroupItem
            key={option.value}
            value={option.value}
            aria-label={option.name}
            className={cn(
              "group min-w-0",
              layout === "segmented" ? "rounded-7" : "rounded-full",
            )}
            data-ui
          >
            <span
              className={cn(
                "flex items-center justify-center gap-1.5 border text-12 transition-[background-color,border-color,color] duration-(--motion-quick)",
                layout === "segmented"
                  ? "min-h-8.5 rounded-7 border-transparent px-2 text-center font-semibold text-muted group-hover:text-fg pointer-coarse:min-h-10"
                  : "min-h-8.5 rounded-full border-control px-3 font-medium whitespace-nowrap text-dim group-hover:border-line-strong group-hover:text-fg pointer-coarse:min-h-10",
                "group-data-checked:border-brand/55 group-data-checked:bg-brand-wash group-data-checked:text-fg",
              )}
            >
              {option.label}
            </span>
          </RadioGroupItem>
        ))}
      </RadioGroup>
    </div>
  );
}

/**
 * A yes-or-no filter as a checked row: the drawer's lists are checkboxes,
 * and so are its single filters, so the whole drawer has one control for
 * "include this".
 */
export function CheckRow({
  checked,
  onChange,
  children,
  notes = [],
  adornment,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: ReactNode;
  notes?: string[];
  adornment?: ReactNode;
}) {
  // Named by its words, not by the note beside them: the box is read as
  // "Na Steam, caixa de seleção", and a note is said after.
  const id = useId();
  return (
    <label className="-mx-2 flex min-h-10 min-w-0 cursor-pointer items-center gap-2.5 rounded-8 px-2 text-12 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg has-[[data-checked]]:text-fg">
      <Checkbox
        checked={checked}
        onCheckedChange={onChange}
        aria-labelledby={id}
      />
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span id={id} className="font-medium">
          {children}
        </span>
        <Notes notes={notes} />
      </span>
      {adornment}
    </label>
  );
}

/** A text box for a whole number, the field look of the rest of the site. */
export const numberFieldClass = cn(
  "h-10 w-full min-w-0 rounded-8 border border-field bg-(--field-fill) px-3 text-13 text-fg outline-none",
  "transition-colors duration-(--motion-quick) placeholder:text-muted hover:not-focus:border-field-hover focus:border-brand-bright",
  "focus-visible:outline-solid focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
  "aria-invalid:border-danger",
);

export function NumberField({
  label,
  value,
  min,
  max,
  placeholder,
  invalid,
  describedBy,
  onChange,
  onEnter,
}: {
  label: string;
  value: number | null;
  min: number;
  max: number;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  onChange: (value: number | null) => void;
  onEnter: () => void;
}) {
  // What an empty box shows, which a step up or down starts from.
  const shown = placeholder === undefined ? NaN : Number(placeholder);
  const start = Number.isFinite(shown)
    ? Math.min(max, Math.max(min, shown))
    : null;
  return (
    <label className="grid min-w-0 gap-1.5 text-11 font-medium text-muted">
      {label}
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value ?? ""}
        placeholder={placeholder}
        enterKeyHint="search"
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={numberFieldClass}
        // Enter applies, as it would in a form. The drawer is not one (its
        // body scrolls between a fixed head and foot), so the box says so.
        onKeyDown={(event) => {
          const step =
            event.key === "ArrowUp" ? 1 : event.key === "ArrowDown" ? -1 : 0;
          if (step && value === null && start !== null) {
            event.preventDefault();
            onChange(Math.min(max, Math.max(min, start + step)));
            return;
          }
          if (event.key !== "Enter") return;
          event.preventDefault();
          onEnter();
        }}
        onChange={(event) => {
          const next =
            event.target.value === "" ? null : Number(event.target.value);
          // The browser's spinner steps an empty box from its minimum (the
          // year's "Até", showing 2026, went to 1950): from the number the
          // box shows instead. Typing, pasting and deleting are input
          // events of their own kind; a step is not.
          const kind = (event.nativeEvent as InputEvent).inputType ?? "";
          if (value === null && next === min && !kind && start !== null) {
            onChange(Math.min(max, start + 1));
            return;
          }
          onChange(next);
        }}
      />
    </label>
  );
}

/** Where a list can search beyond the options the page arrived with. */
export type RemoteOptions =
  "publishers" | "engines" | "franchises" | "collections";

/**
 * A list of options to tick, folded until opened, with a box that searches
 * it. The publishers, engines, franchises and series also search the whole
 * catalogue as the reader types; the rest filter the list they have. A list
 * with something ticked arrives open, so what is chosen is in sight.
 */
export function OptionList<V extends number | string>({
  lang,
  title,
  options,
  valueOf,
  selected,
  onChange,
  remote,
  onPick,
  emptyHint,
  children,
}: {
  lang: UiLang;
  title: string;
  options: CatalogOption[];
  valueOf: (option: CatalogOption) => V;
  selected: V[];
  onChange: (values: V[]) => void;
  remote?: RemoteOptions;
  /**
   * An option ticked from a search of the whole catalogue, which the page
   * did not arrive with: its name, for the chip that will stand for it.
   */
  onPick?: (option: CatalogOption) => void;
  /** Said under the box when there is nothing to show until one types. */
  emptyHint?: string;
  /** Under the list: how the chosen ones combine, or for which role. */
  children?: ReactNode;
}) {
  const t = uiText(lang);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open] = useState(() => selected.length > 0);
  // Ticked from a search, then the search cleared: still listed, by name.
  const [picked, setPicked] = useState<CatalogOption[]>([]);
  const known = useMemo(() => {
    const listed = new Set(options.map(valueOf));
    return [
      ...options,
      ...picked.filter((option) => !listed.has(valueOf(option))),
    ];
  }, [options, picked, valueOf]);
  const normalizedQuery = query.trim();
  const remoteKey =
    remote && normalizedQuery.length >= 2
      ? `${remote}:${normalizedQuery}`
      : null;
  const [remoteAttempt, setRemoteAttempt] = useState(0);
  const [remoteAnswer, setRemoteAnswer] = useState<{
    key: string;
    attempt: number;
    options: CatalogOption[];
    failed: boolean;
  } | null>(null);
  const currentRemote =
    remoteAnswer?.key === remoteKey && remoteAnswer.attempt === remoteAttempt
      ? remoteAnswer
      : null;
  const remotePending = remoteKey !== null && currentRemote === null;
  const remoteFailed = currentRemote?.failed ?? false;
  const remoteOptions = useMemo(
    () => (remoteAnswer?.key === remoteKey ? remoteAnswer.options : []),
    [remoteAnswer, remoteKey],
  );
  useEffect(() => {
    if (!remoteKey) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/igdb/${remote}?q=${encodeURIComponent(normalizedQuery)}`,
          { signal: controller.signal },
        );
        const payload = (await response.json()) as {
          results?: CatalogOption[];
        };
        if (!response.ok || !Array.isArray(payload.results))
          throw new Error("options unavailable");
        if (!controller.signal.aborted)
          setRemoteAnswer({
            key: remoteKey,
            attempt: remoteAttempt,
            options: payload.results,
            failed: false,
          });
      } catch {
        if (!controller.signal.aborted)
          setRemoteAnswer((previous) => ({
            key: remoteKey,
            attempt: remoteAttempt,
            options: previous?.key === remoteKey ? previous.options : [],
            failed: true,
          }));
      }
    }, 280);
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [remoteKey, normalizedQuery, remote, remoteAttempt]);
  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (remote && normalized.length >= 2) return remoteOptions;
    const list = normalized
      ? known.filter((option) =>
          [option.name, option.abbreviation, option.group]
            .filter(Boolean)
            .some((value) => value!.toLocaleLowerCase().includes(normalized)),
        )
      : known;
    // What is ticked stays in the list while the reader searches for more,
    // so it can be unticked where it was ticked.
    const shown = new Set(list.map(valueOf));
    const kept = known.filter(
      (option) =>
        selected.includes(valueOf(option)) && !shown.has(valueOf(option)),
    );
    return [...kept, ...list];
  }, [known, query, remote, remoteOptions, selected, valueOf]);
  const lower = title.toLocaleLowerCase(lang);
  return (
    <details className="group/list -mx-2 min-w-0" open={open} data-filter-list>
      <summary className="flex min-h-10 list-none items-center justify-between gap-2.5 rounded-8 px-2 text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg pointer-coarse:min-h-11 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate">{title}</span>
          {selected.length > 0 && <Count value={selected.length} lang={lang} />}
        </span>
        <ChevronDown
          size={15}
          aria-hidden
          className="flex-none text-muted transition-transform duration-(--motion-quick) group-open/list:rotate-180"
        />
      </summary>
      <div className="grid min-w-0 gap-1.5 px-2 pt-1 pb-2 animate-[catalog-filter-content-in_var(--motion-quick)_var(--ease-out)_both]">
        <label
          className={cn(
            "flex h-9.5 min-w-0 items-center gap-2 rounded-8 border border-field bg-(--field-fill) px-2.5 text-muted transition-colors duration-(--motion-quick) hover:not-focus-within:border-field-hover",
            "has-[:focus-visible]:border-brand-bright has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-1 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-brand-bright",
          )}
          data-filter-search
        >
          <Search size={14} aria-hidden className="flex-none" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={tri(
              lang,
              `Pesquisar em ${lower}`,
              `Search ${lower}`,
              `Buscar en ${lower}`,
            )}
            className="h-full min-w-0 flex-1 border-0 bg-transparent text-12 text-fg outline-none placeholder:text-muted"
          />
        </label>
        {remoteFailed && (
          <LoadError
            lang={lang}
            onRetry={() => setRemoteAttempt((value) => value + 1)}
            what={lower}
          />
        )}
        {/* As wide as the list's heading, its rows padded back in, so their
            boxes sit in the column of the drawer's single checkboxes
            (CheckRow) and their hover is as wide as the heading's. Inset by
            the rows instead, they sat 6px to the right of those. */}
        <div
          className={cn(
            "-mx-2 grid min-w-0 gap-0.5 overscroll-y-contain [scrollbar-width:thin]",
            visible.length > 6 &&
              "h-[min(232px,32dvh)] overflow-y-auto [contain:layout_paint]",
          )}
          data-filter-options
        >
          {visible.map((option) => {
            const value = valueOf(option);
            const checked = selected.includes(value);
            const name = `${listId}-${option.id}`;
            return (
              <label
                key={`${option.id}-${option.name}`}
                className="flex min-h-9 min-w-0 cursor-pointer items-center gap-2.5 rounded-7 px-2 py-1 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg has-[[data-checked]]:text-fg pointer-coarse:min-h-10"
              >
                <Checkbox
                  checked={checked}
                  aria-labelledby={name}
                  onCheckedChange={() => {
                    if (!checked && !known.includes(option)) {
                      setPicked((current) => [...current, option]);
                      onPick?.(option);
                    }
                    onChange(
                      checked
                        ? selected.filter((item) => item !== value)
                        : [...selected, value],
                    );
                  }}
                />
                <span className="grid min-w-0">
                  <span id={name} className="truncate text-12 font-medium">
                    {option.name}
                  </span>
                  {(option.abbreviation || option.group) && (
                    <small className="truncate text-10 text-muted">
                      {[option.abbreviation, option.group]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                  )}
                </span>
              </label>
            );
          })}
          {visible.length === 0 && !remoteFailed && (
            <p className="m-0 flex items-center gap-1.5 px-2 py-2 text-11 text-muted">
              {remotePending ? (
                <>
                  <LoaderCircle className="spin" size={13} aria-hidden />
                  {t.searching}
                </>
              ) : remote && normalizedQuery.length < 2 && emptyHint ? (
                emptyHint
              ) : (
                tri(
                  lang,
                  "Nenhuma opção encontrada.",
                  "No options found.",
                  "No se encontraron opciones.",
                )
              )}
            </p>
          )}
        </div>
        {children}
      </div>
    </details>
  );
}
