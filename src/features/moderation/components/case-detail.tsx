"use client";

import {
  BookOpen,
  Check,
  Clock3,
  ExternalLink,
  LoaderCircle,
  MessageSquareOff,
  NotebookPen,
  ShieldCheck,
  Trash2,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode, Ref } from "react";
import { Avatar } from "@/components/shared/avatar";
import { LoadError } from "@/components/ui/load-error";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  CASE_HISTORY_LIMIT,
  caseStatusLabel,
  caseTitle,
  historyRuns,
  isOpenStatus,
  partyHandle,
  partyName,
  priorityLabel,
  removalForCase,
  removalLabel,
  reporterOftenDismissed,
  reporterRecord,
  spoilerForCase,
} from "@/features/moderation/cases";
import {
  moderationActionCountLabel,
  moderationActionLabel,
  reportContentLabel,
  reportStatusLabel,
  targetMedia,
} from "@/features/moderation/moderation";
import { moderationReasonText } from "@/features/moderation/infractions";
import {
  CRITICAL_REPORT_REASONS,
  reportReasonLabel,
} from "@/features/moderation/report-reasons";
import type {
  CaseReport,
  ModerationAction,
  ModerationCase,
  ModerationCaseDetail,
  ProfileAction,
  Removal,
} from "@/features/moderation/types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { CaseAuthor } from "./case-author";
import { CaseKindIcon } from "./case-row";
import {
  consoleButtonClass,
  consoleEyebrowClass,
  consoleFieldClass,
  consoleLinkClass,
  reportStatusPillClass,
} from "./console-classes";
import type { ActionTarget } from "./moderation-dialogs";
import { ModerationTime } from "./moderation-time";
import { PriorityMark } from "./priority-mark";
import { ArcadePlay, ReportTarget, reportOpenHref } from "./report-target";
import { ArcadeCaseActions } from "@/features/arcade/components/moderation/arcade-case-actions";

export type CaseMove = "REVIEWING" | "OPEN" | "RESOLVED" | "DISMISSED";

/** The removals staff make, which say the content was taken down by them. */
const REMOVALS = new Set([
  "COMMENT_REMOVED",
  "SCREENSHOT_REMOVED",
  "REVIEW_REMOVED",
  "ENTRY_REMOVED",
  "LIST_REMOVED",
]);

/**
 * One case, and everything a moderator needs to decide it.
 *
 * In the order the decision is made: what was reported, at reading size;
 * who reported it, why, and how often they have been right; who wrote it and
 * what is already on their record; then the decision itself, held at the
 * foot of the case where it never scrolls away. The report cards put the
 * account and its Banir above the content being judged.
 *
 * `item` is the case as the list has it (with this session's decisions drawn
 * over it), so the case opens at once; `detail`, read when it is opened,
 * fills in the whole text, the reports and the history.
 */
export function CaseDetail({
  lang,
  item,
  detail,
  loading,
  failed,
  onRetry,
  viewerId,
  actorRole,
  now,
  decidable,
  note,
  onNote,
  noteOpen,
  onNoteOpen,
  pendingKey,
  busy,
  error,
  onDecide,
  onRemove,
  onAct,
  onOpenCase,
  onAccounts,
  closeControl,
  headingRef,
}: {
  lang: UiLang;
  item: ModerationCase;
  detail: ModerationCaseDetail | null;
  loading: boolean;
  failed: boolean;
  onRetry: () => void;
  viewerId: string;
  actorRole: "MODERATOR" | "ADMIN";
  now: number;
  /**
   * Whether the reader may decide this case (`mayDecideReport`): not one
   * about themselves, nor, for a moderator, one about staff. Without it the
   * case offers no decision, removal or note, only who decides instead.
   */
  decidable: boolean;
  note: string;
  onNote: (note: string) => void;
  noteOpen: boolean;
  onNoteOpen: (open: boolean) => void;
  /** The action on its way, as `<kind>-<case key>-<move>`. */
  pendingKey: string | null;
  busy: boolean;
  /** A refusal this case produced, drawn on it rather than at the top. */
  error: string | null;
  onDecide: (move: CaseMove) => void;
  onRemove: (removal: Removal) => void;
  onAct: (account: ActionTarget, action: ProfileAction) => void;
  onOpenCase: (key: string) => void;
  onAccounts: (handle: string) => void;
  /** The sheet's close button, drawn in the header; none in the pane. */
  closeControl?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const open = isOpenStatus(item.status);
  const reports = detail?.reports ?? null;
  const history = detail?.history ?? [];
  const target = detail?.case.target ?? item.target;
  const openReports = item.report_ids;
  const removal =
    open && decidable ? removalForCase({ ...item, target }, openReports) : null;
  const spoiler =
    open && decidable ? spoilerForCase({ ...item, target }, openReports) : null;
  const openHref = reportOpenHref(target, lang);
  const titleId = `case-title-${item.case_key}`;
  const worst = item.reasons[0]?.reason ?? "OTHER";
  const removedByStaff = history.some((line) => REMOVALS.has(line.action));
  const pending = (move: string) =>
    pendingKey === `case-${item.case_key}-${move}`;
  const spin = (move: string, icon: ReactNode) =>
    pending(move) ? (
      <LoaderCircle className="spin" size={14} aria-hidden />
    ) : (
      icon
    );

  return (
    <article
      // Laid out by its own width, not the window's: beside the list at
      // 1024px it is narrower than a phone held sideways, and the decision
      // row it drew in one line there ran past the pane.
      className="@container/case flex min-h-0 min-w-0 flex-1 flex-col"
      aria-labelledby={titleId}
      data-case-detail={item.case_key}
      data-status={item.status}
    >
      <header className="flex-none border-b border-line px-4 pt-3 pb-3.5 sm:px-5">
        <div className="flex min-h-9 min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-12 text-muted">
          <PriorityMark level={item.priority_level} lang={lang} />
          <span
            className={cn(
              item.priority_level === "critical" && "font-semibold text-danger",
            )}
            aria-hidden
          >
            {priorityLabel(item.priority_level, lang)}
          </span>
          <span aria-hidden>·</span>
          <span className="inline-flex min-w-0 items-center gap-1">
            <CaseKindIcon
              kind={item.content_type}
              size={13}
              className="flex-none"
            />
            {reportContentLabel(
              item.content_type,
              lang,
              targetMedia(item.target),
            )}
          </span>
          <span
            className={statusPillClass({
              tone:
                item.status === "RESOLVED"
                  ? "success"
                  : item.claimed_by
                    ? "brand"
                    : "neutral",
            })}
          >
            {caseStatusLabel(item, lang)}
          </span>
          {closeControl && (
            <span className="ml-auto flex-none">{closeControl}</span>
          )}
        </div>
        <h2
          id={titleId}
          ref={headingRef}
          tabIndex={-1}
          className="m-0 mt-1.5 text-17 leading-snug font-semibold text-fg outline-none [overflow-wrap:anywhere]"
        >
          {caseTitle({ ...item, target }, lang)}
        </h2>
        <p className="m-0 mt-1.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-12 text-muted">
          {/* Both numbers count the same reports (every one in the case),
              and how many are still open is said apart, when not all are. */}
          <span>
            {tri(
              lang,
              `${item.report_count} ${item.report_count === 1 ? "denúncia" : "denúncias"} de ${item.reporter_count} ${item.reporter_count === 1 ? "pessoa" : "pessoas"}`,
              `${item.report_count} ${item.report_count === 1 ? "report" : "reports"} from ${item.reporter_count} ${item.reporter_count === 1 ? "person" : "people"}`,
              `${item.report_count} ${item.report_count === 1 ? "denuncia" : "denuncias"} de ${item.reporter_count} ${item.reporter_count === 1 ? "persona" : "personas"}`,
            )}
            {open &&
              item.open_count > 0 &&
              item.open_count < item.report_count &&
              tri(
                lang,
                ` · ${item.open_count} ${item.open_count === 1 ? "aberta" : "abertas"}`,
                ` · ${item.open_count} open`,
                ` · ${item.open_count} ${item.open_count === 1 ? "abierta" : "abiertas"}`,
              )}
          </span>
          <span className="inline-flex items-center gap-1">
            {tri(lang, "primeira", "first", "primera")}
            <ModerationTime value={item.first_reported_at} lang={lang} />
          </span>
          {openHref && (
            <Link
              href={openHref}
              target="_blank"
              className={cn(consoleLinkClass, "font-semibold")}
              data-triage="open-content"
              data-ui
            >
              {tri(
                lang,
                "Abrir o conteúdo denunciado",
                "Open the reported content",
                "Abrir el contenido denunciado",
              )}
              <ExternalLink size={12} aria-hidden />
            </Link>
          )}
        </p>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="grid min-w-0 content-start gap-6 px-4 py-4 sm:px-5 @3xl/case:grid-cols-[minmax(0,1fr)_17.5rem] @3xl/case:items-start">
          <div className="grid min-w-0 content-start gap-6">
            {!open && <Decided item={item} detail={detail} lang={lang} />}

            <section
              className="grid min-w-0 gap-3"
              aria-labelledby={`${titleId}-content`}
            >
              <h3
                id={`${titleId}-content`}
                className={cn(consoleEyebrowClass, "m-0")}
              >
                {tri(
                  lang,
                  "Conteúdo denunciado",
                  "Reported content",
                  "Contenido denunciado",
                )}
              </h3>
              <ReportTarget
                target={target}
                reason={worst}
                lang={lang}
                full
                removedByStaff={removedByStaff}
              />
              {item.content_type === "ARCADE_APP" && item.content_id && (
                <ArcadeCaseActions
                  lang={lang}
                  appId={item.content_id}
                  status={target.status ?? null}
                  reports={open && decidable ? openReports : []}
                  busy={busy}
                />
              )}
              {(removal || spoiler) && (
                <div className="flex min-w-0 flex-wrap gap-2">
                  {removal && (
                    <button
                      type="button"
                      className={consoleButtonClass({
                        tone: "danger",
                        size: "sm",
                      })}
                      disabled={busy}
                      data-triage="remove"
                      data-ui
                      onClick={() => onRemove(removal)}
                    >
                      {removal.kind === "COMMENT" ? (
                        <MessageSquareOff size={13} aria-hidden />
                      ) : (
                        <Trash2 size={13} aria-hidden />
                      )}
                      {removalLabel(removal, lang)}
                    </button>
                  )}
                  {spoiler && (
                    <button
                      type="button"
                      className={consoleButtonClass({ size: "sm" })}
                      disabled={busy}
                      data-ui
                      onClick={() => onRemove(spoiler)}
                    >
                      <BookOpen size={13} aria-hidden />
                      {removalLabel(spoiler, lang)}
                    </button>
                  )}
                </div>
              )}
            </section>

            <section
              className="grid min-w-0 gap-2"
              aria-labelledby={`${titleId}-reports`}
            >
              <h3
                id={`${titleId}-reports`}
                className={cn(
                  consoleEyebrowClass,
                  "m-0 flex items-center gap-2",
                )}
              >
                {tri(lang, "Denúncias", "Reports", "Denuncias")}
                <span className="font-normal tracking-normal normal-case tabular-nums">
                  {item.report_count.toLocaleString(lang)}
                </span>
              </h3>
              <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1.5 p-0">
                {item.reasons.map((one) => (
                  <li
                    key={one.reason}
                    className={statusPillClass({
                      tone: CRITICAL_REPORT_REASONS.includes(one.reason)
                        ? "danger"
                        : "neutral",
                      className: "h-6 px-2.5 text-11",
                    })}
                  >
                    {reportReasonLabel(one.reason, lang)}
                    <span className="tabular-nums opacity-80">{one.count}</span>
                  </li>
                ))}
              </ul>
              {failed ? (
                <LoadError
                  lang={lang}
                  what={tri(
                    lang,
                    "as denúncias do caso",
                    "the case's reports",
                    "las denuncias del caso",
                  )}
                  onRetry={onRetry}
                />
              ) : reports ? (
                <ol className="m-0 grid min-w-0 list-none p-0">
                  {reports.map((report) => (
                    <ReportItem key={report.id} report={report} lang={lang} />
                  ))}
                </ol>
              ) : (
                <div className="grid gap-3 py-2" aria-hidden>
                  {Array.from(
                    { length: Math.min(3, Math.max(1, item.report_count)) },
                    (_, index) => (
                      <span key={index} className="grid gap-2">
                        <span className="flex items-center gap-2">
                          <span className="skeleton-block size-6 rounded-full" />
                          <span className="skeleton-block h-3.5 w-40" />
                        </span>
                        <span className="skeleton-block ml-8 h-3.5 w-3/4" />
                      </span>
                    ),
                  )}
                </div>
              )}
              {loading && reports && (
                <span className="sr-only" role="status">
                  {tri(
                    lang,
                    "Atualizando o caso…",
                    "Refreshing the case…",
                    "Actualizando el caso…",
                  )}
                </span>
              )}
            </section>

            {history.length > 0 && (
              <section
                className="grid min-w-0 gap-2"
                aria-labelledby={`${titleId}-history`}
              >
                <h3
                  id={`${titleId}-history`}
                  className={cn(consoleEyebrowClass, "m-0")}
                >
                  {tri(lang, "Histórico", "History", "Historial")}
                </h3>
                <ol className="m-0 grid min-w-0 list-none gap-1 p-0">
                  {historyRuns(history).map(({ line, count }) => (
                    <HistoryLine
                      key={line.id}
                      line={line}
                      count={count}
                      lang={lang}
                    />
                  ))}
                </ol>
                {history.length >= CASE_HISTORY_LIMIT && (
                  <p className="m-0 text-11 text-muted">
                    {tri(
                      lang,
                      `Mostrando as ${CASE_HISTORY_LIMIT} linhas mais recentes do histórico.`,
                      `Showing the ${CASE_HISTORY_LIMIT} most recent lines of the history.`,
                      `Se muestran las ${CASE_HISTORY_LIMIT} líneas más recientes del historial.`,
                    )}
                  </p>
                )}
              </section>
            )}
          </div>

          <CaseAuthor
            lang={lang}
            item={item}
            detail={detail}
            loading={loading}
            viewerId={viewerId}
            actorRole={actorRole}
            now={now}
            busy={busy}
            decidable={decidable && open}
            onAct={onAct}
            onOpenCase={onOpenCase}
            onAccounts={onAccounts}
          />
        </div>
      </div>

      {open && (
        <footer className="grid flex-none gap-2.5 border-t border-line bg-panel px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5">
          {item.claimed_by && (
            <p className="m-0 flex min-w-0 items-center gap-1.5 text-12 text-muted">
              <Avatar person={item.claimed_by} size="xs" />
              <span className="min-w-0 truncate">
                {item.claimed_by_me
                  ? tri(
                      lang,
                      "Em análise com você",
                      "You are reviewing this",
                      "La estás revisando tú",
                    )
                  : tri(
                      lang,
                      `Em análise com ${partyName(item.claimed_by, lang)}`,
                      `Being reviewed by ${partyName(item.claimed_by, lang)}`,
                      `En revisión con ${partyName(item.claimed_by, lang)}`,
                    )}
              </span>
            </p>
          )}
          {decidable ? (
            <>
              {noteOpen && (
                <textarea
                  className={cn(consoleFieldClass, "text-13")}
                  value={note}
                  rows={2}
                  maxLength={1000}
                  aria-label={tri(
                    lang,
                    "Nota interna da decisão",
                    "Internal decision note",
                    "Nota interna de la decisión",
                  )}
                  placeholder={tri(
                    lang,
                    "Fica só para a equipe, e entra na auditoria com a decisão.",
                    "Stays with the team, and joins the audit log with the decision.",
                    "Queda solo para el equipo, y entra en la auditoría con la decisión.",
                  )}
                  onChange={(event) => onNote(event.target.value)}
                  data-case-note
                />
              )}
              <div className="grid min-w-0 grid-cols-2 gap-2 @xl/case:flex @xl/case:items-center">
                <button
                  type="button"
                  className={consoleButtonClass({
                    tone: "quiet",
                    className: "@xl/case:mr-auto",
                  })}
                  aria-expanded={noteOpen}
                  data-triage="note"
                  data-ui
                  onClick={() => onNoteOpen(!noteOpen)}
                >
                  <NotebookPen size={14} aria-hidden />
                  {tri(lang, "Nota interna", "Internal note", "Nota interna")}
                  {note.trim() && !noteOpen && (
                    <span
                      className="size-1.5 rounded-full bg-brand-bright"
                      aria-hidden
                    />
                  )}
                </button>
                {item.claimed_by_me ? (
                  <button
                    type="button"
                    className={consoleButtonClass()}
                    disabled={busy}
                    data-triage="take"
                    data-ui
                    onClick={() => onDecide("OPEN")}
                  >
                    {spin("OPEN", <Undo2 size={14} aria-hidden />)}
                    {tri(
                      lang,
                      "Devolver à fila",
                      "Release",
                      "Devolver a la cola",
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={consoleButtonClass()}
                    disabled={busy}
                    data-triage="take"
                    data-ui
                    onClick={() => onDecide("REVIEWING")}
                  >
                    {spin("REVIEWING", <Clock3 size={14} aria-hidden />)}
                    {item.claimed_by
                      ? tri(lang, "Assumir", "Take over", "Asumir")
                      : tri(
                          lang,
                          "Assumir análise",
                          "Start review",
                          "Empezar revisión",
                        )}
                  </button>
                )}
                <button
                  type="button"
                  className={consoleButtonClass()}
                  disabled={busy}
                  data-triage="dismiss"
                  data-ui
                  onClick={() => onDecide("DISMISSED")}
                >
                  {spin("DISMISSED", <X size={14} aria-hidden />)}
                  {tri(lang, "Descartar", "Dismiss", "Descartar")}
                </button>
                <button
                  type="button"
                  className={consoleButtonClass({
                    tone: "solid",
                    className: "@xl/case:min-w-28",
                  })}
                  disabled={busy}
                  data-triage="resolve"
                  data-ui
                  onClick={() => onDecide("RESOLVED")}
                >
                  {spin("RESOLVED", <Check size={14} aria-hidden />)}
                  {tri(lang, "Resolver", "Resolve", "Resolver")}
                </button>
              </div>
            </>
          ) : (
            <p className="m-0 flex min-w-0 items-start gap-1.5 text-12 leading-normal text-muted">
              <ShieldCheck
                size={13}
                aria-hidden
                className="mt-0.5 flex-none text-dim"
              />
              {item.target_profile_id === viewerId
                ? tri(
                    lang,
                    "Este caso é sobre você. Outra pessoa da equipe decide.",
                    "This case is about you. Someone else on the team decides it.",
                    "Este caso es sobre ti. Otra persona del equipo lo decide.",
                  )
                : tri(
                    lang,
                    "Este caso é sobre alguém da equipe. Quem decide é um admin.",
                    "This case is about someone on the team. An admin decides it.",
                    "Este caso es sobre alguien del equipo. Lo decide un admin.",
                  )}
            </p>
          )}
          {error && (
            <p
              className="m-0 rounded-8 border border-danger/30 bg-danger/10 px-3 py-2 text-12 leading-normal text-danger"
              role="alert"
            >
              {error}
            </p>
          )}
        </footer>
      )}
    </article>
  );
}

/**
 * One report of the case: who sent it and how often they have been right,
 * why, in their words, and where it stands when it is not open.
 */
function ReportItem({ report, lang }: { report: CaseReport; lang: UiLang }) {
  const record = reporterRecord(report.reporter_stats, lang);
  const doubtful = reporterOftenDismissed(report.reporter_stats);
  const open = isOpenStatus(report.status);
  return (
    <li
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-1 border-b border-line py-3 first:pt-1 last:border-b-0"
      data-case-report={report.id}
    >
      <Avatar
        person={report.reporter}
        size="sm"
        className="row-span-3 mt-0.5"
      />
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        {report.reporter?.username ? (
          <Link
            href={`/${lang}/u/${report.reporter.username}`}
            target="_blank"
            className={cn(
              consoleLinkClass,
              "min-w-0 text-13 font-semibold text-fg",
            )}
            data-ui
          >
            <span className="min-w-0 truncate">
              {partyName(report.reporter, lang)}
            </span>
          </Link>
        ) : (
          <span className="text-13 text-muted italic">
            {partyName(report.reporter, lang)}
          </span>
        )}
        {report.reporter?.display_name && report.reporter.username && (
          <span className="min-w-0 truncate text-12 text-muted">
            {partyHandle(report.reporter, lang)}
          </span>
        )}
        <ModerationTime
          value={report.created_at}
          lang={lang}
          className="ml-auto text-11 text-muted"
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={statusPillClass({
            tone: CRITICAL_REPORT_REASONS.includes(report.reason)
              ? "danger"
              : "neutral",
          })}
        >
          {reportReasonLabel(report.reason, lang)}
        </span>
        {!open && (
          <span className={reportStatusPillClass(report.status)}>
            {reportStatusLabel(report.status, lang)}
          </span>
        )}
        {record && (
          <span
            className={cn("text-11", doubtful ? "text-warning" : "text-muted")}
          >
            {record}
          </span>
        )}
      </div>
      <p
        className={cn(
          "m-0 text-13 leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]",
          report.details ? "text-dim" : "text-muted italic",
        )}
      >
        {report.details ||
          tri(
            lang,
            "Quem denunciou não escreveu nada.",
            "The reporter wrote nothing.",
            "Quien denunció no escribió nada.",
          )}
      </p>
      {report.play && (
        <p className="col-start-2 m-0">
          <ArcadePlay play={report.play} lang={lang} compact />
        </p>
      )}
      {report.moderator_note && (
        <p className="col-start-2 m-0 text-12 leading-normal text-muted [overflow-wrap:anywhere]">
          <span className="font-semibold">
            {tri(lang, "Nota interna: ", "Internal note: ", "Nota interna: ")}
          </span>
          {report.moderator_note}
        </p>
      )}
    </li>
  );
}

/**
 * A line of the case's history: what somebody did, when, and why; `count`
 * identical lines in the same moment are said as one (`historyRuns`).
 */
function HistoryLine({
  line,
  count,
  lang,
}: {
  line: ModerationAction;
  count: number;
  lang: UiLang;
}) {
  const reason = moderationReasonText(line.reason, lang);
  const who =
    line.moderator_deleted || !line.moderator_username
      ? null
      : {
          username: line.moderator_username,
          display_name: line.moderator_display_name,
          avatar_url: line.moderator_avatar_url,
        };
  return (
    <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2.5 gap-y-0.5 py-1.5 text-12">
      <Avatar person={who} size="xs" className="mt-0.5" />
      <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-dim">
        <strong className="font-semibold text-fg">
          {moderationActionCountLabel(line.action, count, lang)}
        </strong>
        <span className="text-muted">
          {who
            ? tri(
                lang,
                `por @${who.username}`,
                `by @${who.username}`,
                `por @${who.username}`,
              )
            : tri(
                lang,
                "por uma conta excluída",
                "by a deleted account",
                "por una cuenta eliminada",
              )}
        </span>
        <ModerationTime
          value={line.created_at}
          lang={lang}
          className="text-11 text-muted"
        />
      </p>
      {reason && (
        <q className="col-start-2 block text-12 leading-normal text-muted [overflow-wrap:anywhere]">
          {reason}
        </q>
      )}
    </li>
  );
}

/**
 * How a closed case ended: who decided, when, the note, and what was done
 * beyond the decision (a removal, a warning, a suspension), which the report
 * cards never said.
 */
function Decided({
  item,
  detail,
  lang,
}: {
  item: ModerationCase;
  detail: ModerationCaseDetail | null;
  lang: UiLang;
}) {
  const resolved = item.status === "RESOLVED";
  const last = detail?.reports.find((report) => report.decider) ?? null;
  const done = [
    ...new Set(
      (detail?.history ?? [])
        .filter((line) => !line.action.startsWith("REPORT_"))
        .map((line) => moderationActionLabel(line.action, lang)),
    ),
  ];
  const notes = [
    ...new Set(
      (detail?.reports ?? [])
        .map((report) => report.moderator_note?.trim())
        .filter((note): note is string => Boolean(note)),
    ),
  ];
  return (
    <section
      className={cn(
        "grid min-w-0 gap-1.5 rounded-10 border px-3.5 py-3",
        resolved ? "border-success/30 bg-success/8" : "border-edge bg-raised",
      )}
      data-case-decided
    >
      <p
        className={cn(
          "m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-13 font-semibold",
          resolved ? "text-success" : "text-dim",
        )}
      >
        {resolved ? (
          <ShieldCheck size={15} aria-hidden />
        ) : (
          <X size={15} aria-hidden />
        )}
        <span>
          {last?.decider
            ? tri(
                lang,
                `${resolved ? "Resolvido" : "Descartado"} por ${partyHandle(last.decider, lang)}`,
                `${resolved ? "Resolved" : "Dismissed"} by ${partyHandle(last.decider, lang)}`,
                `${resolved ? "Resuelto" : "Descartado"} por ${partyHandle(last.decider, lang)}`,
              )
            : caseStatusLabel(item, lang)}
        </span>
        {(last?.decided_at ?? item.decided_at) && (
          <ModerationTime
            value={(last?.decided_at ?? item.decided_at)!}
            lang={lang}
            className="font-normal text-muted"
          />
        )}
      </p>
      {done.length > 0 && (
        <p className="m-0 text-12 text-dim">
          {tri(lang, "Feito: ", "Done: ", "Hecho: ")}
          {done.join(" · ")}
        </p>
      )}
      {notes.map((text) => (
        <p
          key={text}
          className="m-0 text-12 leading-normal text-dim [overflow-wrap:anywhere]"
        >
          <span className="font-semibold">
            {tri(lang, "Nota interna: ", "Internal note: ", "Nota interna: ")}
          </span>
          {text}
        </p>
      ))}
    </section>
  );
}
