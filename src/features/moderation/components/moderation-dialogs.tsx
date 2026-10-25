"use client";

import {
  Ban,
  BookOpen,
  Calendar1,
  CalendarDays,
  CalendarRange,
  Camera,
  FileX2,
  Infinity as Forever,
  LoaderCircle,
  MessageSquareOff,
  TriangleAlert,
  UserCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CompactDialectName } from "@/components/shared/rich-text/rich-text";
import * as Select from "@/components/ui/select";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { selectTriggerClass } from "@/components/ui/field";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { MODERATION_BAN_DURATIONS } from "@/features/moderation/moderation";
import {
  savedReasons,
  type SavedReasonKind,
} from "@/features/moderation/saved-reasons";
import { statusPillClass } from "@/components/ui/status-pill";
import { removalId, screenshotRemovalLabel } from "@/features/moderation/cases";
import { reportReasonLabel } from "@/features/moderation/report-reasons";
import type {
  CaseReason,
  CaseTarget,
  ModerationBan,
  ModerationProfile,
  ProfileAction,
  Removal,
  RemovalOutcome,
} from "@/features/moderation/types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { consoleFieldClass, consoleLabelClass } from "./console-classes";
import { busyMessage, moderate } from "./moderation-request";
import { commentGifOf, coversPictures, ModerationGif } from "./report-target";

/** The mark of each ban length: a day, a week, a month, for good. */
const DURATION_ICONS: Record<string, LucideIcon> = {
  "1": Calendar1,
  "7": CalendarRange,
  "30": CalendarDays,
  permanent: Forever,
};

export { removalId };

/** An account action, and the case it was started from, if any. */
export type ProfileTarget = {
  profile: ActionTarget;
  action: ProfileAction;
  /**
   * The case's open reports, which a warning or a suspension resolves in the
   * same transaction (up to `MODERATION_CASE_ACTION_LIMIT`). A warning from a
   * case used to leave its report open, with no report on the audit line.
   */
  reports?: string[];
  /** The case's open reports past those, resolved right after it. */
  rest?: string[];
  /** The case's reasons, worst first, for the suggested reasons. */
  reasons?: string[];
};

/** A removal or a spoiler mark, and what the dialog shows of the case. */
export type RemovalTarget = {
  removal: Removal;
  note: string | null;
  /** What is being taken down and why it was reported, when from a case. */
  context?: { target: CaseTarget; reasons: CaseReason[] };
  /** The case's open reports past what the removal names, resolved after it. */
  rest?: string[];
};

/** The profile dialog takes any account the console knows, by these fields. */
export type ActionTarget = Pick<
  ModerationProfile,
  "id" | "username" | "verified"
>;

/**
 * The two confirmations, and the only places the console writes a reason.
 *
 * Together because they are the same shape: a sentence about what the action
 * does, a reason (with the ones staff write most often a tap away), and one
 * button that cannot be pressed until the reason is good enough. Each keeps
 * its own error, drawn inside it: the console's error used to be shown here
 * and at the top of the page at once, announced twice, and left behind after
 * the dialog closed.
 */
export function ModerationDialogs({
  lang,
  actorRole,
  profileTarget,
  removal,
  pending,
  onClose,
  onProfileDone,
  onBanChanged,
  onRemovalDone,
  setPending,
}: {
  lang: UiLang;
  actorRole: "MODERATOR" | "ADMIN";
  profileTarget: ProfileTarget | null;
  removal: RemovalTarget | null;
  pending: string | null;
  onClose: () => void;
  onProfileDone: (
    profile: ActionTarget,
    action: ProfileAction,
    /** Where the case's reports stand, when the action named them. */
    report: string | null,
    /** The reason given, which the rest of the case's reports take as note. */
    reason: string | null,
    /** When it committed, by the server's clock (null when it did not say). */
    at: string | null,
  ) => void;
  onBanChanged: (profileId: string, ban: ModerationBan | null) => void;
  onRemovalDone: (
    removal: Removal,
    note: string | null,
    outcome: RemovalOutcome,
  ) => void;
  setPending: (value: string | null) => void;
}) {
  const t = uiText(lang);
  const ids = useId();
  // The drafts belong to the thing being decided, so they are keyed to it and
  // arrive fresh. Resetting them on open instead is how a reason written for
  // one account ends up in the audit log against another.
  const profileKey = profileTarget
    ? `${profileTarget.profile.id}:${profileTarget.action}`
    : "none";
  const removalKey = removal ? removalId(removal.removal) : "none";
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState("7");
  const [draftFor, setDraftFor] = useState("none");
  const [dialogError, setDialogError] = useState<string | null>(null);

  // One assignment during render, not in an effect: React re-renders with the
  // new value straight away instead of painting the old draft first.
  const activeKey = profileTarget ? profileKey : removal ? removalKey : "none";
  if (activeKey !== draftFor) {
    setDraftFor(activeKey);
    setReason(removal && !profileTarget ? (removal.note ?? "") : "");
    setDuration("7");
    setDialogError(null);
  }

  const busy = Boolean(pending);
  const action = profileTarget?.action;
  // A ban and an unban both go in the log forever, so both have to say why,
  // and a warning is nothing but its words.
  const reasonRequired =
    action === "WARN" || action === "BAN" || action === "UNBAN";
  const reasonShort = reason.trim().length < 3;

  function close() {
    if (busy) return;
    setDialogError(null);
    onClose();
  }

  async function confirmProfile() {
    if (!profileTarget || busy) return;
    if (reasonRequired && reasonShort) return;
    setPending(`profile-${profileTarget.profile.id}`);
    setDialogError(null);
    const days =
      profileTarget.action === "BAN" && duration !== "permanent"
        ? Number(duration)
        : null;
    // Only a warning and a suspension answer a case's reports.
    const reports =
      (profileTarget.action === "WARN" || profileTarget.action === "BAN") &&
      profileTarget.reports?.length
        ? profileTarget.reports
        : undefined;
    const answer = await moderate({
      do: "profile",
      profile: profileTarget.profile.id,
      action: profileTarget.action,
      reason: reason.trim() || null,
      duration_days: days,
      reports,
    });
    setPending(null);
    if (!answer.ok) {
      // A busy answer is no refusal: it met another write on the account
      // and can be sent again as it is.
      setDialogError(
        answer.error === "network"
          ? tri(
              lang,
              "A conexão caiu antes da resposta. Confira a conta e tente de novo.",
              "The connection dropped before an answer. Check the account and try again.",
              "La conexión se cortó antes de la respuesta. Revisa la cuenta e inténtalo de nuevo.",
            )
          : answer.error === "busy"
            ? busyMessage(lang)
            : tri(
                lang,
                "A ação foi recusada. Verifique sua permissão e o motivo.",
                "The action was refused. Check your permission and reason.",
                "La acción fue rechazada. Revisa tu permiso y el motivo.",
              ),
      );
      return;
    }
    if (profileTarget.action === "BAN") {
      onBanChanged(profileTarget.profile.id, {
        profile_id: profileTarget.profile.id,
        banned_at: new Date().toISOString(),
        banned_until: days
          ? new Date(Date.now() + days * 86_400_000).toISOString()
          : null,
        reason: reason.trim(),
      });
    } else if (profileTarget.action === "UNBAN") {
      onBanChanged(profileTarget.profile.id, null);
    }
    const answered = answer.data as { report?: unknown } | null;
    onProfileDone(
      profileTarget.profile,
      profileTarget.action,
      reports && typeof answered?.report === "string" ? answered.report : null,
      reason.trim() || null,
      answer.at ?? null,
    );
    onClose();
  }

  async function confirmRemoval() {
    if (!removal || busy) return;
    const clean = reason.trim() || null;
    const one = removal.removal;
    setPending(`removal-${removalId(one)}`);
    setDialogError(null);
    // The case's reports, resolved in the same transaction as the removal.
    const reports = one.reports.length ? one.reports : undefined;
    const answer = await moderate(
      one.kind === "COMMENT"
        ? {
            do: "comment",
            comment: one.commentId,
            table: one.table,
            reports,
            reason: clean,
          }
        : one.kind === "SCREENSHOT"
          ? {
              do: "screenshot",
              screenshot: one.screenshotId,
              reports,
              reason: clean,
            }
          : one.kind === "SPOILER"
            ? {
                do: "spoiler",
                kind: one.target,
                content: one.contentId,
                spoilers: true,
                reports,
                reason: clean,
              }
            : {
                do: "post",
                kind: one.post,
                post: one.postId,
                reports,
                reason: clean,
              },
    );
    setPending(null);
    if (!answer.ok) {
      setDialogError(
        answer.error === "not_found"
          ? tri(
              lang,
              "Este conteúdo não existe mais.",
              "This content no longer exists.",
              "Este contenido ya no existe.",
            )
          : answer.error === "network"
            ? tri(
                lang,
                "A conexão caiu antes da resposta. Tente de novo.",
                "The connection dropped before an answer. Try again.",
                "La conexión se cortó antes de la respuesta. Inténtalo de nuevo.",
              )
            : answer.error === "busy"
              ? busyMessage(lang)
              : one.kind === "SPOILER"
                ? tri(
                    lang,
                    "Não foi possível marcar como spoiler.",
                    "Could not mark it as a spoiler.",
                    "No se pudo marcar como spoiler.",
                  )
                : tri(
                    lang,
                    "Não foi possível remover este conteúdo.",
                    "Could not remove this content.",
                    "No se pudo quitar este contenido.",
                  ),
      );
      return;
    }
    // What the route says was done. Without it (an answer from a build that
    // did not send one), nothing is called resolved and the refresh that
    // follows shows where the report stands.
    const outcome = answer.data as Partial<RemovalOutcome> | null;
    onRemovalDone(one, clean, {
      changed: outcome?.changed ?? true,
      report: outcome?.report ?? null,
      at: answer.at ?? null,
    });
    onClose();
  }

  function actionTitle(one: ProfileAction) {
    if (one === "WARN")
      return tri(
        lang,
        "Avisar a conta",
        "Warn the account",
        "Avisar a la cuenta",
      );
    if (one === "BAN") return tri(lang, "Banir", "Ban", "Banear");
    if (one === "UNBAN") return tri(lang, "Desbanir", "Unban", "Desbanear");
    if (one === "VERIFY") return tri(lang, "Verificar", "Verify", "Verificar");
    return tri(
      lang,
      "Retirar verificação",
      "Remove verification",
      "Quitar verificación",
    );
  }

  const durations = [
    ...MODERATION_BAN_DURATIONS.map(
      ({ value, days }) =>
        [
          value,
          tri(
            lang,
            `${days} ${days === 1 ? "dia" : "dias"}`,
            `${days} ${days === 1 ? "day" : "days"}`,
            `${days} ${days === 1 ? "día" : "días"}`,
          ),
        ] as const,
    ),
    // Only an admin can end an account for good.
    ...(actorRole === "ADMIN"
      ? ([
          ["permanent", tri(lang, "Permanente", "Permanent", "Permanente")],
        ] as const)
      : []),
  ];

  const danger = action === "BAN";
  const savedKind: SavedReasonKind | null =
    action === "WARN" || action === "BAN" || action === "UNBAN" ? action : null;
  const removalKind = removal?.removal.kind;
  const caseReports =
    action === "WARN" || action === "BAN"
      ? (profileTarget?.reports?.length ?? 0) +
        (profileTarget?.rest?.length ?? 0)
      : 0;
  const removalReports = removal?.removal.reports.length ?? 0;
  // A warning is a caution, not a removal: amber, never the danger red. An
  // unban gives something back, so it has a mark of its own.
  const markClass =
    action === "WARN"
      ? "border-warning/30 bg-warning/10 text-warning"
      : action === "UNBAN"
        ? "border-success/30 bg-success/10 text-success"
        : undefined;

  return (
    <>
      <Dialog.Root
        open={Boolean(profileTarget)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({
              size: "sm",
              tone: danger ? "danger" : "default",
            })}
            data-moderation-dialog
          >
            <header className={dialogHeaderClass}>
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={dialogMarkClass({
                    tone: danger ? "danger" : "default",
                    className: cn("size-10 rounded-10", markClass),
                  })}
                  aria-hidden
                >
                  {action === "WARN" ? (
                    <TriangleAlert size={18} />
                  ) : action === "BAN" ? (
                    <Ban size={18} />
                  ) : action === "UNBAN" ? (
                    <UserCheck size={18} />
                  ) : (
                    <VerifiedMark size={18} />
                  )}
                </span>
                <div className="min-w-0">
                  <Dialog.Title className={dialogTitleClass}>
                    {profileTarget ? actionTitle(profileTarget.action) : ""}
                  </Dialog.Title>
                  <Dialog.Description className={dialogDescriptionClass}>
                    {profileTarget
                      ? `@${profileTarget.profile.username ?? "?"}`
                      : ""}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={busy}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>

            {action === "WARN" && (
              <Note>
                {tri(
                  lang,
                  "A pessoa recebe este texto na caixa de notificações e fica com um registro na ficha. A conta continua funcionando normalmente.",
                  "The person gets this text in their inbox and a line on their record. The account keeps working normally.",
                  "La persona recibe este texto en su bandeja y una línea en su historial. La cuenta sigue funcionando con normalidad.",
                )}
              </Note>
            )}

            {/* The most severe action had the least explanation: what a ban
                does was learned only by applying one. */}
            {action === "BAN" && (
              <Note>
                {tri(
                  lang,
                  "A pessoa recebe um aviso com o motivo e, ao abrir o site, vê a tela de suspensão com o tempo restante e como contestar. O perfil aparece como indisponível, ela não consegue publicar, comentar nem seguir ninguém, e o que publicou deixa de aparecer para os outros. Nada é apagado: tudo volta quando a suspensão termina.",
                  "The person is notified with the reason and, on opening the site, sees the suspension screen with the time left and how to appeal. The profile shows as unavailable, they cannot post, comment or follow anyone, and what they posted stops showing to others. Nothing is deleted: it all comes back when the suspension ends.",
                  "La persona recibe un aviso con el motivo y, al abrir el sitio, ve la pantalla de suspensión con el tiempo restante y cómo apelar. El perfil aparece como no disponible, no puede publicar, comentar ni seguir a nadie, y lo que publicó deja de mostrarse a los demás. No se borra nada: todo vuelve cuando termina la suspensión.",
                )}
              </Note>
            )}

            {action === "UNBAN" && (
              <Note>
                {tri(
                  lang,
                  "A suspensão termina agora e a pessoa é avisada. O que ela publicou volta a aparecer.",
                  "The suspension ends now and the person is notified. What they posted shows again.",
                  "La suspensión termina ahora y se avisa a la persona. Lo que publicó vuelve a mostrarse.",
                )}
              </Note>
            )}

            {caseReports > 0 && (
              <Note>
                {tri(
                  lang,
                  caseReports === 1
                    ? "A denúncia aberta do caso é dada por resolvida junto, com este motivo."
                    : `As ${caseReports} denúncias abertas do caso são dadas por resolvidas junto, com este motivo.`,
                  caseReports === 1
                    ? "The case's open report is resolved with it, with this reason."
                    : `The case's ${caseReports} open reports are resolved with it, with this reason.`,
                  caseReports === 1
                    ? "La denuncia abierta del caso queda resuelta con esto, con este motivo."
                    : `Las ${caseReports} denuncias abiertas del caso quedan resueltas con esto, con este motivo.`,
                )}
              </Note>
            )}

            {action === "BAN" && (
              <div className={consoleLabelClass}>
                <span id={`${ids}-duration`}>
                  {tri(lang, "Duração", "Duration", "Duración")}
                </span>
                <Select.Root value={duration} onValueChange={setDuration}>
                  {/* The height and type of the reason box under it. */}
                  <Select.Trigger
                    className={selectTriggerClass({
                      className: "min-h-11 w-full text-13 font-normal",
                    })}
                    aria-labelledby={`${ids}-duration`}
                    data-ui
                  >
                    <Select.ValueIcon />
                    <Select.Value />
                    <Select.Icon />
                  </Select.Trigger>
                  <Select.Portal>
                    <Select.Content className="w-(--anchor-width)">
                      <Select.Viewport>
                        {durations.map(([value, label]) => {
                          const Mark = DURATION_ICONS[value] ?? CalendarDays;
                          return (
                            <Select.Option
                              key={value}
                              value={value}
                              label={label}
                              icon={<Mark size={14} aria-hidden />}
                            />
                          );
                        })}
                      </Select.Viewport>
                    </Select.Content>
                  </Select.Portal>
                </Select.Root>
              </div>
            )}

            <ReasonField
              id={`${ids}-profile-reason`}
              lang={lang}
              value={reason}
              onChange={setReason}
              required={reasonRequired}
              short={reasonRequired && reasonShort}
              saved={savedKind}
              reasons={profileTarget?.reasons}
              placeholder={tri(
                lang,
                "Fica na auditoria para sempre, com seu nome.",
                "Stays in the audit log forever, under your name.",
                "Queda en la auditoría para siempre, con tu nombre.",
              )}
            />

            {dialogError && <DialogError>{dialogError}</DialogError>}

            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={busy}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({
                  tone: danger ? "danger" : "primary",
                })}
                disabled={busy || (reasonRequired && reasonShort)}
                data-ui
                onClick={() => void confirmProfile()}
              >
                {busy && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {busy ? t.applying : t.confirm}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>

      <Dialog.Root
        open={Boolean(removal)}
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({
              size: "sm",
              tone: removalKind === "SPOILER" ? "default" : "danger",
            })}
            data-moderation-dialog
          >
            <header className={dialogHeaderClass}>
              <div className="flex min-w-0 items-start gap-3">
                <span
                  className={dialogMarkClass({
                    tone: removalKind === "SPOILER" ? "default" : "danger",
                    className: "size-10 rounded-10",
                  })}
                  aria-hidden
                >
                  {removalKind === "SCREENSHOT" ? (
                    <Camera size={18} />
                  ) : removalKind === "POST" ? (
                    <FileX2 size={18} />
                  ) : removalKind === "SPOILER" ? (
                    <BookOpen size={18} />
                  ) : (
                    <MessageSquareOff size={18} />
                  )}
                </span>
                <div className="min-w-0">
                  <Dialog.Title className={dialogTitleClass}>
                    {removalTitle(removal?.removal, lang, t.removeComment)}
                  </Dialog.Title>
                  <Dialog.Description className={dialogDescriptionClass}>
                    {removalKind === "SPOILER"
                      ? removalReports
                        ? tri(
                            lang,
                            "Continua no ar, com o aviso de spoiler. O autor não é notificado, e o caso é dado por resolvido.",
                            "It stays up, with the spoiler warning. The author is not notified, and the case is marked resolved.",
                            "Sigue publicado, con el aviso de spoiler. No se avisa al autor, y el caso queda resuelto.",
                          )
                        : tri(
                            lang,
                            "Continua no ar, com o aviso de spoiler. O autor não é notificado.",
                            "It stays up, with the spoiler warning. The author is not notified.",
                            "Sigue publicado, con el aviso de spoiler. No se avisa al autor.",
                          )
                      : removalReports
                        ? tri(
                            lang,
                            "O autor é avisado com o motivo, e o caso é dado por resolvido.",
                            "The author is notified with the reason, and the case is marked resolved.",
                            "Se avisa al autor con el motivo, y el caso queda resuelto.",
                          )
                        : tri(
                            lang,
                            "O autor é avisado. Não há denúncia envolvida nesta remoção.",
                            "The author is notified. No report is involved in this removal.",
                            "Se avisa al autor. Ninguna denuncia interviene en esta retirada.",
                          )}
                  </Dialog.Description>
                </div>
              </div>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={busy}
                data-ui
              >
                <X size={18} aria-hidden />
              </Dialog.Close>
            </header>

            {removal?.context && (
              <RemovalContext context={removal.context} lang={lang} />
            )}

            {removal?.removal.kind === "POST" && (
              <Note>
                {tri(
                  lang,
                  "Uma avaliação, sessão ou lista removida é apagada e não pode ser recuperada.",
                  "A removed review, session or list is deleted and cannot be recovered.",
                  "Una reseña, sesión o lista eliminada se borra y no se puede recuperar.",
                )}
              </Note>
            )}

            <ReasonField
              id={`${ids}-removal-reason`}
              lang={lang}
              value={reason}
              onChange={setReason}
              required={false}
              short={false}
              saved={removalKind === "SPOILER" ? "SPOILER" : "REMOVAL"}
              reasons={removal?.context?.reasons.map((one) => one.reason)}
              placeholder={
                removalKind === "SPOILER"
                  ? tri(
                      lang,
                      "O que a publicação revela…",
                      "What the post gives away…",
                      "Lo que revela la publicación…",
                    )
                  : tri(
                      lang,
                      "Explique por que o conteúdo saiu do ar…",
                      "Explain why the content came down…",
                      "Explica por qué se retiró el contenido…",
                    )
              }
            />

            {dialogError && <DialogError>{dialogError}</DialogError>}

            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={busy}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({
                  tone: removalKind === "SPOILER" ? "primary" : "danger",
                })}
                disabled={busy}
                data-ui
                onClick={() => void confirmRemoval()}
              >
                {busy && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {removalKind === "SPOILER"
                  ? busy
                    ? t.applying
                    : tri(lang, "Marcar", "Mark", "Marcar")
                  : busy
                    ? t.removing
                    : t.remove}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

/**
 * The kinds of case whose text its page draws as Markdown, and the dialect
 * it is drawn in: a comment as its thread does, a list's description and a
 * shot's or a clip's caption as theirs do. A review and a session's note
 * stay as written, as in the case's quote (`report-target.tsx`).
 */
const QUOTE_DIALECTS: Partial<Record<string, CompactDialectName>> = {
  PROFILE_COMMENT: "comment",
  CONTENT_COMMENT: "comment",
  LIST: "caption",
  SCREENSHOT: "caption",
};

/**
 * What is coming down and why it was reported, in the confirmation itself:
 * the removal dialogs asked to take content down without showing it, or the
 * reason anybody gave.
 */
function RemovalContext({
  context,
  lang,
}: {
  context: NonNullable<RemovalTarget["context"]>;
  lang: UiLang;
}) {
  const text = (context.target.body ?? context.target.excerpt ?? "").trim();
  // Drawn as its page draws it, Markdown read and its spoilers shown with
  // their mark.
  const dialect = QUOTE_DIALECTS[context.target.kind];
  // A comment's GIF is part of what comes down: its still, covered when the
  // case's reasons cover its pictures, as the case itself shows it.
  const gif = commentGifOf(context.target);
  return (
    <div className="grid min-w-0 gap-2">
      {text && (
        <blockquote
          className={cn(
            "m-0 line-clamp-4 rounded-r-8 border-l-2 border-line-strong bg-inset px-3 py-2.5 text-13 leading-relaxed text-fg [overflow-wrap:anywhere]",
            !dialect && "whitespace-pre-line",
          )}
        >
          {dialect ? (
            <RichText
              text={text}
              dialect={dialect}
              lang={lang}
              showSpoilers
              // Inline code on the line tone: the quote is the inset well.
              className="[&_code]:bg-line"
            />
          ) : (
            text
          )}
        </blockquote>
      )}
      {gif && (
        <ModerationGif
          gif={gif}
          lang={lang}
          size="quote"
          covered={context.reasons.some((one) => coversPictures(one.reason))}
        />
      )}
      {context.reasons.length > 0 && (
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-1.5 text-12 text-muted">
          {tri(lang, "Denunciado por", "Reported for", "Denunciado por")}
          {context.reasons.map((one) => (
            <span key={one.reason} className={statusPillClass()}>
              {reportReasonLabel(one.reason, lang)}
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

/** What an action does, said before it is taken. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 rounded-9 border border-edge bg-inset px-3 py-2.5 text-12 leading-relaxed text-dim">
      {children}
    </p>
  );
}

function DialogError({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-12 leading-normal text-danger"
      role="alert"
    >
      {children}
    </p>
  );
}

/**
 * The reason, with the ones written most often a tap away. A chip fills the
 * field and the moderator can still edit what it wrote.
 */
function ReasonField({
  id,
  lang,
  value,
  onChange,
  required,
  short,
  saved,
  reasons,
  placeholder,
}: {
  id: string;
  lang: UiLang;
  value: string;
  onChange: (value: string) => void;
  required: boolean;
  short: boolean;
  saved: SavedReasonKind | null;
  /** The case's report reasons, whose sentences come first. */
  reasons?: string[];
  placeholder: string;
}) {
  const t = uiText(lang);
  const chips = saved ? savedReasons(saved, lang, reasons) : [];
  return (
    <div className="grid min-w-0 gap-2">
      <label className={consoleLabelClass} htmlFor={id}>
        <span>
          {required
            ? t.reason
            : tri(
                lang,
                "Motivo (opcional)",
                "Reason (optional)",
                "Motivo (opcional)",
              )}
        </span>
        <textarea
          id={id}
          className={consoleFieldClass}
          value={value}
          rows={3}
          maxLength={1000}
          aria-invalid={short && value.length > 0 ? true : undefined}
          aria-describedby={required ? `${id}-hint` : undefined}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {required && short && (
        <small id={`${id}-hint`} className="text-11 text-muted">
          {tri(
            lang,
            "Pelo menos 3 caracteres.",
            "At least 3 characters.",
            "Al menos 3 caracteres.",
          )}
        </small>
      )}
      {chips.length > 0 && (
        <div
          className="flex min-w-0 flex-wrap gap-1.5"
          role="group"
          aria-label={tri(
            lang,
            "Motivos frequentes",
            "Frequent reasons",
            "Motivos frecuentes",
          )}
        >
          {chips.map((chip) => (
            <button
              key={chip}
              type="button"
              className="inline-flex min-h-8 max-w-full items-center rounded-full border border-control bg-raised px-3 text-left text-12 text-dim transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/45 aria-pressed:bg-brand-wash aria-pressed:text-fg pointer-coarse:min-h-10"
              aria-pressed={value.trim() === chip}
              data-ui
              onClick={() => onChange(chip)}
            >
              <span className="min-w-0 truncate">{chip}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * What the confirmation is about, in the reader's words.
 *
 * A review, a session and a list are deleted rather than blanked, so the
 * dialog names the thing rather than saying "content": what comes down is not
 * recoverable and the moderator should read which one it is.
 */
function removalTitle(
  one: Removal | undefined,
  lang: UiLang,
  fallback: string,
) {
  if (one?.kind === "SPOILER")
    return tri(
      lang,
      "Marcar como spoiler",
      "Mark as a spoiler",
      "Marcar como spoiler",
    );
  if (one?.kind === "SCREENSHOT")
    return screenshotRemovalLabel(one.media, lang);
  if (one?.kind === "POST")
    return one.post === "REVIEW"
      ? tri(lang, "Remover avaliação", "Remove review", "Quitar reseña")
      : one.post === "DIARY"
        ? tri(lang, "Remover sessão", "Remove session", "Quitar sesión")
        : tri(lang, "Remover lista", "Remove list", "Quitar lista");
  return fallback;
}
