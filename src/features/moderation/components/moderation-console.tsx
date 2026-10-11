"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";

import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  Check,
  Clock3,
  Flag,
  Keyboard,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  Undo2,
  UserCheck,
  X,
} from "lucide-react";
import { Pagination } from "@/components/shared/pagination";
import { Checkbox } from "@/components/ui/checkbox";
import { statusPillClass } from "@/components/ui/status-pill";
import { Tooltip } from "@/components/ui/tooltip";
import {
  MODERATION_CONTENT_TYPES,
  moderationRoleLabel,
  reportContentLabel,
  reportStatusLabel,
  type ModerationStatus,
} from "@/features/moderation/moderation";
import {
  belongsToQueue,
  decidedCounts,
  decidedRows,
  effectiveSort,
  heldDecisions,
  mayDecideReport,
  queueFiltered,
  queueSearch,
  withDecision,
  type ModerationView,
  type QueueDecision,
  type QueueState,
} from "@/features/moderation/queue-filters";
import {
  REPORT_REASONS,
  reportReasonIcon,
  reportReasonLabel,
} from "@/features/moderation/report-reasons";
import type { ModerationConsoleData } from "@/features/moderation/server/console-read";
import { triageAction } from "@/features/moderation/triage-keys";
import type {
  BulkOutcome,
  ModerationAccountRecord,
  ModerationBan,
  ModerationProfile,
  ModerationReport,
  ModerationWritten,
  ProfileAction,
  Removal,
  RemovalOutcome,
} from "@/features/moderation/types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { scrollPaginationResults } from "@/shared/navigation/pagination-scroll";
import { cn } from "@/shared/utils/utils";
import { AccountPanel } from "./account-panel";
import { AuditLog, type AuditFilters } from "./audit-log";
import {
  consoleButtonClass,
  consoleEmptyClass,
  consoleFieldClass,
  consoleSectionClass,
} from "./console-classes";
import { ConsoleSelect } from "./console-select";
import {
  ModerationDialogs,
  removalId,
  type ActionTarget,
} from "./moderation-dialogs";
import { busyMessage, moderate } from "./moderation-request";
import {
  refreshOpenReportCount,
  seedOpenReportCount,
  useOpenReportCount,
} from "./open-reports";
import { ReportCard, type ReportedAccount } from "./report-card";
import { TriageHelp } from "./triage-help";

type ReportStatus = Exclude<ModerationStatus, "ALL">;

/** A tab of the status row: a status, or "Minhas", the reader's own. */
type QueueTab = ModerationStatus | "MINE";

/** How long "Desfazer" stays offered after a report is closed. */
const UNDO_MS = 8000;

type Undo = { reportId: string; status: "RESOLVED" | "DISMISSED"; n: number };

type RecordState = ModerationAccountRecord | null | "failed";

export function ModerationConsole({
  lang,
  state,
  actorRole,
  viewerId,
  reports,
  records,
  statusCounts,
  mineCount,
  openTotal,
  page,
  pageCount,
  accounts,
  bans,
  staff,
  actions,
  auditPage,
  auditPageCount,
  auditTotal,
}: { lang: UiLang; state: QueueState } & ModerationConsoleData) {
  const t = uiText(lang);
  const pathname = usePathname();
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const mainRef = useRef<HTMLElement>(null);
  const queueRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  /**
   * Which of the three jobs is on screen. In the address, so a reload, a link
   * and the loading skeleton all land on the same one; switching only
   * rewrites the address, because every view is already on the page.
   */
  const [view, setView] = useState<ModerationView>(state.view);
  const [lastView, setLastView] = useState(state.view);
  if (state.view !== lastView) {
    setLastView(state.view);
    setView(state.view);
  }

  const [decisions, setDecisions] = useState<Map<string, QueueDecision>>(
    () => new Map(),
  );
  // Every write asks for a fresh read in this transition, so the console
  // knows when all of them have landed: the decisions are held until then,
  // and let go in the render that draws the last of those reads.
  const [refreshing, startRefresh] = useTransition();
  const held = heldDecisions(decisions, refreshing);
  if (held !== decisions) setDecisions(held);
  // The read on screen now. A decision's answer can arrive after a fresher
  // read has replaced the one it was clicked on, and where it lands is worked
  // out from that fresher read.
  const currentRead = useRef(reports);
  // In the commit itself, so no answer can land between a read being drawn
  // and this knowing about it.
  useLayoutEffect(() => {
    currentRead.current = reports;
  }, [reports]);
  const [term, setTerm] = useState(state.q);
  const [searchedTerm, setSearchedTerm] = useState(state.q);
  const [searchResults, setSearchResults] = useState(accounts);
  const [foundBans, setFoundBans] = useState<ModerationBan[]>([]);
  const [searching, setSearching] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  // Where a refusal is said is where the moderator is looking. A search that
  // failed, at the top, by the search. A refused decision whose card goes
  // with the refresh (somebody else decided it, or it is gone), and a refused
  // undo or bulk decision, at the foot of the window with the undo and the
  // bulk bar: at the top it was out of view, hundreds of pixels above the
  // card that had just gone, wherever the queue was scrolled. Any other
  // refused decision on the card it was about.
  const [error, setError] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [cardErrors, setCardErrors] = useState<Map<string, string>>(new Map());
  const [profileTarget, setProfileTarget] = useState<{
    profile: ActionTarget;
    action: ProfileAction;
  } | null>(null);
  const [removal, setRemoval] = useState<{
    removal: Removal;
    note: string | null;
  } | null>(null);
  const [removedContent, setRemovedContent] = useState<Set<string>>(
    () => new Set(),
  );
  const [loadedRecords, setLoadedRecords] = useState<Map<string, RecordState>>(
    () => new Map(),
  );
  const [selection, setSelection] = useState<Set<string>>(() => new Set());
  const [bulkNote, setBulkNote] = useState("");
  const [undo, setUndo] = useState<Undo | null>(null);
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(
    null,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  // Where keyboard focus goes when the list is next drawn: the first of these
  // cards still on it, or the list itself.
  const focusNext = useRef<string[] | null>(null);

  const announce = useCallback((text: string) => {
    setNotice((current) => ({ text, n: (current?.n ?? 0) + 1 }));
  }, []);

  const serverRecords = useMemo(
    () => new Map(records.map((record) => [record.profile_id, record])),
    [records],
  );
  const recordStates = useMemo(() => {
    const map = new Map<string, RecordState>(loadedRecords);
    for (const [id, record] of serverRecords) map.set(id, record);
    return map;
  }, [loadedRecords, serverRecords]);

  const banByProfile = useMemo(() => {
    const map = new Map<string, ModerationBan>();
    for (const ban of bans) map.set(ban.profile_id, ban);
    for (const ban of foundBans) map.set(ban.profile_id, ban);
    return map;
  }, [bans, foundBans]);

  // Whoever is reading, as a party on the cards they decide before the
  // server says so. The staff list has their handle.
  const me = useMemo(() => {
    const self = staff.find((member) => member.id === viewerId);
    return {
      id: viewerId,
      username: self?.username ?? null,
      display_name: self?.display_name ?? null,
      avatar_url: self?.avatar_url ?? null,
      role: actorRole,
      suspended: false,
    };
  }, [staff, viewerId, actorRole]);

  // The rows as they stand: what the server sent, with this session's
  // decisions applied, minus anything that no longer belongs to this tab.
  const rows = useMemo(
    () =>
      decidedRows(reports, decisions, me).filter((report) =>
        belongsToQueue(state, report, viewerId),
      ),
    [reports, decisions, state, viewerId, me],
  );

  const { counts, mine: mineNow } = useMemo(
    () => decidedCounts(reports, decisions, statusCounts, mineCount, viewerId),
    [statusCounts, mineCount, reports, decisions, viewerId],
  );

  // The open work across every filter, moved by what this session decided.
  const openNow = Math.max(0, openTotal + (counts.OPEN - statusCounts.OPEN));
  // Seeded before the poll's own first effect runs, so opening the console
  // asks for nothing it was just sent.
  useEffect(() => {
    seedOpenReportCount(openTotal);
  }, [openTotal]);
  const polled = useOpenReportCount(true);
  // Compared with what the server last read rather than with the count this
  // session has already moved, or every decision would look like news until
  // the next poll.
  const arrived = polled !== null ? polled - openTotal : 0;
  const newReports = arrived > 0;

  // "(12) Moderação · uloggd": the tab says what is waiting.
  const pageTitle = tri(lang, "Moderação", "Moderation", "Moderación");
  const shownOpen = polled ?? openNow;
  useEffect(() => {
    const base = `${pageTitle} · uloggd`;
    document.title =
      shownOpen > 0 ? `(${shownOpen.toLocaleString(lang)}) ${base}` : base;
  }, [shownOpen, pageTitle, lang]);

  // Whether the reader may decide a report, by the database's own rule, with
  // the reported account's role from its record (or the item's owner).
  function mayDecide(report: ModerationReport) {
    const record = report.target_profile_id
      ? recordStates.get(report.target_profile_id)
      : undefined;
    const owner = report.target.owner;
    const role =
      record && record !== "failed"
        ? record.role
        : owner && owner.id === report.target_profile_id
          ? owner.role
          : null;
    return mayDecideReport(report, role, viewerId, actorRole);
  }

  // Selection only holds what is still open, on screen, and the reader's to
  // decide: a bulk decision is the same rule one report at a time.
  const selectable = rows.filter(
    (report) =>
      (report.status === "OPEN" || report.status === "REVIEWING") &&
      mayDecide(report),
  );
  const selected = selectable.filter((report) => selection.has(report.id));

  // After a card leaves the list, keyboard focus goes to the one that took
  // its place instead of falling to the page.
  useEffect(() => {
    const wanted = focusNext.current;
    if (!wanted) return;
    focusNext.current = null;
    const list = listRef.current;
    const card = wanted
      .map((id) => list?.querySelector<HTMLElement>(`[data-report-id="${id}"]`))
      .find(Boolean);
    (card ?? list)?.focus({ preventScroll: false });
  }, [rows]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  /** The address for the console with some of it changed. */
  function addressFor(next: Partial<QueueState>) {
    return `${pathname}${queueSearch({ ...state, view, q: searchedTerm, ...next })}`;
  }

  // Every filter and both pagers write to the same URL, so a moderator can
  // hand a colleague the address bar and land them on the exact same view.
  function navigate(next: Partial<QueueState>, scroll = false) {
    setSelection(new Set());
    startNavigation(() => router.push(addressFor(next), { scroll: false }));
    // One scroll, to the list's own start and on the reader's motion setting.
    // Pagination already does this for its own clicks.
    if (scroll) scrollPaginationResults(queueRef.current);
  }

  function switchView(next: ModerationView) {
    setView(next);
    window.history.replaceState(null, "", addressFor({ view: next }));
  }

  /**
   * The queue narrowed to one report, from a line of the audit log. The
   * reason and kind filters go with it: the report is shown whatever they
   * say, and selects still naming a filter it may not match would read as a
   * contradiction.
   */
  function openReport(reportId: string) {
    setView("reports");
    navigate(
      {
        view: "reports",
        report: reportId,
        mine: false,
        reason: null,
        kind: null,
        page: 1,
      },
      true,
    );
  }

  /** A tab of the status row; leaving a report opened by id behind. */
  function selectTab(tab: QueueTab) {
    navigate(
      tab === "MINE"
        ? { mine: true, status: "REVIEWING", report: null, page: 1 }
        : { status: tab, mine: false, report: null, page: 1 },
      true,
    );
  }

  /** A fresh read after a write, which the held decisions wait for. */
  function refreshQueue() {
    startRefresh(() => router.refresh());
  }

  /** The card that takes this one's place when it leaves the list, if any. */
  function neighbour(reportId: string) {
    const index = rows.findIndex((report) => report.id === reportId);
    const after = rows[index + 1] ?? rows[index - 1];
    return after ? [after.id] : [];
  }

  function cardError(reportId: string, message: string | null) {
    setCardErrors((current) => {
      const map = new Map(current);
      if (message) map.set(reportId, message);
      else map.delete(reportId);
      return map;
    });
  }

  function goneMessage() {
    return tri(
      lang,
      "Esta denúncia não existe mais. A fila foi atualizada.",
      "This report no longer exists. The queue was refreshed.",
      "Esta denuncia ya no existe. La cola se actualizó.",
    );
  }

  /** A report about the reader, or about staff when the reader moderates. */
  function outOfReachMessage() {
    return tri(
      lang,
      "Esta denúncia é sobre você ou sobre alguém da equipe, e não cabe a você decidir.",
      "This report is about you or about someone on the team, and is not yours to decide.",
      "Esta denuncia es sobre ti o sobre alguien del equipo, y no te corresponde decidirla.",
    );
  }

  /**
   * An undo the database refused as a conflict: the report moved on since it
   * was decided, or its reporter filed again about the same item, and that
   * newer report is the open one (a person keeps one open report per item).
   * "Somebody else decided" was wrong for the second. The status the refusal
   * carries may be that newer report's, so it is not named as this one's.
   */
  function undoConflictMessage() {
    return tri(
      lang,
      "Não foi possível desfazer: a denúncia mudou desde a decisão, ou quem denunciou abriu outra sobre o mesmo item. A fila foi atualizada.",
      "Could not undo: the report changed since the decision, or its reporter filed another about the same item. The queue was refreshed.",
      "No se pudo deshacer: la denuncia cambió desde la decisión, o quien denunció abrió otra sobre lo mismo. La cola se actualizó.",
    );
  }

  function conflictMessage(current: string | null) {
    return tri(
      lang,
      `Outra pessoa já decidiu esta denúncia${current ? ` (agora: ${reportStatusLabel(current, lang)})` : ""}. A fila foi atualizada.`,
      `Someone else already decided this report${current ? ` (now: ${reportStatusLabel(current, lang)})` : ""}. The queue was refreshed.`,
      `Otra persona ya decidió esta denuncia${current ? ` (ahora: ${reportStatusLabel(current, lang)})` : ""}. La cola se actualizó.`,
    );
  }

  function settledLabel(status: ReportStatus) {
    switch (status) {
      case "RESOLVED":
        return tri(
          lang,
          "Denúncia resolvida.",
          "Report resolved.",
          "Denuncia resuelta.",
        );
      case "DISMISSED":
        return tri(
          lang,
          "Denúncia descartada.",
          "Report dismissed.",
          "Denuncia descartada.",
        );
      case "REVIEWING":
        return tri(
          lang,
          "Denúncia em análise com você.",
          "You are now reviewing this report.",
          "Ahora revisas esta denuncia.",
        );
      default:
        return tri(
          lang,
          "Denúncia devolvida à fila.",
          "Report released to the queue.",
          "Denuncia devuelta a la cola.",
        );
    }
  }

  /** What a removal or a spoiler mark did, in one sentence. */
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
      done.reportId &&
      (outcome.report === "OPEN" || outcome.report === "REVIEWING");
    return stillOpen
      ? `${what} ${tri(
          lang,
          "A denúncia continua aberta.",
          "The report is still open.",
          "La denuncia sigue abierta.",
        )}`
      : what;
  }

  /** Records a decision over the server's rows, and where focus goes next. */
  function land(reportId: string, status: ReportStatus, note: string | null) {
    const read = currentRead.current;
    const server = read.find((report) => report.id === reportId);
    const leaves = !belongsToQueue(
      state,
      {
        status,
        reviewed_by:
          status === "REVIEWING"
            ? viewerId
            : status === "OPEN"
              ? null
              : (server?.reviewed_by ?? null),
      },
      viewerId,
    );
    if (leaves) focusNext.current = neighbour(reportId);
    setDecisions((map) =>
      withDecision(map, reportId, {
        status,
        note,
        at: new Date().toISOString(),
      }),
    );
    setSelection((current) => {
      if (!current.has(reportId)) return current;
      const next = new Set(current);
      next.delete(reportId);
      return next;
    });
  }

  async function decide(
    report: ModerationReport,
    next: ReportStatus,
    note: string | null,
  ) {
    if (pending) return;
    setPending(`report-${report.id}-${next}`);
    setDecisionError(null);
    cardError(report.id, null);
    const answer = await moderate({
      do: "report",
      report: report.id,
      status: next,
      // Against the status this card showed: if somebody else moved it in
      // the meantime, the database refuses instead of overwriting them.
      expected: report.status,
      note,
    });
    setPending(null);
    if (!answer.ok) {
      if (answer.error === "conflict" || answer.error === "not_found") {
        // The refresh this asks for takes the card away, or redraws it as
        // decided without the footer its alert sat in, so a message on the
        // card lasted one round trip and a screen reader lost it. The alert
        // at the foot of the window outlives the refresh, in view wherever
        // the card was. Focus stays on the card if it is still there, or goes
        // to the one that took its place.
        const refusal =
          answer.error === "conflict"
            ? conflictMessage(answer.current)
            : goneMessage();
        focusNext.current = [report.id, ...neighbour(report.id)];
        setDecisionError(refusal);
        refreshQueue();
        return;
      }
      const message =
        answer.error === "network"
          ? tri(
              lang,
              "A conexão caiu antes da resposta. Tente de novo.",
              "The connection dropped before an answer. Try again.",
              "La conexión se cortó antes de la respuesta. Inténtalo de nuevo.",
            )
          : answer.error === "busy"
            ? busyMessage(lang)
            : tri(
                lang,
                "Não foi possível atualizar a denúncia.",
                "Could not update the report.",
                "No se pudo actualizar la denuncia.",
              );
      // Nothing refreshes this card away, so its own alert says it, once:
      // announcing it in the status region as well read it out twice.
      cardError(report.id, message);
      return;
    }
    land(report.id, next, note);
    announce(settledLabel(next));
    if (next === "RESOLVED" || next === "DISMISSED")
      setUndo({ reportId: report.id, status: next, n: Date.now() });
    refreshOpenReportCount();
    refreshQueue();
  }

  /** Reopens what was just closed, for a mis-click at speed. */
  async function undoDecision() {
    if (!undo || pending) return;
    const { reportId, status } = undo;
    setUndo(null);
    setDecisionError(null);
    setPending(`report-${reportId}-undo`);
    const answer = await moderate({
      do: "report",
      report: reportId,
      status: "REVIEWING",
      expected: status,
    });
    setPending(null);
    if (!answer.ok) {
      if (answer.error === "busy") {
        // Nothing changed, so the undo is offered again, for its full time,
        // and the alert says to use it.
        setUndo({ reportId, status, n: Date.now() });
        setDecisionError(
          tri(
            lang,
            "Não foi possível desfazer agora: outra ação estava mexendo nos mesmos dados. A denúncia continua decidida; tente de novo.",
            "Could not undo just now: another action was changing the same data. The report stays decided; try again.",
            "No se pudo deshacer ahora: otra acción estaba modificando los mismos datos. La denuncia sigue decidida; inténtalo de nuevo.",
          ),
        );
        return;
      }
      const message =
        answer.error === "conflict"
          ? undoConflictMessage()
          : tri(
              lang,
              "Não foi possível desfazer. A denúncia continua decidida.",
              "Could not undo. The report stays decided.",
              "No se pudo deshacer. La denuncia sigue decidida.",
            );
      // The alert at the foot says it; the status region stays quiet.
      setDecisionError(message);
      refreshQueue();
      return;
    }
    land(reportId, "REVIEWING", null);
    announce(
      tri(
        lang,
        "Decisão desfeita. A denúncia voltou para análise com você.",
        "Decision undone. The report is back under your review.",
        "Decisión deshecha. La denuncia volvió a revisión contigo.",
      ),
    );
    refreshOpenReportCount();
    refreshQueue();
  }

  /** One decision and one note for every selected report. */
  async function decideSelected(status: "RESOLVED" | "DISMISSED") {
    if (pending || !selected.length) return;
    setPending(`bulk-${status}`);
    setDecisionError(null);
    const note = bulkNote.trim() || null;
    const answer = await moderate({
      do: "reports",
      reports: selected.map((report) => ({
        report: report.id,
        expected: report.status,
      })),
      status,
      note,
    });
    setPending(null);
    if (!answer.ok) {
      // Each report is its own transaction, so some may have landed before
      // the request failed. Nothing here says which, so the cards, the counts
      // and with them the selection (which only holds what is still open on
      // screen) come from a fresh read rather than staying as they were. A
      // busy answer met another write and can be tried again: what is left
      // stays selected for it.
      setDecisionError(
        answer.error === "busy"
          ? tri(
              lang,
              "Nem todas as denúncias selecionadas foram decididas: outra ação estava mexendo nos mesmos dados. A fila foi atualizada, e as que faltam continuam selecionadas para tentar de novo.",
              "Not every selected report was decided: another action was changing the same data. The queue was refreshed, and the rest are still selected to try again.",
              "No se decidieron todas las denuncias seleccionadas: otra acción estaba modificando los mismos datos. La cola se actualizó, y las que faltan siguen seleccionadas para intentarlo de nuevo.",
            )
          : tri(
              lang,
              "Nem todas as denúncias selecionadas foram decididas. A fila foi atualizada e mostra o que chegou a ser decidido.",
              "Not every selected report was decided. The queue was refreshed and shows what was.",
              "No se decidieron todas las denuncias seleccionadas. La cola se actualizó y muestra lo que llegó a decidirse.",
            ),
      );
      refreshOpenReportCount();
      refreshQueue();
      return;
    }
    const outcomes = (answer.data ?? []) as BulkOutcome[];
    let done = 0;
    let gone = 0;
    let refused = 0;
    for (const outcome of outcomes) {
      if (outcome.ok) {
        done += 1;
        land(outcome.report, status, note);
      } else if (outcome.gone) gone += 1;
      else if (outcome.refused) {
        refused += 1;
        cardError(outcome.report, outOfReachMessage());
      } else cardError(outcome.report, conflictMessage(outcome.current));
    }
    const skipped = outcomes.length - done - gone - refused;
    setBulkNote("");
    setSelection(new Set());
    announce(
      tri(
        lang,
        `${done} ${status === "RESOLVED" ? (done === 1 ? "resolvida" : "resolvidas") : done === 1 ? "descartada" : "descartadas"}${skipped ? `; ${skipped} já decidida${skipped === 1 ? "" : "s"} por outra pessoa` : ""}${gone ? `; ${gone} não existe${gone === 1 ? "" : "m"} mais` : ""}${refused ? `; ${refused} sobre você ou a equipe` : ""}.`,
        `${done} ${status === "RESOLVED" ? "resolved" : "dismissed"}${skipped ? `; ${skipped} already decided by someone else` : ""}${gone ? `; ${gone} no longer exist${gone === 1 ? "s" : ""}` : ""}${refused ? `; ${refused} about you or the team` : ""}.`,
        `${done} ${status === "RESOLVED" ? (done === 1 ? "resuelta" : "resueltas") : done === 1 ? "descartada" : "descartadas"}${skipped ? `; ${skipped} ya decidida${skipped === 1 ? "" : "s"} por otra persona` : ""}${gone ? `; ${gone} ya no existe${gone === 1 ? "" : "n"}` : ""}${refused ? `; ${refused} sobre ti o el equipo` : ""}.`,
      ),
    );
    refreshOpenReportCount();
    refreshQueue();
  }

  async function runSearch(asked: string) {
    if (asked.length < 2 || searching) return;
    setSearching(true);
    setError(null);
    // `role` cannot be selected from `profiles` any more, and the console is
    // the one caller that needs it. The definer function checks the caller is
    // a moderator, and carries the cap and the escaping with it.
    const answer = await moderate({ do: "search", term: asked });
    if (!answer.ok) {
      setError(
        tri(
          lang,
          "Não foi possível buscar usuários.",
          "Could not search users.",
          "No se pudieron buscar usuarios.",
        ),
      );
      setSearching(false);
      return;
    }
    const found = (answer.data ?? []) as ModerationProfile[];
    if (found.length) {
      try {
        const ids = found.map((profile) => profile.id);
        const states = await fetch(
          `/api/moderation?ids=${encodeURIComponent(ids.join(","))}`,
        );
        if (!states.ok) throw new Error("states unavailable");
        const payload = await states.json();
        if (!Array.isArray(payload.states))
          throw new Error("states unavailable");
        setFoundBans(payload.states as ModerationBan[]);
      } catch {
        setError(
          tri(
            lang,
            "Não foi possível verificar o estado das contas. Tente buscar novamente.",
            "Could not check account status. Try searching again.",
            "No se pudo verificar el estado de las cuentas. Intenta buscar de nuevo.",
          ),
        );
        setSearching(false);
        return;
      }
    } else setFoundBans([]);
    setSearchResults(found);
    setSearchedTerm(asked);
    // The term belongs in the address bar so the view can be handed over, but
    // it must not reload the queue underneath the results.
    window.history.replaceState(null, "", addressFor({ q: asked }));
    setSearching(false);
  }

  /** What an account has written lately, for the panel that asked. */
  async function loadContent(profileId: string) {
    const answer = await moderate({ do: "content", profile: profileId });
    return answer.ok ? ((answer.data ?? []) as ModerationWritten[]) : null;
  }

  const loadRecord = useCallback(async (profileId: string) => {
    setLoadedRecords((current) => new Map(current).set(profileId, null));
    const answer = await moderate({ do: "record", profile: profileId });
    setLoadedRecords((current) =>
      new Map(current).set(
        profileId,
        answer.ok && answer.data
          ? (answer.data as ModerationAccountRecord)
          : "failed",
      ),
    );
  }, []);

  // Working the queue from the keyboard. Each key presses the button the
  // focused card already has (`data-triage`), so the keyboard and the
  // pointer cannot disagree about what an action does.
  const dialogOpen = Boolean(profileTarget || removal || helpOpen);
  useEffect(() => {
    if (view !== "reports" || dialogOpen) return;
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const action = triageAction(event);
      if (!action) return;
      if (action === "help") {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }
      const list = listRef.current;
      if (!list) return;
      const cards = [...list.querySelectorAll<HTMLElement>("[data-report-id]")];
      if (!cards.length) return;
      const active = document.activeElement;
      const current =
        active instanceof HTMLElement
          ? active.closest<HTMLElement>("[data-report-id]")
          : null;
      if (action === "next" || action === "previous") {
        event.preventDefault();
        const index = current ? cards.indexOf(current) : -1;
        const target =
          action === "next"
            ? cards[Math.min(cards.length - 1, index + 1)]
            : cards[Math.max(0, index < 0 ? 0 : index - 1)];
        target.focus({ preventScroll: true });
        const reduced =
          document.documentElement.dataset.reduceMotion === "true" ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        target.scrollIntoView({
          block: "nearest",
          behavior: reduced ? "instant" : "smooth",
        });
        return;
      }
      if (!current) return;
      const control = current.querySelector<HTMLElement>(
        `[data-triage="${action}"]`,
      );
      if (!control || control.hasAttribute("disabled")) return;
      event.preventDefault();
      control.click();
      if (action === "note")
        requestAnimationFrame(() =>
          current.querySelector<HTMLTextAreaElement>("textarea")?.focus(),
        );
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [view, dialogOpen]);

  // The server-drawn console looks the same before hydration, when no key
  // does anything yet. This says the handlers are in, for the specs that
  // press keys, the way the catalogue search page does.
  useEffect(() => {
    mainRef.current?.setAttribute("data-hydrated", "true");
  }, []);

  const busy = Boolean(pending);
  const tabs: { id: QueueTab; label: string; icon: typeof Flag }[] = [
    { id: "OPEN", label: tri(lang, "Abertas", "Open", "Abiertas"), icon: Flag },
    {
      id: "REVIEWING",
      label: tri(lang, "Em análise", "Reviewing", "En revisión"),
      icon: Clock3,
    },
    // Beside the tab it narrows: the reports under review that are yours,
    // so what you took and left half done is one click away.
    {
      id: "MINE",
      label: tri(lang, "Minhas", "Mine", "Mías"),
      icon: UserCheck,
    },
    {
      id: "RESOLVED",
      label: tri(lang, "Resolvidas", "Resolved", "Resueltas"),
      icon: Check,
    },
    {
      id: "DISMISSED",
      label: tri(lang, "Descartadas", "Dismissed", "Descartadas"),
      icon: X,
    },
    { id: "ALL", label: t.allFeminine, icon: ShieldCheck },
  ];
  // Nothing is selected while one report is open by id.
  const selectedTab: QueueTab | null = state.report
    ? null
    : state.mine
      ? "MINE"
      : state.status;
  const tabCount = (id: QueueTab) =>
    id === "MINE" ? mineNow : (counts[id] ?? 0);
  const ANY = "*";
  const sort = effectiveSort(state);
  const auditFilters: AuditFilters = {
    by: state.by,
    action: state.action,
    who: state.who,
  };

  return (
    // At least a window tall, as its loading state is (moderation/loading.tsx),
    // so the footer stays below the fold whatever the queue holds. The
    // placeholder draws five reports (about 1550px at 1440); an empty queue
    // is a 96px box, and the footer rose from 1612px into the window when it
    // arrived (a layout shift of 0.19 at 1440, 0.12 on a phone). Keeping the
    // room of five reports under "A fila está limpa", which a quiet day
    // shows often, would leave more than a screen of nothing; a window's
    // height is enough for nothing in view to move.
    <main
      ref={mainRef}
      className="min-h-lvh w-full min-w-0 flex-1 px-3.5 pt-7 pb-12 sm:px-8 sm:pt-10 sm:pb-18"
      data-moderation
    >
      <div className="mx-auto w-full max-w-(--form-max) min-w-0">
        <header className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line pb-5 sm:pb-6">
          <h1 className="m-0 text-28 font-[620] tracking-[-0.045em] text-fg sm:text-30">
            {pageTitle}
          </h1>
          {/* Who you are, because what the buttons will let you do depends on it. */}
          <span
            className={statusPillClass({
              tone: actorRole === "ADMIN" ? "brand" : "neutral",
            })}
          >
            {moderationRoleLabel(actorRole, lang)}
          </span>
          <Tooltip
            label={tri(
              lang,
              "Atalhos do teclado (?)",
              "Keyboard shortcuts (?)",
              "Atajos de teclado (?)",
            )}
          >
            <button
              type="button"
              className={consoleButtonClass({
                tone: "quiet",
                // Only where a keyboard is likely: from 621px, on a pointer
                // that hovers and aims finely. A touch-only phone has no key
                // to press, and "?" still opens it wherever there is one.
                className:
                  "ml-auto hidden px-3 sm:pointer-fine:[@media(hover:hover)]:inline-flex",
              })}
              aria-label={tri(
                lang,
                "Atalhos do teclado",
                "Keyboard shortcuts",
                "Atajos de teclado",
              )}
              data-ui
              onClick={() => setHelpOpen(true)}
            >
              <Keyboard size={16} aria-hidden />
            </button>
          </Tooltip>
        </header>

        {/* Said once, politely, for every decision and undo. A refusal is
            drawn as an alert and said there instead, not here too: on its
            card, or at the foot of the window for an undo, a bulk decision,
            or a report the refresh takes away (somebody else decided it, or
            it is gone). */}
        <p className="sr-only" role="status" aria-live="polite">
          {notice && <span key={notice.n}>{notice.text}</span>}
        </p>

        {error && (
          <p
            className="mt-5 mb-0 rounded-10 border border-danger/30 bg-danger/9 px-3.5 py-3 text-12 text-danger"
            role="alert"
          >
            {error}
          </p>
        )}

        <nav
          className={tabBarClass({ className: "mt-5 mb-4.5 sm:mt-7" })}
          aria-label={tri(lang, "Seções", "Sections", "Secciones")}
        >
          {(
            [
              [
                "reports",
                tri(lang, "Denúncias", "Reports", "Denuncias"),
                openNow,
              ],
              ["accounts", tri(lang, "Contas", "Accounts", "Cuentas"), null],
              [
                "audit",
                tri(lang, "Auditoria", "Audit log", "Auditoría"),
                auditTotal,
              ],
            ] as const
          ).map(([id, label, count]) => (
            <button
              type="button"
              key={id}
              aria-current={view === id || undefined}
              className={tabClass()}
              data-ui
              onClick={() => switchView(id)}
            >
              {label}
              {count !== null && count > 0 && (
                <b className={tabCountClass()}>{count.toLocaleString(lang)}</b>
              )}
            </button>
          ))}
        </nav>

        <section
          className={consoleSectionClass}
          ref={queueRef}
          data-pagination-scope
          hidden={view !== "reports"}
          aria-labelledby="moderation-queue-title"
        >
          <h2 id="moderation-queue-title" className="sr-only">
            {tri(lang, "Denúncias", "Reports", "Denuncias")}
          </h2>

          {newReports && (
            <div
              className="mb-3.5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-10 border border-brand/30 bg-brand-wash px-3.5 py-2"
              role="status"
            >
              <span className="text-12 text-fg">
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
                className={consoleButtonClass({ tone: "primary" })}
                disabled={navigating}
                data-ui
                onClick={() =>
                  startNavigation(() => {
                    router.refresh();
                  })
                }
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

          <div
            className={tabBarClass({ wrap: true, className: "mb-3.5" })}
            role="tablist"
            aria-label={tri(
              lang,
              "Filtrar denúncias por estado",
              "Filter reports by state",
              "Filtrar denuncias por estado",
            )}
          >
            {tabs.map(({ id, label, icon: Icon }, index) => (
              <button
                type="button"
                role="tab"
                key={id}
                aria-selected={selectedTab === id}
                className={tabClass()}
                data-ui
                // With no tab selected the first one keeps the row reachable.
                tabIndex={
                  selectedTab === id || (selectedTab === null && index === 0)
                    ? 0
                    : -1
                }
                onClick={() => selectTab(id)}
                onKeyDown={(event) => {
                  if (
                    !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                      event.key,
                    )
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
                <Icon size={14} aria-hidden />
                {label}
                {tabCount(id) > 0 && (
                  <b className={tabCountClass()}>
                    {tabCount(id).toLocaleString(lang)}
                  </b>
                )}
              </button>
            ))}
          </div>

          {/* What the queue is narrowed to, in the address like the status. */}
          <div className="mb-3.5 grid min-w-0 gap-2 sm:flex sm:flex-wrap sm:items-center">
            <ConsoleSelect
              label={t.reason}
              value={state.reason ?? ANY}
              options={[
                { value: ANY, label: t.all },
                ...REPORT_REASONS.map((reason) => {
                  const Icon = reportReasonIcon(reason);
                  return {
                    value: reason,
                    label: reportReasonLabel(reason, lang),
                    icon: <Icon size={14} />,
                  };
                }),
              ]}
              onChange={(value) =>
                navigate(
                  {
                    reason:
                      value === ANY ? null : (value as QueueState["reason"]),
                    report: null,
                    page: 1,
                  },
                  true,
                )
              }
            />
            <ConsoleSelect
              label={tri(lang, "Tipo", "Kind", "Tipo")}
              value={state.kind ?? ANY}
              options={[
                { value: ANY, label: t.all },
                ...MODERATION_CONTENT_TYPES.map((kind) => ({
                  value: kind,
                  label: reportContentLabel(kind, lang),
                })),
              ]}
              onChange={(value) =>
                navigate(
                  {
                    kind: value === ANY ? null : (value as QueueState["kind"]),
                    report: null,
                    page: 1,
                  },
                  true,
                )
              }
            />
            <ConsoleSelect
              label={t.sort}
              value={sort}
              options={[
                { value: "oldest", label: t.oldest },
                { value: "newest", label: t.newest },
              ]}
              onChange={(value) =>
                navigate(
                  { sort: value as QueueState["sort"], report: null, page: 1 },
                  true,
                )
              }
            />
            {queueFiltered(state) && (
              <button
                type="button"
                className={consoleButtonClass({ tone: "quiet" })}
                data-ui
                onClick={() =>
                  navigate(
                    {
                      reason: null,
                      kind: null,
                      sort: null,
                      report: null,
                      page: 1,
                    },
                    true,
                  )
                }
              >
                {t.clearFilters}
              </button>
            )}
          </div>

          {!state.report &&
            (state.status === "OPEN" || state.status === "REVIEWING") && (
              <p className="m-0 mb-3 text-11 leading-normal text-muted">
                {tri(
                  lang,
                  "Segurança infantil, automutilação e violência vêm sempre primeiro.",
                  "Child safety, self-harm and violence always come first.",
                  "Seguridad infantil, autolesión y violencia van siempre primero.",
                )}
              </p>
            )}

          {selectable.length > 0 && (
            <label className="mb-2.5 inline-flex min-h-10 cursor-pointer items-center gap-2.5 text-11 font-semibold text-dim">
              <Checkbox
                checked={selected.length === selectable.length}
                indeterminate={
                  selected.length > 0 && selected.length < selectable.length
                }
                onCheckedChange={(checked) =>
                  setSelection(
                    checked
                      ? new Set(selectable.map((report) => report.id))
                      : new Set(),
                  )
                }
              />
              {tri(
                lang,
                "Selecionar as desta página",
                "Select this page",
                "Seleccionar las de esta página",
              )}
            </label>
          )}

          <div
            ref={listRef}
            className={cn(
              "grid min-w-0 gap-3 outline-none transition-opacity duration-(--motion-quick)",
              navigating && "opacity-55",
            )}
            aria-busy={navigating}
            tabIndex={-1}
            data-pagination-start
          >
            {/* Inside the list, so the scroll that lands on the report also
                shows why the queue is down to one. */}
            {state.report && (
              <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-10 border border-line-strong bg-raised px-3.5 py-2">
                <span className="min-w-0 text-12 text-dim">
                  {tri(
                    lang,
                    "Mostrando só a denúncia aberta pela auditoria, no estado em que está agora.",
                    "Showing only the report opened from the audit log, as it stands now.",
                    "Mostrando solo la denuncia abierta desde la auditoría, en el estado en que está ahora.",
                  )}
                </span>
                <button
                  type="button"
                  className={consoleButtonClass()}
                  disabled={navigating}
                  data-ui
                  onClick={() => navigate({ report: null, page: 1 }, true)}
                >
                  {tri(
                    lang,
                    "Mostrar a fila",
                    "Show the queue",
                    "Mostrar la cola",
                  )}
                </button>
              </div>
            )}
            {rows.length === 0 ? (
              <p className={consoleEmptyClass}>
                {!state.report && (
                  <Check size={20} aria-hidden className="text-success" />
                )}
                {state.report
                  ? tri(
                      lang,
                      "Esta denúncia não existe mais.",
                      "This report no longer exists.",
                      "Esta denuncia ya no existe.",
                    )
                  : state.mine && !queueFiltered(state)
                    ? tri(
                        lang,
                        "Nenhuma denúncia em análise com você.",
                        "You are not reviewing any reports.",
                        "No estás revisando ninguna denuncia.",
                      )
                    : state.status === "OPEN" && !queueFiltered(state)
                      ? tri(
                          lang,
                          "Nada aberto. A fila está limpa.",
                          "Nothing open. The queue is clear.",
                          "Nada abierto. La cola está limpia.",
                        )
                      : tri(
                          lang,
                          "Nenhuma denúncia com esses filtros.",
                          "No reports match these filters.",
                          "Ninguna denuncia con estos filtros.",
                        )}
              </p>
            ) : (
              rows.map((report) => {
                const record = report.target_profile_id
                  ? recordStates.get(report.target_profile_id)
                  : undefined;
                const open =
                  report.status === "OPEN" || report.status === "REVIEWING";
                const decidable = mayDecide(report);
                return (
                  <ReportCard
                    key={report.id}
                    report={report}
                    record={record && record !== "failed" ? record : undefined}
                    lang={lang}
                    viewerId={viewerId}
                    actorRole={actorRole}
                    busy={busy}
                    pendingKey={pending}
                    error={cardErrors.get(report.id) ?? null}
                    decidable={decidable}
                    selectable={open && decidable}
                    selected={selection.has(report.id)}
                    onSelect={(on) =>
                      setSelection((current) => {
                        const next = new Set(current);
                        if (on) next.add(report.id);
                        else next.delete(report.id);
                        return next;
                      })
                    }
                    onDecide={(one, next, note) => void decide(one, next, note)}
                    onRemove={(next, note) => {
                      cardError(report.id, null);
                      setRemoval({ removal: next, note });
                    }}
                    onAct={(account: ReportedAccount, action) =>
                      setProfileTarget({ profile: account, action })
                    }
                  />
                );
              })
            )}
          </div>

          <Pagination
            jump={false}
            page={page}
            totalPages={pageCount}
            pending={navigating}
            lang={lang}
            onGo={(next) => navigate({ page: next })}
          />
        </section>

        <div className="min-w-0" hidden={view !== "accounts"}>
          <AccountPanel
            lang={lang}
            actorRole={actorRole}
            viewerId={viewerId}
            term={term}
            searchedTerm={searchedTerm}
            onTermChange={setTerm}
            results={searchResults}
            bans={banByProfile}
            searching={searching}
            busy={busy}
            onSearch={(asked) => void runSearch(asked)}
            onClear={() => {
              setTerm("");
              setSearchedTerm("");
              setSearchResults([]);
              setFoundBans([]);
              setError(null);
              window.history.replaceState(null, "", addressFor({ q: "" }));
            }}
            onAct={(profile, action) => setProfileTarget({ profile, action })}
            loadContent={loadContent}
            loadRecord={(id) => void loadRecord(id)}
            records={recordStates}
            removedContent={removedContent}
            onRemoveContent={(item) => {
              setRemoval({
                removal:
                  item.kind === "SCREENSHOT"
                    ? {
                        kind: "SCREENSHOT",
                        reportId: null,
                        screenshotId: item.id,
                      }
                    : item.kind === "PROFILE_COMMENT" ||
                        item.kind === "CONTENT_COMMENT"
                      ? {
                          kind: "COMMENT",
                          table: item.kind,
                          reportId: null,
                          commentId: item.id,
                        }
                      : {
                          kind: "POST",
                          post: item.kind,
                          reportId: null,
                          postId: item.id,
                        },
                note: null,
              });
            }}
          />
        </div>

        <div className="min-w-0" hidden={view !== "audit"}>
          <AuditLog
            lang={lang}
            actions={actions}
            staff={staff}
            filters={auditFilters}
            page={auditPage}
            pageCount={auditPageCount}
            total={auditTotal}
            busy={navigating}
            onGo={(next) => navigate({ audit: next })}
            onFilter={(next) => navigate({ ...next, audit: 1 })}
            onOpenReport={openReport}
          />
          <p className="mt-5 mb-0 text-center text-10 text-muted">
            {tri(
              lang,
              "Cada decisão entra na auditoria com seu nome.",
              "Every decision enters the audit log under your name.",
              "Cada decisión entra en la auditoría con tu nombre.",
            )}
          </p>
        </div>
      </div>

      {/* A refused decision, the undo and the bulk bar share the foot of the
          window, stacked, clear of the phone's home indicator: in view
          wherever the queue is scrolled. */}
      {(decisionError || undo || selected.length > 0) && (
        <div className="pointer-events-none fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-(--layer-toast) flex flex-col items-center gap-2 sm:inset-x-6">
          {decisionError && (
            <div className="pointer-events-auto flex w-full max-w-[520px] min-w-0 items-start gap-2 rounded-10 border border-danger/40 bg-overlay py-1.5 pr-1.5 pl-3.5 text-12 text-danger shadow-[0_10px_30px_var(--overlay-shadow)]">
              {/* The alert is the sentence alone, not the button beside it. */}
              <p className="m-0 min-w-0 flex-1 py-1.5 text-pretty" role="alert">
                {decisionError}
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
                  onClick={() => setDecisionError(null)}
                >
                  <X size={14} aria-hidden />
                </button>
              </Tooltip>
            </div>
          )}
          {undo && (
            <div
              className="pointer-events-auto flex w-full max-w-[520px] min-w-0 items-center gap-3 rounded-10 border border-control bg-overlay py-1.5 pr-1.5 pl-3.5 text-12 text-fg shadow-[0_10px_30px_var(--overlay-shadow)]"
              key={undo.n}
            >
              <span className="min-w-0 flex-1 truncate">
                {settledLabel(undo.status)}
              </span>
              <button
                type="button"
                className={consoleButtonClass({ tone: "primary" })}
                disabled={busy}
                data-ui
                onClick={() => void undoDecision()}
              >
                <Undo2 size={13} aria-hidden />
                {tri(lang, "Desfazer", "Undo", "Deshacer")}
              </button>
            </div>
          )}
          {selected.length > 0 && view === "reports" && (
            <div
              className="pointer-events-auto grid w-full max-w-[720px] min-w-0 gap-2 rounded-12 border border-control bg-overlay p-2.5 shadow-[0_10px_30px_var(--overlay-shadow)] sm:flex sm:items-center"
              role="region"
              aria-label={tri(
                lang,
                "Decisão em lote",
                "Bulk decision",
                "Decisión en lote",
              )}
            >
              <span className="px-1 text-12 font-semibold whitespace-nowrap text-fg tabular-nums">
                {tri(
                  lang,
                  `${selected.length} ${selected.length === 1 ? "selecionada" : "selecionadas"}`,
                  `${selected.length} selected`,
                  `${selected.length} ${selected.length === 1 ? "seleccionada" : "seleccionadas"}`,
                )}
              </span>
              <input
                type="text"
                value={bulkNote}
                maxLength={1000}
                onChange={(event) => setBulkNote(event.target.value)}
                aria-label={tri(
                  lang,
                  "Nota interna para todas",
                  "Internal note for all of them",
                  "Nota interna para todas",
                )}
                placeholder={tri(
                  lang,
                  "Nota interna para todas (opcional)",
                  "Internal note for all (optional)",
                  "Nota interna para todas (opcional)",
                )}
                className={cn(
                  consoleFieldClass,
                  "min-h-10 py-0 text-12 sm:flex-1",
                )}
              />
              <div className="grid grid-cols-3 gap-2 sm:flex">
                <button
                  type="button"
                  className={consoleButtonClass({ tone: "quiet" })}
                  disabled={busy}
                  data-ui
                  onClick={() => setSelection(new Set())}
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  className={consoleButtonClass()}
                  disabled={busy}
                  data-ui
                  onClick={() => void decideSelected("DISMISSED")}
                >
                  {pending === "bulk-DISMISSED" ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : (
                    <X size={13} aria-hidden />
                  )}
                  {tri(lang, "Descartar", "Dismiss", "Descartar")}
                </button>
                <button
                  type="button"
                  className={consoleButtonClass({ tone: "primary" })}
                  disabled={busy}
                  data-ui
                  onClick={() => void decideSelected("RESOLVED")}
                >
                  {pending === "bulk-RESOLVED" ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : (
                    <Check size={13} aria-hidden />
                  )}
                  {tri(lang, "Resolver", "Resolve", "Resolver")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <ModerationDialogs
        lang={lang}
        actorRole={actorRole}
        profileTarget={profileTarget}
        removal={removal}
        pending={pending}
        onClose={() => {
          setProfileTarget(null);
          setRemoval(null);
        }}
        onProfileDone={(profile, action) => {
          setSearchResults((current) =>
            current.map((row) =>
              row.id === profile.id ? applyAction(row, action) : row,
            ),
          );
          void loadRecord(profile.id);
          announce(
            tri(lang, "Ação aplicada.", "Action applied.", "Acción aplicada."),
          );
          refreshQueue();
        }}
        onBanChanged={(profileId, ban) =>
          setFoundBans((current) => [
            ...current.filter((row) => row.profile_id !== profileId),
            ...(ban ? [ban] : []),
          ])
        }
        onRemovalDone={(done, note, outcome) => {
          // Straight from an account, there is no report to call resolved:
          // only the row in the panel to cross out, which is down either way.
          if (done.kind !== "SPOILER")
            setRemovedContent((current) =>
              new Set(current).add(removalId(done)),
            );
          // Resolved only when the database says the report is: a removal of
          // something already down changes nothing, and its report may still
          // be open.
          if (done.reportId && outcome.report === "RESOLVED")
            land(done.reportId, "RESOLVED", note);
          announce(removalMessage(done, outcome));
          refreshOpenReportCount();
          refreshQueue();
        }}
        setPending={setPending}
      />

      <TriageHelp open={helpOpen} onOpenChange={setHelpOpen} lang={lang} />
    </main>
  );
}

/** What a decided action does to the row on screen. */
function applyAction(
  profile: ModerationProfile,
  action: ProfileAction,
): ModerationProfile {
  if (action === "VERIFY") return { ...profile, verified: true };
  if (action === "UNVERIFY") return { ...profile, verified: false };
  return profile;
}
