"use client";

import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronsUp,
  Layers3,
  ListFilter,
  Search,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import {
  MODERATION_CONTENT_TYPES,
  reportContentLabel,
} from "@/features/moderation/moderation";
import {
  effectiveSort,
  queueFiltered,
  type QueueSort,
  type QueueState,
  type QueueTab,
} from "@/features/moderation/queue-filters";
import {
  MODERATION_REPORT_REASONS,
  reportReasonIcon,
  reportReasonLabel,
} from "@/features/moderation/report-reasons";
import type { ModerationOverview } from "@/features/moderation/types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  consoleButtonClass,
  consoleFieldClass,
  consoleIconButtonClass,
} from "./console-classes";
import { CaseKindIcon } from "./case-row";
import { ConsoleSelect } from "./console-select";

/** A tab of the queue: a state of the cases, or "Meus", the reader's own. */
export type QueueTabId = QueueTab | "MINE";

const ANY = "*";

/** The tab the address is on. */
export function selectedTab(
  state: Pick<QueueState, "status" | "mine">,
): QueueTabId {
  return state.mine ? "MINE" : state.status;
}

/**
 * What narrows the queue: the tabs, a name to look for, and the reason, kind
 * and order. One bar across the list and the case, so on a desktop the case
 * starts level with the list it was picked from; on a phone the filters
 * collapse into a sheet behind one button, where three full-width selects
 * stood between the title and the first report.
 */
export function QueueToolbar({
  lang,
  state,
  overview,
  pending,
  onNavigate,
}: {
  lang: UiLang;
  state: QueueState;
  overview: ModerationOverview | null;
  pending: boolean;
  onNavigate: (next: Partial<QueueState>) => void;
}) {
  const t = uiText(lang);
  const [find, setFind] = useState(state.find);
  // The box follows the address when it changes from outside (a link, the
  // back button, "Limpar filtros"), and keeps what is being typed otherwise.
  const [lastFind, setLastFind] = useState(state.find);
  if (state.find !== lastFind) {
    setLastFind(state.find);
    setFind(state.find);
  }
  const [sheetOpen, setSheetOpen] = useState(false);

  const tabs: { id: QueueTabId; label: string; count: number | null }[] = [
    {
      id: "OPEN",
      label: tri(lang, "Abertos", "Open", "Abiertos"),
      count: overview?.open_cases ?? null,
    },
    {
      id: "REVIEWING",
      label: tri(lang, "Em análise", "In review", "En revisión"),
      count: null,
    },
    // Beside the tabs it narrows: the cases the reader has taken, so what
    // they took and left half done is one click away.
    {
      id: "MINE",
      label: tri(lang, "Meus", "Mine", "Míos"),
      count: overview?.mine_reviewing ?? null,
    },
    {
      id: "RESOLVED",
      label: tri(lang, "Resolvidos", "Resolved", "Resueltos"),
      count: null,
    },
    {
      id: "DISMISSED",
      label: tri(lang, "Descartados", "Dismissed", "Descartados"),
      count: null,
    },
    { id: "ALL", label: t.all, count: null },
  ];
  const current = selectedTab(state);

  function selectTab(id: QueueTabId) {
    onNavigate(
      id === "MINE"
        ? { mine: true, status: "OPEN", page: 1 }
        : { status: id, mine: false, page: 1 },
    );
  }

  const filtered = queueFiltered(state);
  const activeFilters = [state.reason, state.kind, state.sort].filter(
    Boolean,
  ).length;
  const clean = find.trim().replace(/^@+/, "");
  // One character (an emoji counts as one) is no search. Said under the box
  // once Enter is pressed on it, or when the address carries it, rather than
  // Enter doing nothing and the whole queue answering as if it were found.
  const tooShort = [...clean].length === 1;
  const [asked, setAsked] = useState(false);
  const shortHint = tooShort && (asked || find === state.find);
  const hintId = useId();

  const reasonSelect = (className?: string) => (
    <ConsoleSelect
      label={t.reason}
      value={state.reason ?? ANY}
      className={className}
      options={[
        { value: ANY, label: t.all, icon: <Layers3 size={14} aria-hidden /> },
        ...MODERATION_REPORT_REASONS.map((reason) => {
          const Icon = reportReasonIcon(reason);
          return {
            value: reason,
            label: reportReasonLabel(reason, lang),
            icon: <Icon size={14} />,
          };
        }),
      ]}
      onChange={(value) =>
        onNavigate({
          reason: value === ANY ? null : (value as QueueState["reason"]),
          page: 1,
        })
      }
    />
  );
  const kindSelect = (className?: string) => (
    <ConsoleSelect
      label={tri(lang, "Tipo", "Kind", "Tipo")}
      value={state.kind ?? ANY}
      className={className}
      options={[
        { value: ANY, label: t.all, icon: <Layers3 size={14} aria-hidden /> },
        ...MODERATION_CONTENT_TYPES.map((kind) => ({
          value: kind,
          label: reportContentLabel(kind, lang),
          icon: <CaseKindIcon kind={kind} size={14} />,
        })),
      ]}
      onChange={(value) =>
        onNavigate({
          kind: value === ANY ? null : (value as QueueState["kind"]),
          page: 1,
        })
      }
    />
  );
  const sortSelect = (className?: string) => (
    <ConsoleSelect
      label={tri(lang, "Ordem", "Order", "Orden")}
      value={effectiveSort(state)}
      className={className}
      options={[
        {
          value: "priority",
          label: tri(lang, "Prioridade", "Priority", "Prioridad"),
          icon: <ChevronsUp size={14} aria-hidden />,
        },
        {
          value: "oldest",
          label: tri(lang, "Mais antigos", "Oldest", "Más antiguos"),
          icon: <ArrowUpNarrowWide size={14} aria-hidden />,
        },
        {
          value: "newest",
          label: t.newest,
          icon: <ArrowDownWideNarrow size={14} aria-hidden />,
        },
      ]}
      onChange={(value) => onNavigate({ sort: value as QueueSort, page: 1 })}
    />
  );
  const clearFilters = () =>
    onNavigate({ reason: null, kind: null, sort: null, find: "", page: 1 });

  return (
    <div className="min-w-0 border-b border-line" data-queue-toolbar>
      <div
        className={tabBarClass({ className: "border-b-0 px-1 sm:px-1.5" })}
        role="tablist"
        aria-label={tri(
          lang,
          "Filtrar casos por estado",
          "Filter cases by state",
          "Filtrar casos por estado",
        )}
      >
        {tabs.map(({ id, label, count }, index) => (
          <button
            type="button"
            role="tab"
            key={id}
            aria-selected={current === id}
            className={tabClass({ className: "px-3" })}
            data-ui
            tabIndex={current === id ? 0 : -1}
            onClick={() => selectTab(id)}
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              event.preventDefault();
              const target =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : (index +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        tabs.length) %
                      tabs.length;
              selectTab(tabs[target].id);
              // Focus moves with the selection. It stayed on the tab the
              // arrow was pressed on, so every further arrow counted from
              // there again and landed on the same neighbour.
              event.currentTarget.parentElement
                ?.querySelectorAll<HTMLElement>('[role="tab"]')
                [target]?.focus();
            }}
          >
            {label}
            {count !== null && count > 0 && (
              <b className={tabCountClass()}>{count.toLocaleString(lang)}</b>
            )}
          </button>
        ))}
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-line px-2.5 py-2 sm:px-3">
        <form
          role="search"
          className="flex min-w-0 flex-1 basis-44 items-center"
          onSubmit={(event) => {
            event.preventDefault();
            if (tooShort) {
              setAsked(true);
              return;
            }
            onNavigate({ find: clean, page: 1 });
          }}
        >
          <label className="relative flex min-w-0 flex-1 items-center">
            <Search
              size={14}
              aria-hidden
              className="pointer-events-none absolute left-3 text-muted"
            />
            <input
              type="search"
              value={find}
              maxLength={33}
              onChange={(event) => {
                setFind(event.target.value);
                setAsked(false);
              }}
              aria-describedby={hintId}
              aria-label={tri(
                lang,
                "Buscar por autor ou denunciante",
                "Search by author or reporter",
                "Buscar por autor o denunciante",
              )}
              placeholder={tri(
                lang,
                "@autor ou denunciante",
                "@author or reporter",
                "@autor o denunciante",
              )}
              className={cn(
                consoleFieldClass,
                "min-h-9 py-0 pr-9 pl-8.5 text-12 pointer-coarse:min-h-10 [&::-webkit-search-cancel-button]:hidden",
              )}
            />
            {find && (
              <button
                type="button"
                className={consoleIconButtonClass(
                  "absolute right-0.5 size-8 pointer-coarse:size-9",
                )}
                aria-label={t.clearSearch}
                data-ui
                onClick={() => {
                  setFind("");
                  if (state.find) onNavigate({ find: "", page: 1 });
                }}
              >
                <X size={14} aria-hidden />
              </button>
            )}
          </label>
        </form>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:hidden">
          {reasonSelect("max-w-56")}
          {kindSelect("max-w-52")}
          {sortSelect("max-w-52")}
        </div>
        <button
          type="button"
          className={consoleButtonClass({ className: "sm:hidden" })}
          aria-haspopup="dialog"
          data-ui
          onClick={() => setSheetOpen(true)}
        >
          <ListFilter size={14} aria-hidden />
          {tri(lang, "Filtros", "Filters", "Filtros")}
          {activeFilters > 0 && (
            <b className={tabCountClass()}>{activeFilters}</b>
          )}
        </button>
        {filtered && (
          <button
            type="button"
            className={consoleButtonClass({
              tone: "quiet",
              className: "max-sm:hidden",
            })}
            disabled={pending}
            data-ui
            onClick={clearFilters}
          >
            {t.clearFilters}
          </button>
        )}
        {/* Under the whole row. Always in the page, so a screen reader hears
            it when it fills. */}
        <p
          id={hintId}
          className="m-0 basis-full text-11 text-muted empty:hidden"
          role="status"
        >
          {shortHint
            ? tri(
                lang,
                "Digite pelo menos 2 caracteres para buscar.",
                "Type at least 2 characters to search.",
                "Escribe al menos 2 caracteres para buscar.",
              )
            : null}
        </p>
      </div>

      <Dialog.Root open={sheetOpen} onOpenChange={setSheetOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
            <header className={dialogHeaderClass}>
              <Dialog.Title className={dialogTitleClass}>
                {tri(lang, "Filtros", "Filters", "Filtros")}
              </Dialog.Title>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>
            <div className="grid min-w-0 gap-2">
              {reasonSelect("w-full min-h-11")}
              {kindSelect("w-full min-h-11")}
              {sortSelect("w-full min-h-11")}
            </div>
            <footer className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={consoleButtonClass({ className: "min-h-11" })}
                disabled={!filtered}
                data-ui
                onClick={clearFilters}
              >
                {t.clearFilters}
              </button>
              <Dialog.Close
                className={consoleButtonClass({
                  tone: "solid",
                  className: "min-h-11",
                })}
                data-ui
              >
                {tri(lang, "Ver os casos", "Show the cases", "Ver los casos")}
              </Dialog.Close>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
