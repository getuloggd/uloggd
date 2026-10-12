"use client";

import { Inbox, SearchX, ShieldCheck } from "lucide-react";
import type { ReactNode, Ref } from "react";
import { Pagination } from "@/components/shared/pagination";
import { Checkbox } from "@/components/ui/checkbox";
import {
  queueFiltered,
  type QueueState,
} from "@/features/moderation/queue-filters";
import type { ModerationCase } from "@/features/moderation/types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BulkBar, type BulkMove } from "./bulk-bar";
import { CASE_ROW_GRID, CaseRow } from "./case-row";
import { consoleButtonClass } from "./console-classes";

/**
 * The queue as a list of cases: a header that counts them (and picks them
 * all), the rows, the pager, and what to say when there is nothing.
 *
 * In the pane beside the case on a desktop it scrolls on its own, so the
 * case and the filters stay where they are while the list moves.
 */
export function CaseList({
  lang,
  state,
  rows,
  total,
  page,
  pageCount,
  navigating,
  now,
  selectedKey,
  checked,
  isCheckable,
  hrefFor,
  onOpen,
  onCheck,
  onCheckAll,
  onPage,
  onNavigate,
  onAudit,
  listRef,
  bulk,
}: {
  lang: UiLang;
  state: QueueState;
  rows: ModerationCase[];
  total: number;
  page: number;
  pageCount: number;
  navigating: boolean;
  now: number;
  selectedKey: string | null;
  checked: ReadonlySet<string>;
  isCheckable: (item: ModerationCase) => boolean;
  hrefFor: (key: string) => string;
  onOpen: (key: string) => void;
  onCheck: (key: string, checked: boolean, range: boolean) => void;
  onCheckAll: (checked: boolean) => void;
  onPage: (page: number) => void;
  onNavigate: (next: Partial<QueueState>) => void;
  onAudit: () => void;
  listRef: Ref<HTMLDivElement>;
  bulk: {
    cases: number;
    reports: number;
    note: string;
    onNote: (note: string) => void;
    pending: BulkMove | null;
    busy: boolean;
    onDecide: (move: BulkMove) => void;
    onCancel: () => void;
  };
}) {
  const t = uiText(lang);
  const checkable = rows.filter(isCheckable);
  const pickedHere = checkable.filter((item) => checked.has(item.case_key));
  const filtered = queueFiltered(state);

  return (
    <div
      className="@container/list flex min-h-0 min-w-0 flex-col lg:overflow-y-auto lg:overscroll-contain"
      ref={listRef}
      tabIndex={-1}
      data-pagination-scope
      data-case-list
    >
      <span aria-hidden data-pagination-start />
      {bulk.cases > 0 && (
        <div className="sticky top-0 z-1 hidden lg:block">
          <BulkBar lang={lang} variant="inline" {...bulk} />
        </div>
      )}
      <div
        className={cn(
          "grid min-h-10 min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center border-b border-line text-11 text-muted",
          bulk.cases > 0 && "lg:hidden",
        )}
      >
        <label
          className={cn(
            "grid w-10 place-items-center self-stretch pl-1",
            checkable.length ? "cursor-pointer" : "invisible",
          )}
        >
          <Checkbox
            checked={
              checkable.length > 0 && pickedHere.length === checkable.length
            }
            indeterminate={
              pickedHere.length > 0 && pickedHere.length < checkable.length
            }
            disabled={!checkable.length}
            onCheckedChange={(next) => onCheckAll(Boolean(next))}
            aria-label={tri(
              lang,
              "Selecionar os casos desta página",
              "Select the cases on this page",
              "Seleccionar los casos de esta página",
            )}
          />
        </label>
        {/* The count heads the title column, and once the list is wide
            enough for columns the other columns are named beside it. */}
        <div
          className={cn(CASE_ROW_GRID, "min-w-0 items-center py-2 pr-3 pl-0.5")}
        >
          <span />
          <span className="col-span-2 truncate tabular-nums @2xl/list:col-span-1">
            {total === 1
              ? tri(lang, "1 caso", "1 case", "1 caso")
              : tri(
                  lang,
                  `${total.toLocaleString(lang)} casos`,
                  `${total.toLocaleString(lang)} cases`,
                  `${total.toLocaleString(lang)} casos`,
                )}
          </span>
          <span aria-hidden className="hidden truncate @2xl/list:block">
            {t.reason}
          </span>
          <span aria-hidden className="hidden truncate @2xl/list:block">
            {tri(lang, "Den.", "Rep.", "Den.")}
          </span>
          <span aria-hidden className="hidden truncate @2xl/list:block">
            {tri(lang, "Autor", "Author", "Autor")}
          </span>
          <span
            aria-hidden
            className="hidden truncate text-right @2xl/list:block"
          >
            {tri(lang, "Espera", "Wait", "Espera")}
          </span>
          <span aria-hidden className="hidden @2xl/list:block" />
        </div>
      </div>

      <div
        className={cn(
          "relative min-w-0 transition-opacity duration-(--motion-quick)",
          navigating && "opacity-60",
        )}
        aria-busy={navigating}
      >
        {navigating && (
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-0.5 animate-pulse bg-brand"
          />
        )}
        {rows.length === 0 ? (
          <EmptyQueue
            lang={lang}
            state={state}
            filtered={filtered}
            onNavigate={onNavigate}
            onAudit={onAudit}
          />
        ) : (
          <ul className="m-0 min-w-0 list-none p-0">
            {rows.map((item) => (
              <CaseRow
                key={item.case_key}
                item={item}
                lang={lang}
                now={now}
                selected={item.case_key === selectedKey}
                checked={checked.has(item.case_key)}
                checkable={isCheckable(item)}
                href={hrefFor(item.case_key)}
                onOpen={() => onOpen(item.case_key)}
                onCheck={(on, range) => onCheck(item.case_key, on, range)}
              />
            ))}
          </ul>
        )}
      </div>

      <div className="px-3 pb-4">
        <Pagination
          jump={false}
          page={page}
          totalPages={pageCount}
          pending={navigating}
          lang={lang}
          onGo={onPage}
        />
      </div>
    </div>
  );
}

/**
 * Nothing to list, said for what it is, with the next useful place: an empty
 * queue points at what was decided, an empty "Meus" at the open cases, and
 * filters that match nothing offer to be cleared. A search that found
 * nothing is not a success, so it does not get the success mark.
 */
function EmptyQueue({
  lang,
  state,
  filtered,
  onNavigate,
  onAudit,
}: {
  lang: UiLang;
  state: QueueState;
  filtered: boolean;
  onNavigate: (next: Partial<QueueState>) => void;
  onAudit: () => void;
}) {
  const t = uiText(lang);
  const toOpen = (
    <button
      type="button"
      className={consoleButtonClass({ size: "sm" })}
      data-ui
      onClick={() => onNavigate({ mine: false, status: "OPEN", page: 1 })}
    >
      {tri(lang, "Ver os abertos", "Show open cases", "Ver los abiertos")}
    </button>
  );
  let icon: ReactNode = <Inbox size={20} aria-hidden className="text-muted" />;
  let text: string;
  let actions: ReactNode = null;
  if (filtered) {
    icon = <SearchX size={20} aria-hidden className="text-muted" />;
    text = tri(
      lang,
      "Nenhum caso com estes filtros.",
      "No cases match these filters.",
      "Ningún caso con estos filtros.",
    );
    actions = (
      <button
        type="button"
        className={consoleButtonClass({ size: "sm" })}
        data-ui
        onClick={() =>
          onNavigate({
            reason: null,
            kind: null,
            sort: null,
            find: "",
            page: 1,
          })
        }
      >
        {t.clearFilters}
      </button>
    );
  } else if (state.mine) {
    text = tri(
      lang,
      "Nenhum caso em análise com você.",
      "You have no cases in review.",
      "No tienes casos en revisión.",
    );
    actions = toOpen;
  } else if (state.status === "OPEN") {
    icon = <ShieldCheck size={20} aria-hidden className="text-success" />;
    text = tri(
      lang,
      "Nada aberto. A fila está limpa.",
      "Nothing open. The queue is clear.",
      "Nada abierto. La cola está limpia.",
    );
    actions = (
      <>
        <button
          type="button"
          className={consoleButtonClass({ size: "sm" })}
          data-ui
          onClick={() => onNavigate({ status: "RESOLVED", page: 1 })}
        >
          {tri(
            lang,
            "Ver os resolvidos",
            "Show resolved cases",
            "Ver los resueltos",
          )}
        </button>
        <button
          type="button"
          className={consoleButtonClass({ size: "sm", tone: "quiet" })}
          data-ui
          onClick={onAudit}
        >
          {tri(
            lang,
            "Abrir a auditoria",
            "Open the audit log",
            "Abrir la auditoría",
          )}
        </button>
      </>
    );
  } else if (state.status === "REVIEWING") {
    text = tri(
      lang,
      "Ninguém está analisando um caso agora.",
      "Nobody is reviewing a case right now.",
      "Nadie está revisando un caso ahora.",
    );
    actions = toOpen;
  } else if (state.status === "RESOLVED") {
    text = tri(
      lang,
      "Nenhum caso resolvido ainda.",
      "No resolved cases yet.",
      "Ningún caso resuelto todavía.",
    );
  } else if (state.status === "DISMISSED") {
    text = tri(
      lang,
      "Nenhum caso descartado ainda.",
      "No dismissed cases yet.",
      "Ningún caso descartado todavía.",
    );
  } else {
    text = tri(
      lang,
      "Nenhum caso ainda.",
      "No cases yet.",
      "Ningún caso todavía.",
    );
  }
  return (
    <div
      className="grid min-h-48 place-items-center content-center gap-3 px-5 py-10 text-center"
      data-empty-queue
    >
      {icon}
      <p className="m-0 max-w-72 text-13 leading-normal text-dim">{text}</p>
      {actions && (
        <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      )}
    </div>
  );
}
