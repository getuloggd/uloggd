"use client";

import { Keyboard, MousePointerClick, RefreshCw, Undo2, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { Tooltip } from "@/components/ui/tooltip";
import {
  caseBelongsToQueue,
  decidedCases,
  isOpenStatus,
} from "@/features/moderation/cases";
import { MODERATION_CASE_ACTION_LIMIT } from "@/features/moderation/moderation";
import {
  mayDecideReport,
  type QueueState,
} from "@/features/moderation/queue-filters";
import type { QueueData } from "@/features/moderation/server/console-read";
import {
  triageAction,
  type TriageAction,
} from "@/features/moderation/triage-keys";
import type {
  ModerationCase,
  ModerationCaseDetail,
  ModerationParty,
  ProfileAction,
  Removal,
  RemovalOutcome,
} from "@/features/moderation/types";
import { useNow } from "@/shared/hooks/use-now";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BulkBar, type BulkMove } from "./bulk-bar";
import { CaseDetail, type CaseMove } from "./case-detail";
import { CaseList } from "./case-list";
import { CaseSheet } from "./case-sheet";
import { consoleButtonClass, consolePanelClass } from "./console-classes";
import {
  ModerationDialogs,
  type ActionTarget,
  type ProfileTarget,
  type RemovalTarget,
} from "./moderation-dialogs";
import { OverviewStrip } from "./overview-strip";
import { QueueToolbar } from "./queue-toolbar";
import { useCaseDecisions } from "./use-case-decisions";
import { useWideConsole } from "./use-wide-console";

type Detail = { detail: ModerationCaseDetail; stale: boolean };

/** Marks a case as in some state (being read, failed, missing), or not. */
function toggle(
  set: Dispatch<SetStateAction<Set<string>>>,
  key: string,
  on: boolean,
) {
  set((current) => {
    if (current.has(key) === on) return current;
    const next = new Set(current);
    if (on) next.add(key);
    else next.delete(key);
    return next;
  });
}

/** Whether the reader asked for less motion, either way they can ask. */
function reducedMotion() {
  return (
    document.documentElement.dataset.reduceMotion === "true" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/**
 * The reports view: the numbers, the filters, the list of cases and the case
 * open beside it (over it, on a phone), and every decision made from them.
 *
 * Reads only what it draws: the page sends the overview, one page of cases
 * and, when the address names one, that case in full. Opening a case puts it
 * in the address, and its row draws its head while the page reads it.
 */
export function QueueView({
  lang,
  state,
  selectedKey,
  addressKey,
  choosing,
  onChoose,
  data,
  hidden,
  actorRole,
  viewerId,
  me,
  navigating,
  arrived,
  dialogOpen,
  addressFor,
  onNavigate,
  onRefresh,
  onAccounts,
  onAudit,
  onHelp,
  sectionRef,
}: {
  lang: UiLang;
  /** The address as the server last read it. */
  state: QueueState;
  /** The case open: the one the address names, or the one just picked. */
  selectedKey: string | null;
  /** The case the address names, as the router has it. */
  addressKey: string | null;
  /** A pick is on its way into the address. */
  choosing: boolean;
  /**
   * Opens a case (or closes the open one, with null) by writing it into the
   * address; "step" waits until keyboard stepping stops.
   */
  onChoose: (key: string | null, how: "now" | "step") => void;
  data: QueueData;
  hidden: boolean;
  actorRole: "MODERATOR" | "ADMIN";
  viewerId: string;
  me: NonNullable<ModerationParty>;
  navigating: boolean;
  /** Reports filed since the page was read, from the poll. */
  arrived: number;
  /** Something modal of the console's own (the "?" panel) is open. */
  dialogOpen: boolean;
  addressFor: (next: Partial<QueueState>) => string;
  onNavigate: (next: Partial<QueueState>) => void;
  onRefresh: () => void;
  onAccounts: (handle: string) => void;
  onAudit: () => void;
  onHelp: () => void;
  sectionRef: RefObject<HTMLElement | null>;
}) {
  const t = uiText(lang);
  const wide = useWideConsole();
  const now = useNow();
  const listRef = useRef<HTMLDivElement>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rowFocus = useRef<HTMLElement | null>(null);
  // Where keyboard focus goes when the list is next drawn: the first of these
  // cases still on it, or the list itself.
  const focusNext = useRef<string[] | null>(null);

  // --- which case is open -------------------------------------------------
  // The address says which case is open (`?case=`, or `?report=`, which the
  // page maps to its case), and it changes through the router alone. It used
  // to be rewritten with `history.replaceState`, which in this Next is a
  // restore: the router renders the page it last had for that address from
  // its back/forward cache, and drops a refresh still on its way. Closing a
  // decided case put the page from before the decision back, with the case
  // open again, and the refresh that would have said otherwise never landed.
  // The console owns which case is open (`selectedKey`) and writes it into
  // the address (`onChoose`); this draws it.
  // The sheet a phone shows the case in; a desktop draws it beside the list.
  // An address that opens a case from outside (an audit line, the back
  // button) opens the sheet too.
  const [sheetWanted, setSheetWanted] = useState(Boolean(addressKey));
  const [lastAddressKey, setLastAddressKey] = useState(addressKey);
  if (addressKey !== lastAddressKey) {
    setLastAddressKey(addressKey);
    if (addressKey && !choosing) setSheetWanted(true);
  }
  const sheetOpen = !wide && sheetWanted && Boolean(selectedKey);

  // --- what has been read of each case ---------------------------------------
  // The case is read with the page, for the address that names it; each read
  // is kept, so a case opened before draws at once when it is opened again.
  const initial = data.selected;
  const [details, setDetails] = useState<Map<string, Detail>>(() =>
    initial?.detail
      ? new Map([[initial.key, { detail: initial.detail, stale: false }]])
      : new Map(),
  );
  const [failed, setFailed] = useState<Set<string>>(
    () => new Set(initial?.failed ? [initial.key] : []),
  );
  const [missing, setMissing] = useState<Set<string>>(
    () => new Set(initial?.missing ? [initial.key] : []),
  );
  const [lastSelected, setLastSelected] = useState(data.selected);
  if (data.selected !== lastSelected) {
    setLastSelected(data.selected);
    const one = data.selected;
    if (one) {
      if (one.detail)
        setDetails((current) =>
          new Map(current).set(one.key, { detail: one.detail!, stale: false }),
        );
      toggle(setMissing, one.key, one.missing);
      toggle(setFailed, one.key, one.failed);
    }
  }

  /** A case whose read has not come yet: drawn from its row meanwhile. */
  const waitingFor = (key: string) =>
    !details.has(key) && !missing.has(key) && !failed.has(key);

  // --- this session's decisions -------------------------------------------------
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const lastChecked = useRef<string | null>(null);
  const [bulkNote, setBulkNote] = useState("");
  const [drafts, setDrafts] = useState<Map<string, string>>(() => new Map());
  const [noteOpen, setNoteOpen] = useState(false);
  const [profileTarget, setProfileTarget] = useState<
    (ProfileTarget & { caseKey: string }) | null
  >(null);
  const [removal, setRemoval] = useState<
    (RemovalTarget & { caseKey: string }) | null
  >(null);

  const decisions = useCaseDecisions({
    lang,
    state,
    cases: data.cases,
    readAt: data.readAt ?? null,
    me,
    viewerId,
    onLeave: (key, keepIfStays) => leave(key, keepIfStays),
  });

  // The rows as they stand: what the server sent, with this session's
  // decisions drawn over it, minus anything that no longer belongs to this tab.
  const rows = useMemo(
    () =>
      decidedCases(data.cases, decisions.decisions, me).filter((item) =>
        caseBelongsToQueue(state, item),
      ),
    [data.cases, decisions.decisions, me, state],
  );

  // The open case as it stands: its row, or what was read of it when the
  // list does not hold it (a resolved case opened from the audit log).
  const cached = selectedKey ? (details.get(selectedKey) ?? null) : null;
  const selectedItem = useMemo(() => {
    if (!selectedKey) return null;
    const row = rows.find((item) => item.case_key === selectedKey);
    if (row) return row;
    const fromRead = data.cases.find((item) => item.case_key === selectedKey);
    const base = fromRead ?? cached?.detail.case ?? null;
    return base ? decidedCases([base], decisions.decisions, me)[0] : null;
  }, [selectedKey, rows, data.cases, cached, decisions.decisions, me]);

  // Whether the reader may decide a case, by the database's own rule, with
  // the account's role from its record or its party.
  const mayDecide = useCallback(
    (item: ModerationCase) => {
      const record = details.get(item.case_key)?.detail.author_record ?? null;
      const role = record?.role ?? item.author?.role ?? null;
      return mayDecideReport(item, role, viewerId, actorRole);
    },
    [details, viewerId, actorRole],
  );
  const isCheckable = useCallback(
    (item: ModerationCase) => isOpenStatus(item.status) && mayDecide(item),
    [mayDecide],
  );
  const picked = rows.filter(
    (item) => checked.has(item.case_key) && isCheckable(item),
  );
  const pickedReports = picked.reduce(
    (sum, item) => sum + item.report_ids.length,
    0,
  );

  // --- moving around ------------------------------------------------------------
  const hrefFor = useCallback(
    (key: string) => addressFor({ caseKey: key, report: null }),
    [addressFor],
  );

  function openCase(
    key: string,
    focus: "row" | "detail" | null = null,
    how: "now" | "step" = "now",
  ) {
    setSheetWanted(true);
    setNoteOpen(false);
    // Into the address, which the router reads with the case in it; the row
    // draws the case's head meanwhile.
    onChoose(key, how);
    if (focus === "row") focusRow(key);
    if (focus === "detail")
      requestAnimationFrame(() => headingRef.current?.focus());
  }

  function closeCase() {
    setSheetWanted(false);
    onChoose(null, "now");
  }

  function rowElement(key: string) {
    return listRef.current?.querySelector<HTMLElement>(
      `[data-case-key="${CSS.escape(key)}"] [data-case-row]`,
    );
  }

  function focusRow(key: string) {
    const row = rowElement(key);
    if (!row) return;
    rowFocus.current = row;
    row.focus({ preventScroll: true });
    row.scrollIntoView({
      block: "nearest",
      behavior: reducedMotion() ? "instant" : "smooth",
    });
  }

  /** The case that takes this one's place when it leaves the list, if any. */
  function neighbour(key: string) {
    const index = rows.findIndex((item) => item.case_key === key);
    if (index < 0) return null;
    return (rows[index + 1] ?? rows[index - 1])?.case_key ?? null;
  }

  /**
   * A decided case leaves the tab: on a desktop the next one opens in its
   * place, the way a triage queue is worked; on a phone the sheet closes onto
   * the list, with focus on the case that took its row. A refusal may or may
   * not take the case away, so focus stays on it if it stays.
   */
  function leave(key: string, keepIfStays: boolean) {
    const next = neighbour(key);
    if (keepIfStays) {
      focusNext.current = [key, ...(next ? [next] : [])];
      // On a phone the alert is at the foot of the list, under the sheet:
      // the sheet makes way for it.
      if (!wide && selectedKey === key) closeCase();
      return;
    }
    focusNext.current = next ? [next] : [];
    setChecked((current) => {
      if (!current.has(key)) return current;
      const copy = new Set(current);
      copy.delete(key);
      return copy;
    });
    setDetails((current) => {
      const one = current.get(key);
      return one ? new Map(current).set(key, { ...one, stale: true }) : current;
    });
    if (selectedKey !== key) return;
    if (wide && next) openCase(next);
    else closeCase();
  }

  // After a case leaves the list, keyboard focus goes to the one that took
  // its place instead of falling to the page.
  useEffect(() => {
    const wanted = focusNext.current;
    if (!wanted) return;
    focusNext.current = null;
    const list = listRef.current;
    const row = wanted
      .map((key) =>
        list?.querySelector<HTMLElement>(
          `[data-case-key="${CSS.escape(key)}"] [data-case-row]`,
        ),
      )
      .find(Boolean);
    (row ?? list)?.focus({ preventScroll: false });
  }, [rows]);

  /**
   * The tabs, filters and pager. The tabs and filters stay where they are:
   * changing a tab scrolled them out of view, the list's start brought to
   * the top past them. On a desktop the list scrolls in its own pane, back
   * to its start; on a phone the bar is brought back only if it had gone.
   */
  function navigateQueue(next: Partial<QueueState>) {
    setChecked(new Set());
    onNavigate(next);
    if (wide) listRef.current?.scrollTo({ top: 0 });
    else {
      const bar = toolbarRef.current;
      if (bar && bar.getBoundingClientRect().top < 0)
        bar.scrollIntoView({
          block: "start",
          behavior: reducedMotion() ? "instant" : "smooth",
        });
    }
  }

  // --- checking cases --------------------------------------------------------------
  function check(key: string, on: boolean, range: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      const from =
        range && lastChecked.current
          ? rows.findIndex((item) => item.case_key === lastChecked.current)
          : -1;
      const to = rows.findIndex((item) => item.case_key === key);
      if (from >= 0 && to >= 0) {
        const [a, b] = from < to ? [from, to] : [to, from];
        for (const item of rows.slice(a, b + 1))
          if (isCheckable(item)) {
            if (on) next.add(item.case_key);
            else next.delete(item.case_key);
          }
      } else if (on) next.add(key);
      else next.delete(key);
      return next;
    });
    lastChecked.current = key;
  }

  async function decideBulk(move: BulkMove) {
    const done = await decisions.decideSelected(
      picked,
      move,
      bulkNote.trim() || null,
    );
    if (done) {
      setBulkNote("");
      setChecked(new Set());
    }
  }

  // --- deciding the open case ----------------------------------------------------------
  const draft = selectedKey ? (drafts.get(selectedKey) ?? "") : "";
  function setDraft(text: string) {
    if (!selectedKey) return;
    const key = selectedKey;
    setDrafts((current) => new Map(current).set(key, text));
  }

  async function decideOpen(move: CaseMove) {
    if (!selectedItem) return;
    const note = draft.trim() || null;
    const done = await decisions.decideCase(
      selectedItem,
      cached && !cached.stale ? cached.detail.reports : null,
      move,
      move === "RESOLVED" || move === "DISMISSED" ? note : null,
    );
    if (done && (move === "RESOLVED" || move === "DISMISSED")) {
      setDrafts((current) => {
        const next = new Map(current);
        next.delete(selectedItem.case_key);
        return next;
      });
      setNoteOpen(false);
    }
  }

  /**
   * A sanction or a removal names the case's open reports, up to
   * `MODERATION_CASE_ACTION_LIMIT`, which the database resolves with it in one
   * transaction; a case reported by a bigger crowd has the rest resolved
   * right after (`resolveRest`), so it still closes in one action.
   */
  function act(account: ActionTarget, action: ProfileAction) {
    if (!selectedItem) return;
    const open = isOpenStatus(selectedItem.status)
      ? selectedItem.report_ids
      : [];
    setProfileTarget({
      profile: account,
      action,
      reports: open.length
        ? open.slice(0, MODERATION_CASE_ACTION_LIMIT)
        : undefined,
      rest: open.slice(MODERATION_CASE_ACTION_LIMIT),
      reasons: selectedItem.reasons.map((one) => one.reason),
      caseKey: selectedItem.case_key,
    });
  }

  function remove(next: Removal) {
    if (!selectedItem) return;
    setRemoval({
      removal: {
        ...next,
        reports: next.reports.slice(0, MODERATION_CASE_ACTION_LIMIT),
      },
      rest: next.reports.slice(MODERATION_CASE_ACTION_LIMIT),
      note: draft.trim() || null,
      context: {
        target: cached?.detail.case.target ?? selectedItem.target,
        reasons: selectedItem.reasons,
      },
      caseKey: selectedItem.case_key,
    });
  }

  function markStale(key: string) {
    setDetails((current) => {
      const one = current.get(key);
      return one ? new Map(current).set(key, { ...one, stale: true }) : current;
    });
  }

  /**
   * After a warning or a suspension. The case is decided only when the
   * database says its reports are: the ones named, resolved with the action,
   * and any past those, resolved after it.
   */
  async function afterSanction(
    target: (ProfileTarget & { caseKey: string }) | null,
    action: ProfileAction,
    report: string | null,
    reason: string | null,
    at: string | null,
  ) {
    const key = target?.caseKey;
    // RESOLVED: none of the reports it named is open any more, which is
    // what an applied action leaves (`namedReportsStatus`).
    let resolved = Boolean(key) && report === "RESOLVED";
    let committed = at;
    if (key && resolved && target?.rest?.length) {
      const rest = await decisions.resolveRest(key, target.rest, reason);
      resolved = rest.closed;
      committed = rest.at ?? at;
    }
    if (key && resolved) decisions.land(key, "RESOLVED", null, committed);
    decisions.announce(
      resolved
        ? tri(
            lang,
            action === "BAN"
              ? "Conta suspensa e caso resolvido."
              : "Aviso enviado e caso resolvido.",
            action === "BAN"
              ? "Account suspended and case resolved."
              : "Warning sent and case resolved.",
            action === "BAN"
              ? "Cuenta suspendida y caso resuelto."
              : "Aviso enviado y caso resuelto.",
          )
        : tri(lang, "Ação aplicada.", "Action applied.", "Acción aplicada."),
    );
    if (key) markStale(key);
    decisions.refreshQueue();
  }

  /** After a removal or a spoiler mark, by the same rule. */
  async function afterRemoval(
    target: (RemovalTarget & { caseKey: string }) | null,
    done: Removal,
    note: string | null,
    outcome: RemovalOutcome,
  ) {
    const key = target?.caseKey;
    // A removal of something already down changes nothing, and its reports
    // may still be open: resolved only when the database says they are.
    let resolved = Boolean(key) && outcome.report === "RESOLVED";
    let committed = outcome.at ?? null;
    if (key && resolved && target?.rest?.length) {
      const rest = await decisions.resolveRest(key, target.rest, note);
      resolved = rest.closed;
      committed = rest.at ?? committed;
    }
    if (key && resolved) decisions.land(key, "RESOLVED", note, committed);
    decisions.announce(removalMessage(done, outcome));
    if (key) markStale(key);
    decisions.refreshQueue();
  }

  function removalMessage(done: Removal, outcome: RemovalOutcome) {
    const spoiler = done.kind === "SPOILER";
    const what = outcome.changed
      ? spoiler
        ? tri(
            lang,
            "Marcado como spoiler.",
            "Marked as a spoiler.",
            "Marcado como spoiler.",
          )
        : tri(
            lang,
            "Conteúdo removido.",
            "Content removed.",
            "Contenido quitado.",
          )
      : spoiler
        ? tri(
            lang,
            "Já estava marcado como spoiler.",
            "It was already marked as a spoiler.",
            "Ya estaba marcado como spoiler.",
          )
        : tri(
            lang,
            "Este conteúdo já tinha sido removido.",
            "This content had already been removed.",
            "Este contenido ya se había quitado.",
          );
    const stillOpen =
      done.reports.length > 0 &&
      (outcome.report === "OPEN" || outcome.report === "REVIEWING");
    return stillOpen
      ? `${what} ${tri(lang, "O caso continua aberto.", "The case is still open.", "El caso sigue abierto.")}`
      : what;
  }

  // --- the keyboard ---------------------------------------------------------------
  // Each key presses a button the open case or the list already has
  // (`data-triage`), so the keyboard and the pointer cannot disagree about
  // what an action does.
  const modal = Boolean(profileTarget || removal || dialogOpen);
  useEffect(() => {
    if (hidden || modal) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const action = triageAction(event);
      if (!action) return;
      if (action === "help") {
        event.preventDefault();
        onHelp();
        return;
      }
      const list = listRef.current;
      const rowsShown = [
        ...(list?.querySelectorAll<HTMLElement>("[data-case-key]") ?? []),
      ];
      const focused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement.closest<HTMLElement>("[data-case-key]")
          : null;
      const currentKey =
        focused?.dataset.caseKey ?? (wide || sheetOpen ? selectedKey : null);
      if (action === "next" || action === "previous") {
        if (!rowsShown.length || sheetOpen) return;
        event.preventDefault();
        const index = currentKey
          ? rowsShown.findIndex((row) => row.dataset.caseKey === currentKey)
          : -1;
        const target =
          action === "next"
            ? rowsShown[Math.min(rowsShown.length - 1, index + 1)]
            : rowsShown[Math.max(0, index < 0 ? 0 : index - 1)];
        const key = target.dataset.caseKey!;
        // Beside the list the case follows the row; over it, on a phone,
        // the row is only marked until it is opened.
        // Written into the address once the stepping stops.
        if (wide) openCase(key, "row", "step");
        else focusRow(key);
        return;
      }
      if (action === "open") {
        const key = focused?.dataset.caseKey ?? currentKey;
        if (!key) return;
        event.preventDefault();
        openCase(key, "detail");
        return;
      }
      if (action === "select") {
        const row = currentKey
          ? list?.querySelector<HTMLElement>(
              `[data-case-key="${CSS.escape(currentKey)}"]`,
            )
          : null;
        const box = row?.querySelector<HTMLElement>('[data-triage="select"]');
        if (!box) return;
        event.preventDefault();
        box.click();
        return;
      }
      // The rest act on the open case.
      if (!selectedKey || (!wide && !sheetOpen)) return;
      const scope = document.querySelector<HTMLElement>(
        `[data-case-detail="${CSS.escape(selectedKey)}"]`,
      );
      const control = scope?.querySelector<HTMLElement>(
        `[data-triage="${action satisfies TriageAction}"]`,
      );
      if (!control || control.hasAttribute("disabled")) return;
      event.preventDefault();
      control.click();
      if (action === "note")
        requestAnimationFrame(() =>
          scope
            ?.querySelector<HTMLTextAreaElement>("[data-case-note]")
            ?.focus(),
        );
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  // --- drawing ------------------------------------------------------------------------
  const busy = Boolean(decisions.pending);
  const decidable = selectedItem ? mayDecide(selectedItem) : false;
  const detailFor = (item: ModerationCase, close?: ReactNode) => {
    const known = details.get(item.case_key) ?? null;
    return (
      <CaseDetail
        lang={lang}
        item={item}
        detail={known?.detail ?? null}
        loading={waitingFor(item.case_key)}
        failed={failed.has(item.case_key)}
        onRetry={decisions.refreshQueue}
        viewerId={viewerId}
        actorRole={actorRole}
        now={now}
        decidable={decidable}
        note={draft}
        onNote={setDraft}
        noteOpen={noteOpen}
        onNoteOpen={setNoteOpen}
        pendingKey={decisions.pending}
        busy={busy}
        error={decisions.caseErrors.get(item.case_key) ?? null}
        onDecide={(move) => void decideOpen(move)}
        onRemove={remove}
        onAct={act}
        onOpenCase={(key) => openCase(key, "detail")}
        onAccounts={onAccounts}
        headingRef={headingRef}
        closeControl={close}
      />
    );
  };
  const missingCase =
    selectedKey && !selectedItem && missing.has(selectedKey)
      ? selectedKey
      : null;
  const waitingCase =
    selectedKey && !selectedItem && !missingCase ? selectedKey : null;

  const paneBody = selectedItem ? (
    detailFor(selectedItem)
  ) : missingCase ? (
    <PaneMessage
      title={tri(
        lang,
        "Este caso não existe mais.",
        "This case no longer exists.",
        "Este caso ya no existe.",
      )}
      action={
        <button
          type="button"
          className={consoleButtonClass({ size: "sm" })}
          data-ui
          onClick={closeCase}
        >
          {t.close}
        </button>
      }
    />
  ) : waitingCase && failed.has(waitingCase) ? (
    <PaneMessage
      title={tri(
        lang,
        "Não foi possível abrir o caso.",
        "Could not open the case.",
        "No se pudo abrir el caso.",
      )}
      action={
        <button
          type="button"
          className={consoleButtonClass({ size: "sm" })}
          data-ui
          onClick={decisions.refreshQueue}
        >
          {tri(lang, "Tentar de novo", "Try again", "Intentar de nuevo")}
        </button>
      }
    />
  ) : waitingCase ? (
    <DetailSkeleton />
  ) : (
    <PaneMessage
      icon={<MousePointerClick size={20} aria-hidden className="text-muted" />}
      title={tri(
        lang,
        "Escolha um caso na lista para ver o conteúdo, as denúncias e o autor.",
        "Pick a case from the list to see its content, reports and author.",
        "Elige un caso de la lista para ver el contenido, las denuncias y el autor.",
      )}
      hint={
        <span className="inline-flex flex-wrap items-center justify-center gap-1">
          <Keyboard size={13} aria-hidden />
          {tri(
            lang,
            "j e k percorrem a fila; ? mostra os atalhos.",
            "j and k walk the queue; ? shows the shortcuts.",
            "j y k recorren la cola; ? muestra los atajos.",
          )}
        </span>
      }
    />
  );

  return (
    <section
      ref={sectionRef}
      className="grid min-w-0 content-start gap-3 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
      hidden={hidden}
      aria-labelledby="moderation-queue-title"
      data-queue
    >
      <h2 id="moderation-queue-title" className="sr-only">
        {tri(lang, "Denúncias", "Reports", "Denuncias")}
      </h2>
      {/* Said once, politely, for every decision and undo. A refusal is
          drawn as an alert and said there instead, not here too. */}
      <p className="sr-only" role="status" aria-live="polite">
        {decisions.notice && (
          <span key={decisions.notice.n}>{decisions.notice.text}</span>
        )}
      </p>

      {arrived > 0 && (
        <div
          className="flex min-w-0 flex-none flex-wrap items-center justify-between gap-2 rounded-10 border border-brand/30 bg-brand-wash px-3.5 py-2"
          role="status"
        >
          <span className="text-13 text-fg">
            {arrived === 1
              ? tri(
                  lang,
                  "Chegou 1 denúncia nova.",
                  "1 new report came in.",
                  "Llegó 1 denuncia nueva.",
                )
              : tri(
                  lang,
                  `Chegaram ${arrived.toLocaleString(lang)} denúncias novas.`,
                  `${arrived.toLocaleString(lang)} new reports came in.`,
                  `Llegaron ${arrived.toLocaleString(lang)} denuncias nuevas.`,
                )}
          </span>
          <button
            type="button"
            className={consoleButtonClass({ tone: "primary", size: "sm" })}
            disabled={navigating}
            data-ui
            onClick={onRefresh}
          >
            <RefreshCw size={13} aria-hidden />
            {tri(
              lang,
              "Atualizar a fila",
              "Refresh the queue",
              "Actualizar la cola",
            )}
          </button>
        </div>
      )}

      {data.overview && (
        <div className="flex-none">
          <OverviewStrip overview={data.overview} lang={lang} />
        </div>
      )}

      <div
        className={cn(
          consolePanelClass,
          "lg:flex lg:min-h-0 lg:flex-1 lg:flex-col",
        )}
      >
        <div ref={toolbarRef} className="flex-none scroll-mt-3">
          <QueueToolbar
            lang={lang}
            state={state}
            overview={data.overview}
            pending={navigating}
            onNavigate={navigateQueue}
          />
        </div>
        <div className="lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(340px,400px)_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)] 2xl:grid-cols-[460px_minmax(0,1fr)]">
          <div className="min-w-0 lg:flex lg:min-h-0 lg:flex-col lg:border-r lg:border-line">
            <CaseList
              lang={lang}
              state={state}
              rows={rows}
              total={Math.max(
                0,
                data.total - (data.cases.length - rows.length),
              )}
              page={data.page}
              pageCount={data.pageCount}
              navigating={navigating}
              now={now}
              selectedKey={selectedKey}
              checked={checked}
              isCheckable={isCheckable}
              hrefFor={hrefFor}
              onOpen={(key) => {
                rowFocus.current = rowElement(key) ?? null;
                openCase(key);
              }}
              onCheck={check}
              onCheckAll={(on) =>
                setChecked(
                  on
                    ? new Set(
                        rows.filter(isCheckable).map((item) => item.case_key),
                      )
                    : new Set(),
                )
              }
              onPage={(page) => {
                setChecked(new Set());
                onNavigate({ page });
              }}
              onNavigate={navigateQueue}
              onAudit={onAudit}
              listRef={listRef}
              bulk={{
                cases: picked.length,
                reports: pickedReports,
                note: bulkNote,
                onNote: setBulkNote,
                pending: (decisions.pending?.startsWith("bulk-")
                  ? decisions.pending.slice(5)
                  : null) as BulkMove | null,
                busy,
                onDecide: (move) => void decideBulk(move),
                onCancel: () => setChecked(new Set()),
              }}
            />
          </div>
          <div
            className="hidden min-h-0 min-w-0 lg:flex lg:flex-col"
            aria-label={tri(lang, "Caso aberto", "Open case", "Caso abierto")}
            role="region"
          >
            {wide && paneBody}
          </div>
        </div>
      </div>

      {!wide && (
        <CaseSheet
          open={sheetOpen}
          lang={lang}
          onClose={closeCase}
          returnFocus={rowFocus}
          labelledBy={
            selectedItem ? `case-title-${selectedItem.case_key}` : undefined
          }
        >
          {(close) =>
            selectedItem ? (
              detailFor(selectedItem, close)
            ) : (
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="flex justify-end px-4 pt-3">{close}</div>
                {paneBody}
              </div>
            )
          }
        </CaseSheet>
      )}

      {/* A refused decision, the undo and (below a desktop) the bulk bar share
          the foot of the window, stacked, clear of the phone's home
          indicator: in view wherever the queue is scrolled. On a desktop they
          sit over the list, never over the case's own buttons. */}
      {(decisions.decisionError ||
        decisions.undo ||
        (!wide && picked.length > 0)) && (
        <div className="pointer-events-none fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-(--layer-toast) flex flex-col items-center gap-2 sm:inset-x-6 lg:right-auto lg:left-[calc(var(--sidebar-width)+2rem)] lg:w-[400px] lg:items-stretch xl:w-[420px]">
          {decisions.decisionError && (
            <div className="pointer-events-auto flex w-full max-w-[520px] min-w-0 items-start gap-2 rounded-10 border border-danger/40 bg-overlay py-1.5 pr-1.5 pl-3.5 text-13 text-danger shadow-[0_10px_30px_var(--overlay-shadow)]">
              {/* The alert is the sentence alone, not the button beside it. */}
              <p className="m-0 min-w-0 flex-1 py-1.5 text-pretty" role="alert">
                {decisions.decisionError}
              </p>
              <Tooltip label={t.close}>
                <button
                  type="button"
                  className={consoleButtonClass({
                    tone: "quiet",
                    className: "flex-none px-2.5",
                  })}
                  aria-label={t.close}
                  data-ui
                  onClick={() => decisions.setDecisionError(null)}
                >
                  <X size={14} aria-hidden />
                </button>
              </Tooltip>
            </div>
          )}
          {decisions.undo && (
            <div
              className="pointer-events-auto flex w-full max-w-[520px] min-w-0 items-center gap-3 rounded-10 border border-control bg-overlay py-1.5 pr-1.5 pl-3.5 text-13 text-fg shadow-[0_10px_30px_var(--overlay-shadow)]"
              key={decisions.undo.n}
            >
              <span className="min-w-0 flex-1 truncate">
                {decisions.settledLabel(decisions.undo.status)}
              </span>
              <button
                type="button"
                className={consoleButtonClass({ tone: "primary" })}
                disabled={busy}
                data-ui
                onClick={() => void decisions.undoDecision()}
              >
                <Undo2 size={13} aria-hidden />
                {tri(lang, "Desfazer", "Undo", "Deshacer")}
              </button>
            </div>
          )}
          {!wide && picked.length > 0 && (
            <BulkBar
              lang={lang}
              variant="floating"
              cases={picked.length}
              reports={pickedReports}
              note={bulkNote}
              onNote={setBulkNote}
              pending={
                (decisions.pending?.startsWith("bulk-")
                  ? decisions.pending.slice(5)
                  : null) as BulkMove | null
              }
              busy={busy}
              onDecide={(move) => void decideBulk(move)}
              onCancel={() => setChecked(new Set())}
            />
          )}
        </div>
      )}

      <ModerationDialogs
        lang={lang}
        actorRole={actorRole}
        profileTarget={profileTarget}
        removal={removal}
        pending={decisions.pending}
        onClose={() => {
          setProfileTarget(null);
          setRemoval(null);
        }}
        onProfileDone={(_profile, action, report, reason, at) =>
          void afterSanction(profileTarget, action, report, reason, at)
        }
        onBanChanged={() => {}}
        onRemovalDone={(done, note, outcome) =>
          void afterRemoval(removal, done, note, outcome)
        }
        setPending={decisions.setPending}
      />
    </section>
  );
}

/** The case pane with nothing open, or a case it cannot show. */
function PaneMessage({
  icon,
  title,
  hint,
  action,
}: {
  icon?: ReactNode;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="grid min-h-60 flex-1 place-items-center content-center gap-3 px-6 py-10 text-center">
      {icon}
      <p className="m-0 max-w-80 text-13 leading-normal text-dim">{title}</p>
      {hint && <p className="m-0 text-12 text-muted">{hint}</p>}
      {action}
    </div>
  );
}

/** The case's shape while it is read: header, content, two reports. */
export function DetailSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-hidden>
      <div className="grid gap-2.5 border-b border-line px-4 pt-3 pb-3.5 sm:px-5">
        <span className="flex h-9 items-center gap-2">
          <span className="skeleton-block h-3.5 w-16" />
          <span className="skeleton-block h-3.5 w-24" />
          <span className="skeleton-block h-5 w-20 rounded-full" />
        </span>
        <span className="skeleton-block h-5 w-2/3" />
        <span className="skeleton-block h-3.5 w-1/2" />
      </div>
      <div className="grid gap-5 px-4 py-4 sm:px-5">
        <span className="skeleton-block h-3 w-32" />
        <span className="skeleton-block h-28 w-full rounded-8" />
        <span className="skeleton-block h-3 w-24" />
        <span className="grid gap-2">
          <span className="skeleton-block h-4 w-48" />
          <span className="skeleton-block h-4 w-3/4" />
        </span>
      </div>
    </div>
  );
}
