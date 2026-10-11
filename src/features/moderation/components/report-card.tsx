"use client";

import {
  Ban,
  BookOpen,
  Check,
  Clock3,
  ExternalLink,
  Flag,
  LoaderCircle,
  MessageSquareOff,
  NotebookPen,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Undo2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { statusPillClass } from "@/components/ui/status-pill";
import { getMediaUrl } from "@/features/media/media-url";
import {
  deletedAccountLabel,
  reportContentLabel,
  reportStatusLabel,
} from "@/features/moderation/moderation";
import { reportReasonLabel } from "@/features/moderation/report-reasons";
import type {
  ModerationAccountRecord,
  ModerationParty,
  ModerationReport,
  ProfileAction,
  Removal,
} from "@/features/moderation/types";
import { avatarInitial } from "@/features/profile/avatar";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { AccountRecord } from "./account-record";
import {
  consoleButtonClass,
  consoleEyebrowClass,
  consoleFieldClass,
  consoleLinkClass,
  reportStatusPillClass,
} from "./console-classes";
import { ModerationTime } from "./moderation-time";
import { ReportTarget, reportOpenHref } from "./report-target";

type Decision = "REVIEWING" | "OPEN" | "RESOLVED" | "DISMISSED";

/** The account the report is about, as the console's profile dialog takes it. */
export type ReportedAccount = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: "USER" | "MODERATOR" | "ADMIN";
  verified: boolean;
  created_at: string;
};

const BORDER: Record<string, string> = {
  OPEN: "border-l-danger",
  REVIEWING: "border-l-brand-bright",
  RESOLVED: "border-l-success",
  DISMISSED: "border-l-line-strong",
};

/** What the card's removal button takes down, from what the report names. */
function removalFor(report: ModerationReport): Removal | null {
  const target = report.target;
  if (!target.exists || target.deleted || !report.content_id) return null;
  switch (report.content_type) {
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT":
      return {
        kind: "COMMENT",
        table: report.content_type,
        reportId: report.id,
        commentId: report.content_id,
      };
    case "SCREENSHOT":
      return {
        kind: "SCREENSHOT",
        reportId: report.id,
        screenshotId: report.content_id,
      };
    case "REVIEW":
    case "DIARY":
    case "LIST":
      return {
        kind: "POST",
        post: report.content_type,
        reportId: report.id,
        postId: report.content_id,
      };
    default:
      return null;
  }
}

/** The spoiler mark, for what can carry one and does not yet. */
function spoilerFor(report: ModerationReport): Removal | null {
  const target = report.target;
  if (!target.exists || target.deleted || target.contains_spoilers) return null;
  if (!report.content_id) return null;
  switch (report.content_type) {
    case "REVIEW":
    case "DIARY":
    case "SCREENSHOT":
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT":
      return {
        kind: "SPOILER",
        target: report.content_type,
        reportId: report.id,
        contentId: report.content_id,
      };
    default:
      return null;
  }
}

function removeLabel(removal: Removal, lang: UiLang) {
  if (removal.kind === "COMMENT") return uiText(lang).removeComment;
  if (removal.kind === "SCREENSHOT")
    return tri(lang, "Remover captura", "Remove screenshot", "Quitar captura");
  if (removal.kind === "POST")
    return removal.post === "REVIEW"
      ? tri(lang, "Remover avaliação", "Remove review", "Quitar reseña")
      : removal.post === "DIARY"
        ? tri(lang, "Remover sessão", "Remove session", "Quitar sesión")
        : tri(lang, "Remover lista", "Remove list", "Quitar lista");
  return tri(
    lang,
    "Marcar como spoiler",
    "Mark as a spoiler",
    "Marcar como spoiler",
  );
}

/**
 * One report, and everything a moderator needs to decide it.
 *
 * Its own component because its own state belongs to it: the note being typed
 * and whether the note is open are this card's business. Everything else is
 * the report as the server read it, with its target previewed, the reported
 * account's record beside it, and the buttons a decision needs, each also
 * reachable from the keyboard through `data-triage`.
 */
export function ReportCard({
  report,
  record,
  lang,
  viewerId,
  actorRole,
  busy,
  pendingKey,
  error,
  decidable,
  selectable,
  selected,
  onSelect,
  onDecide,
  onRemove,
  onAct,
}: {
  report: ModerationReport;
  record: ModerationAccountRecord | undefined;
  lang: UiLang;
  viewerId: string;
  actorRole: "MODERATOR" | "ADMIN";
  busy: boolean;
  pendingKey: string | null;
  /** A refusal this card produced, drawn on the card rather than at the top. */
  error: string | null;
  /**
   * Whether the reader may decide this report (`mayDecideReport`): not one
   * about themselves, nor, for a moderator, one about staff. Without it the
   * card has no decision, removal or note to offer, only who decides instead.
   */
  decidable: boolean;
  selectable: boolean;
  selected: boolean;
  onSelect: (selected: boolean) => void;
  onDecide: (
    report: ModerationReport,
    next: Decision,
    note: string | null,
  ) => void;
  onRemove: (removal: Removal, note: string | null) => void;
  onAct: (account: ReportedAccount, action: ProfileAction) => void;
}) {
  const [note, setNote] = useState(report.moderator_note ?? "");
  const [noteOpen, setNoteOpen] = useState(false);

  /**
   * A draft survives a refresh; somebody else's note replaces it.
   *
   * The draft has to outlive the refresh that follows every decision on the
   * page. But it must not outlive a real change: if the server sends a note
   * this card has not seen, whoever wrote it knew something, and a stale
   * draft on top of it would be read as the decision's justification.
   */
  const serverNote = report.moderator_note ?? "";
  const [lastServerNote, setLastServerNote] = useState(serverNote);
  if (serverNote !== lastServerNote) {
    setLastServerNote(serverNote);
    setNote(serverNote);
  }

  const decided = report.status === "RESOLVED" || report.status === "DISMISSED";
  const mine = report.status === "REVIEWING" && report.reviewed_by === viewerId;
  const trimmedNote = note.trim() || null;
  const removal = removalFor(report);
  const spoiler = spoilerFor(report);
  const openHref = reportOpenHref(report.target, lang);
  // The account reported: the item's owner, or, when the item is gone, the
  // account the report named, from its record.
  const owner: ModerationParty =
    report.target.owner ??
    (record
      ? {
          id: record.profile_id,
          username: record.username,
          display_name: record.display_name,
          avatar_url: record.avatar_url,
          role: record.role,
          suspended: record.suspended,
        }
      : null);
  const account: ReportedAccount | null =
    record && report.target_profile_id
      ? {
          id: record.profile_id,
          username: record.username,
          display_name: record.display_name,
          avatar_url: record.avatar_url,
          role: record.role,
          verified: record.verified,
          created_at: record.created_at,
        }
      : null;
  // The same hierarchy the database enforces, so the buttons are not offered
  // where they would only be refused.
  const untouchable =
    !account ||
    account.id === viewerId ||
    account.role === "ADMIN" ||
    (actorRole === "MODERATOR" && account.role !== "USER");
  const pendingFor = (what: string) =>
    pendingKey === `report-${report.id}-${what}`;
  const titleId = `report-${report.id}-title`;

  return (
    <article
      className={cn(
        "relative grid min-w-0 scroll-mt-24 gap-3 rounded-11 border border-l-3 border-edge bg-raised p-3.5 outline-none sm:p-4",
        // The hover darkens three sides only: the left one is the report's
        // state, and a hover that set every side turned it grey.
        "transition-[border-color,box-shadow] duration-(--motion-quick) hover:border-y-line-strong hover:border-r-line-strong",
        "focus-visible:shadow-[0_0_0_2px_var(--brand-blurple)]",
        BORDER[report.status] ?? BORDER.DISMISSED,
        selected && "bg-brand-wash/40",
      )}
      data-report-id={report.id}
      data-status={report.status}
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        {selectable && (
          <label className="-m-2 grid size-10 flex-none cursor-pointer place-items-center">
            <Checkbox
              checked={selected}
              onCheckedChange={(checked) => onSelect(Boolean(checked))}
              aria-label={tri(
                lang,
                "Selecionar esta denúncia",
                "Select this report",
                "Seleccionar esta denuncia",
              )}
              data-triage="select"
            />
          </label>
        )}
        <h3
          id={titleId}
          className="m-0 inline-flex min-w-0 items-center gap-1.5 text-13 font-[620] text-fg"
        >
          <Flag size={13} aria-hidden className="flex-none text-danger" />
          {reportReasonLabel(report.reason, lang)}
        </h3>
        {report.critical && (
          <span className={statusPillClass({ tone: "danger" })}>
            {tri(lang, "Prioridade", "Priority", "Prioridad")}
          </span>
        )}
        <span className="text-11 text-muted">
          {reportContentLabel(report.content_type, lang)}
        </span>
        <span className={reportStatusPillClass(report.status)}>
          {reportStatusLabel(report.status, lang)}
        </span>
        <ModerationTime
          value={report.created_at}
          lang={lang}
          className="ml-auto text-11 text-muted"
        />
      </header>

      {/* Who, each on their own item, so a wrap never strands a separator at
          the end of a line. */}
      <ul className="m-0 flex min-w-0 list-none flex-wrap gap-x-4 gap-y-1 p-0 text-11 text-muted">
        <li className="min-w-0">
          <Party
            lang={lang}
            party={owner}
            label={tri(lang, "Denunciado", "Reported", "Denunciado")}
            detailed={
              report.content_type === null || report.content_type === "PROFILE"
            }
          />
        </li>
        <li className="min-w-0">
          <Party
            lang={lang}
            party={report.reporter}
            label={tri(lang, "Denunciante", "Reporter", "Denunciante")}
          />
        </li>
      </ul>

      {/* The reported account's record and what can be done to it, here
          rather than four steps away in Contas. */}
      {record && (
        <div className="grid min-w-0 gap-2 rounded-9 border border-edge bg-panel px-3 py-2.5">
          <AccountRecord record={record} lang={lang} compact />
          {!untouchable && account && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={consoleButtonClass({
                  className: "flex-1 sm:flex-none",
                })}
                disabled={busy}
                data-ui
                onClick={() => onAct(account, "WARN")}
              >
                <TriangleAlert size={13} aria-hidden />
                {tri(lang, "Avisar", "Warn", "Avisar")}
              </button>
              <button
                type="button"
                className={consoleButtonClass({
                  tone: "danger",
                  className: "flex-1 sm:flex-none",
                })}
                disabled={busy}
                data-ui
                onClick={() =>
                  onAct(account, record.suspended ? "UNBAN" : "BAN")
                }
              >
                <Ban size={13} aria-hidden />
                {record.suspended
                  ? tri(lang, "Desbanir", "Unban", "Desbanear")
                  : tri(lang, "Banir", "Ban", "Banear")}
              </button>
            </div>
          )}
        </div>
      )}

      <ReportTarget target={report.target} reason={report.reason} lang={lang} />

      {/* The reporter's words, labelled and set apart: the quoted content and
          the reporter's text were two grey blocks of the same weight, and at
          speed the reporter's sentence read as the offence. */}
      <div className="grid min-w-0 gap-1">
        <span className={consoleEyebrowClass}>
          {tri(
            lang,
            "Detalhes do denunciante",
            "Reporter's details",
            "Detalles del denunciante",
          )}
        </span>
        <p
          className={cn(
            "m-0 text-12 leading-relaxed [overflow-wrap:anywhere]",
            report.details ? "text-dim" : "text-muted italic",
          )}
        >
          {report.details ||
            tri(
              lang,
              "O denunciante não escreveu nada.",
              "The reporter wrote nothing.",
              "El denunciante no escribió nada.",
            )}
        </p>
      </div>

      {(report.same_target_open > 0 || openHref) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-11">
          {openHref && (
            <Link
              href={openHref}
              target="_blank"
              className={cn(consoleLinkClass, "font-semibold")}
              data-triage="open"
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
          {report.same_target_open > 0 && (
            <span className="text-muted">
              {tri(
                lang,
                report.same_target_open === 1
                  ? "Mais 1 denúncia aberta sobre isto"
                  : `Mais ${report.same_target_open.toLocaleString(lang)} denúncias abertas sobre isto`,
                report.same_target_open === 1
                  ? "1 more open report about this"
                  : `${report.same_target_open.toLocaleString(lang)} more open reports about this`,
                report.same_target_open === 1
                  ? "1 denuncia abierta más sobre esto"
                  : `${report.same_target_open.toLocaleString(lang)} denuncias abiertas más sobre esto`,
              )}
            </span>
          )}
        </div>
      )}

      {decided ? (
        <Decided report={report} lang={lang} />
      ) : (
        <footer className="grid min-w-0 gap-2.5 border-t border-line pt-3">
          {report.status === "REVIEWING" && (
            <p className="m-0 flex min-w-0 items-center gap-1.5 text-11 text-muted">
              <Clock3
                size={12}
                aria-hidden
                className="flex-none text-brand-bright"
              />
              {mine
                ? tri(
                    lang,
                    "Em análise com você",
                    "You are reviewing this",
                    "La estás revisando tú",
                  )
                : tri(
                    lang,
                    `Em análise com ${partyHandle(report.reviewer, lang)}`,
                    `Being reviewed by ${partyHandle(report.reviewer, lang)}`,
                    `En revisión con ${partyHandle(report.reviewer, lang)}`,
                  )}
            </p>
          )}

          {decidable ? (
            <>
              {/* Collapsed by default: forty open textareas is what made this
                queue read as a pile instead of a list. */}
              <details
                className="group min-w-0"
                open={noteOpen}
                onToggle={(event) => setNoteOpen(event.currentTarget.open)}
              >
                <summary
                  className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-7 text-11 font-semibold text-muted transition-colors duration-(--motion-quick) hover:text-fg pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden"
                  data-triage="note"
                >
                  <NotebookPen size={13} aria-hidden />
                  {tri(lang, "Nota interna", "Internal note", "Nota interna")}
                  {trimmedNote && (
                    <span
                      className="size-1.5 rounded-full bg-brand-bright"
                      aria-hidden
                    />
                  )}
                </summary>
                <textarea
                  className={cn(consoleFieldClass, "mt-1.5 text-12")}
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
                  onChange={(event) => setNote(event.target.value)}
                />
              </details>

              {(removal || spoiler) && (
                <div className="flex min-w-0 flex-wrap gap-2">
                  {spoiler && (
                    <button
                      type="button"
                      className={consoleButtonClass({
                        className: "flex-1 sm:flex-none",
                      })}
                      disabled={busy}
                      data-ui
                      onClick={() => onRemove(spoiler, trimmedNote)}
                    >
                      <BookOpen size={13} aria-hidden />
                      {removeLabel(spoiler, lang)}
                    </button>
                  )}
                  {removal && (
                    <button
                      type="button"
                      className={consoleButtonClass({
                        tone: "danger",
                        className: "flex-1 sm:flex-none",
                      })}
                      disabled={busy}
                      data-ui
                      onClick={() => onRemove(removal, trimmedNote)}
                    >
                      {removal.kind === "COMMENT" ? (
                        <MessageSquareOff size={13} aria-hidden />
                      ) : (
                        <Trash2 size={13} aria-hidden />
                      )}
                      {removeLabel(removal, lang)}
                    </button>
                  )}
                </div>
              )}

              {/* The decision row: two buttons side by side and the decision the
                queue exists for across the full width under the thumb on a
                phone; one row at the right end from 621px. */}
              <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:justify-end">
                {mine ? (
                  <button
                    type="button"
                    className={consoleButtonClass({ tone: "quiet" })}
                    disabled={busy}
                    data-ui
                    onClick={() => onDecide(report, "OPEN", trimmedNote)}
                  >
                    {pendingFor("OPEN") ? (
                      <LoaderCircle className="spin" size={13} aria-hidden />
                    ) : (
                      <Undo2 size={13} aria-hidden />
                    )}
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
                    onClick={() => onDecide(report, "REVIEWING", trimmedNote)}
                  >
                    {pendingFor("REVIEWING") ? (
                      <LoaderCircle className="spin" size={13} aria-hidden />
                    ) : (
                      <Clock3 size={13} aria-hidden />
                    )}
                    {report.status === "REVIEWING"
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
                  onClick={() => onDecide(report, "DISMISSED", trimmedNote)}
                >
                  {pendingFor("DISMISSED") ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : (
                    <X size={13} aria-hidden />
                  )}
                  {tri(lang, "Descartar", "Dismiss", "Descartar")}
                </button>
                <button
                  type="button"
                  className={consoleButtonClass({
                    tone: "primary",
                    className: "col-span-2",
                  })}
                  disabled={busy}
                  data-triage="resolve"
                  data-ui
                  onClick={() => onDecide(report, "RESOLVED", trimmedNote)}
                >
                  {pendingFor("RESOLVED") ? (
                    <LoaderCircle className="spin" size={13} aria-hidden />
                  ) : (
                    <Check size={13} aria-hidden />
                  )}
                  {tri(lang, "Resolver", "Resolve", "Resolver")}
                </button>
              </div>
            </>
          ) : (
            <p className="m-0 flex min-w-0 items-start gap-1.5 text-11 leading-normal text-muted">
              <ShieldCheck
                size={12}
                aria-hidden
                className="mt-px flex-none text-dim"
              />
              {report.target_profile_id === viewerId
                ? tri(
                    lang,
                    "Esta denúncia é sobre você. Outra pessoa da equipe decide.",
                    "This report is about you. Someone else on the team decides it.",
                    "Esta denuncia es sobre ti. Otra persona del equipo la decide.",
                  )
                : tri(
                    lang,
                    "Esta denúncia é sobre alguém da equipe. Quem decide é um admin.",
                    "This report is about someone on the team. An admin decides it.",
                    "Esta denuncia es sobre alguien del equipo. La decide un admin.",
                  )}
            </p>
          )}

          {error && (
            <p
              className="m-0 rounded-8 border border-danger/30 bg-danger/10 px-3 py-2 text-11 leading-normal text-danger"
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

/** "@ana", or the words for an account that is gone. */
function partyHandle(party: ModerationParty, lang: UiLang) {
  return party?.username ? `@${party.username}` : deletedAccountLabel(lang);
}

/**
 * A decided report: who decided and when, and the note as text. The note was
 * still drawn as an input box after the decision, read-only, and the status
 * was said twice, in the header and again here.
 */
function Decided({ report, lang }: { report: ModerationReport; lang: UiLang }) {
  const resolved = report.status === "RESOLVED";
  return (
    <footer className="grid min-w-0 gap-2 border-t border-line pt-3">
      <p
        className={cn(
          "m-0 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-11 font-semibold",
          resolved ? "text-success" : "text-muted",
        )}
      >
        {resolved ? (
          <ShieldCheck size={13} aria-hidden className="flex-none" />
        ) : (
          <X size={13} aria-hidden className="flex-none" />
        )}
        <span>
          {tri(
            lang,
            `Decidida por ${partyHandle(report.decider, lang)}`,
            `Decided by ${partyHandle(report.decider, lang)}`,
            `Decidida por ${partyHandle(report.decider, lang)}`,
          )}
        </span>
        {report.reviewed_at && (
          <ModerationTime
            value={report.reviewed_at}
            lang={lang}
            className="font-normal text-muted"
          />
        )}
      </p>
      {report.moderator_note && (
        <div className="grid min-w-0 gap-1">
          <span className={consoleEyebrowClass}>
            {tri(lang, "Nota interna", "Internal note", "Nota interna")}
          </span>
          <p className="m-0 text-12 leading-relaxed text-dim [overflow-wrap:anywhere]">
            {report.moderator_note}
          </p>
        </div>
      )}
    </footer>
  );
}

/**
 * One side of a report, named by handle.
 *
 * Display names are not unique: a queue that says a report is about "Alex"
 * cannot tell a moderator which Alex. The handle is always there; for a
 * profile report, where the name and picture are the thing being reported,
 * they are drawn too. When the account is gone the row says so.
 */
function Party({
  lang,
  party,
  label,
  detailed = false,
}: {
  lang: UiLang;
  party: ModerationParty;
  label: string;
  detailed?: boolean;
}) {
  return (
    <span className="inline-flex min-w-0 max-w-full items-center gap-1.5">
      <b className="flex-none font-semibold text-muted">{label}</b>
      {party?.username ? (
        <Link
          href={`/${lang}/u/${party.username}`}
          target="_blank"
          className={cn(
            consoleLinkClass,
            "min-w-0 gap-1.5 font-semibold text-fg",
          )}
          data-ui
        >
          {detailed && (
            <span
              className="grid size-5 flex-none place-items-center overflow-hidden rounded-full bg-inset text-9 font-bold text-dim"
              aria-hidden
            >
              {party.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={getMediaUrl(party.avatar_url)}
                  alt=""
                  className="size-full object-cover"
                />
              ) : (
                avatarInitial(party)
              )}
            </span>
          )}
          {detailed && party.display_name && (
            <span className="min-w-0 truncate">{party.display_name}</span>
          )}
          <span
            className={cn(
              "min-w-0 truncate",
              detailed && party.display_name && "font-normal text-muted",
            )}
          >
            @{party.username}
          </span>
        </Link>
      ) : (
        <i className="text-muted not-italic">
          {tri(lang, "conta excluída", "account deleted", "cuenta eliminada")}
        </i>
      )}
      {party?.suspended && (
        <span className={statusPillClass({ tone: "danger" })}>
          {tri(lang, "Suspensa", "Suspended", "Suspendida")}
        </span>
      )}
    </span>
  );
}
