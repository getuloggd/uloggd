"use client";

import {
  Ban,
  BookOpen,
  Camera,
  Check,
  ChevronDown,
  FileX2,
  LoaderCircle,
  MessageSquareOff,
  TriangleAlert,
  X,
} from "lucide-react";
import { useId, useState } from "react";
import * as Dialog from "@/components/ui/dialog";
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
import { menuItemClass, menuPanelClass } from "@/components/ui/dropdown-menu";
import { VerifiedMark } from "@/features/profile/components/verified-badge";
import { MODERATION_BAN_DURATIONS } from "@/features/moderation/moderation";
import {
  savedReasons,
  type SavedReasonKind,
} from "@/features/moderation/saved-reasons";
import type {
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
  profileTarget: { profile: ActionTarget; action: ProfileAction } | null;
  removal: { removal: Removal; note: string | null } | null;
  pending: string | null;
  onClose: () => void;
  onProfileDone: (profile: ActionTarget, action: ProfileAction) => void;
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
    const answer = await moderate({
      do: "profile",
      profile: profileTarget.profile.id,
      action: profileTarget.action,
      reason: reason.trim() || null,
      duration_days: days,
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
    onProfileDone(profileTarget.profile, profileTarget.action);
    onClose();
  }

  async function confirmRemoval() {
    if (!removal || busy) return;
    const clean = reason.trim() || null;
    const one = removal.removal;
    setPending(`removal-${removalId(one)}`);
    setDialogError(null);
    const answer = await moderate(
      one.kind === "COMMENT"
        ? {
            do: "comment",
            comment: one.commentId,
            table: one.table,
            report: one.reportId,
            reason: clean,
          }
        : one.kind === "SCREENSHOT"
          ? {
              do: "screenshot",
              screenshot: one.screenshotId,
              report: one.reportId,
              reason: clean,
            }
          : one.kind === "SPOILER"
            ? {
                do: "spoiler",
                kind: one.target,
                content: one.contentId,
                spoilers: true,
                report: one.reportId,
                reason: clean,
              }
            : {
                do: "post",
                kind: one.post,
                post: one.postId,
                report: one.reportId,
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
                    tone: danger || action === "WARN" ? "danger" : "default",
                    className: "size-10 rounded-10",
                  })}
                  aria-hidden
                >
                  {action === "WARN" ? (
                    <TriangleAlert size={18} />
                  ) : action === "BAN" || action === "UNBAN" ? (
                    <Ban size={18} />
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

            {action === "BAN" && (
              <div className={consoleLabelClass}>
                <span id={`${ids}-duration`}>
                  {tri(lang, "Duração", "Duration", "Duración")}
                </span>
                <Select.Root value={duration} onValueChange={setDuration}>
                  <Select.Trigger
                    className={cn(
                      consoleFieldClass,
                      "flex min-h-11 items-center justify-between gap-2 py-0",
                    )}
                    aria-labelledby={`${ids}-duration`}
                    data-ui
                  >
                    <Select.Value />
                    <Select.Icon className="text-muted">
                      <ChevronDown size={14} aria-hidden />
                    </Select.Icon>
                  </Select.Trigger>
                  <Select.Portal>
                    <Select.Content
                      className={menuPanelClass("w-(--anchor-width)")}
                      position="popper"
                      sideOffset={6}
                      collisionPadding={12}
                    >
                      <Select.Viewport>
                        {durations.map(([value, label]) => (
                          <Select.Item
                            className={menuItemClass({ className: "text-12" })}
                            value={value}
                            key={value}
                          >
                            <Select.ItemText>{label}</Select.ItemText>
                            <Select.ItemIndicator className="ml-auto text-brand-bright">
                              <Check size={13} aria-hidden />
                            </Select.ItemIndicator>
                          </Select.Item>
                        ))}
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
                      ? removal?.removal.reportId
                        ? tri(
                            lang,
                            "Continua no ar, com o aviso de spoiler. O autor não é notificado, e a denúncia é dada por resolvida.",
                            "It stays up, with the spoiler warning. The author is not notified, and the report is marked resolved.",
                            "Sigue publicado, con el aviso de spoiler. No se avisa al autor, y la denuncia queda resuelta.",
                          )
                        : tri(
                            lang,
                            "Continua no ar, com o aviso de spoiler. O autor não é notificado.",
                            "It stays up, with the spoiler warning. The author is not notified.",
                            "Sigue publicado, con el aviso de spoiler. No se avisa al autor.",
                          )
                      : removal?.removal.reportId
                        ? tri(
                            lang,
                            "O autor é avisado, e a denúncia é dada por resolvida.",
                            "The author is notified, and the report is marked resolved.",
                            "Se avisa al autor, y la denuncia queda resuelta.",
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

/** What an action does, said before it is taken. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="m-0 rounded-9 border border-edge bg-inset px-3 py-2.5 text-11 leading-relaxed text-dim">
      {children}
    </p>
  );
}

function DialogError({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-11 leading-normal text-danger"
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
  placeholder,
}: {
  id: string;
  lang: UiLang;
  value: string;
  onChange: (value: string) => void;
  required: boolean;
  short: boolean;
  saved: SavedReasonKind | null;
  placeholder: string;
}) {
  const t = uiText(lang);
  const chips = saved ? savedReasons(saved, lang) : [];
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
        <small id={`${id}-hint`} className="text-10 text-muted">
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
              className="inline-flex min-h-8 max-w-full items-center rounded-full border border-control bg-raised px-3 text-left text-11 text-dim transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:border-brand/45 aria-pressed:bg-brand-wash aria-pressed:text-fg pointer-coarse:min-h-10"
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

/** The id of whatever is being acted on, for keys and pending flags. */
export function removalId(one: Removal) {
  return one.kind === "COMMENT"
    ? one.commentId
    : one.kind === "SCREENSHOT"
      ? one.screenshotId
      : one.kind === "SPOILER"
        ? one.contentId
        : one.postId;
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
    return tri(lang, "Remover captura", "Remove screenshot", "Quitar captura");
  if (one?.kind === "POST")
    return one.post === "REVIEW"
      ? tri(lang, "Remover avaliação", "Remove review", "Quitar reseña")
      : one.post === "DIARY"
        ? tri(lang, "Remover sessão", "Remove session", "Quitar sesión")
        : tri(lang, "Remover lista", "Remove list", "Quitar lista");
  return fallback;
}
