"use client";

import { Check, ChevronDown, Flag, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useId, useRef, useState, type ReactNode } from "react";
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
import {
  ARCADE_REPORT_KIND,
  REPORT_DETAILS_MAX,
  REPORT_OTHER_MIN,
  reportDetailsProblem,
  reportReasonOptions,
  reportReasonsFor,
  type ReportKind,
} from "@/features/moderation/report-reasons";
import {
  guidelinesHref,
  guidelinesLabel,
} from "@/features/moderation/guidelines";
import {
  consoleFieldClass,
  consoleLabelClass,
} from "@/features/moderation/components/console-classes";
import {
  hostDialogBackdropClass,
  hostDialogPopupClass,
  useArmedAction,
} from "@/features/arcade/components/common/host-dialog";
import { arcadeErrorMessage } from "@/features/arcade/refusal-messages";
import { api, ApiError, settle } from "@/shared/api/api-client";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * What is being reported: its kind, its id, and whose it is. An Arcade game
 * is reported by its app id and the play it was seen in, not by an
 * account's name: the developer is never named to the reporter.
 */
export type ReportSubject =
  | {
      kind: ReportKind;
      /** The content's id; null for a profile, which is the account itself. */
      id: string | null;
      /** The account the report is about, which the API asks for by name. */
      username: string;
      /**
       * A `SCREENSHOT` is a shot or a clip, for the title: a clip's page
       * says so; without it the report reads as a shot's.
       */
      media?: ScreenshotKind;
    }
  | {
      kind: typeof ARCADE_REPORT_KIND;
      /** The game's app id. */
      id: string;
      /** The game's approved name, for the title. */
      name: string;
      /** The open play, from the player bar; null from the store page. */
      instanceId: string | null;
    };

type Phase = "form" | "sent" | "already";

/**
 * From the player bar, the report's fields scroll between the title and the
 * buttons, which stay in view (`hostDialogPopupClass`). On a page the whole
 * popup scrolls, as every other dialog does, and the fields sit straight in
 * the form.
 */
function BarFields({ bar, children }: { bar: boolean; children: ReactNode }) {
  if (!bar) return children;
  return (
    // 4px of room around the fields, so a focused field's outline is not
    // cut by the scroll box's edge.
    <div className="-m-1 flex min-h-0 flex-col gap-4 overflow-y-auto overscroll-contain p-1">
      {children}
    </div>
  );
}

/** The dialog's title, named by what is being reported. */
export function reportTitle(subject: ReportSubject, lang: UiLang) {
  if (subject.kind === ARCADE_REPORT_KIND)
    return tri(
      lang,
      `Denunciar ${subject.name}`,
      `Report ${subject.name}`,
      `Denunciar ${subject.name}`,
    );
  switch (subject.kind) {
    case "PROFILE":
      return tri(
        lang,
        `Denunciar @${subject.username}`,
        `Report @${subject.username}`,
        `Denunciar a @${subject.username}`,
      );
    case "REVIEW":
      return tri(
        lang,
        "Denunciar avaliação",
        "Report review",
        "Denunciar reseña",
      );
    case "DIARY":
      return tri(
        lang,
        "Denunciar sessão",
        "Report session",
        "Denunciar sesión",
      );
    case "LIST":
      return tri(lang, "Denunciar lista", "Report list", "Denunciar lista");
    case "SCREENSHOT":
      return subject.media === "clip"
        ? tri(lang, "Denunciar clip", "Report clip", "Denunciar clip")
        : tri(lang, "Denunciar shot", "Report shot", "Denunciar shot");
    default:
      return tri(
        lang,
        "Denunciar comentário",
        "Report comment",
        "Denunciar comentario",
      );
  }
}

/**
 * Reporting anything, from anywhere.
 *
 * There were five report dialogs and each behaved differently: a message on
 * success for lists and profiles and a silent close for screenshots and
 * comments, Cancel on one of them, "Send report" in some and "Submit report"
 * in others, a 500 character limit on lists and 1000 elsewhere, three
 * wordings for the same failure, and a comment's error drawn in the thread
 * behind the modal, where nobody could see it. This is the one they all open
 * now: the same reasons for the same kind of thing, the same limit, one
 * confirmation, and the error inside the form that caused it.
 *
 * It says what happens next before anything is sent, because a report into
 * silence reads as a report into nothing. A second report about something
 * still being looked at is not an error: the database keeps one open report
 * per person and target, and the dialog says so in those words.
 *
 * From an Arcade player bar it is a host dialog (`arcade.md` 4.6,
 * `placement: "bar"`): hung from the bar rather than centred, portalled into
 * the player so fullscreen keeps it, Cancelar focused first, and Enviar held
 * back for a second after it opens. The guidelines open in a new tab by a
 * plain anchor there, since the player is never left by a client navigation.
 */
export function ReportDialog({
  open,
  onOpenChange,
  subject,
  lang,
  placement = "page",
  container,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: ReportSubject | null;
  lang: UiLang;
  placement?: "page" | "bar";
  /** Where the dialog is portalled; the player passes its own element. */
  container?: HTMLElement | null;
}) {
  const t = uiText(lang);
  const id = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [phase, setPhase] = useState<Phase>("form");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const bar = placement === "bar";
  const armed = useArmedAction(open && bar);
  const held = bar && !armed;

  // A fresh form for every opening and every subject, set during render so
  // the old draft is never painted first. The subject is kept after the
  // caller lets go of it, so the title does not go blank while the dialog
  // is still fading out.
  const key =
    open && subject
      ? `${subject.kind}:${subject.id ?? ("username" in subject ? subject.username : "")}`
      : "";
  const [drawnFor, setDrawnFor] = useState(key);
  const [shownSubject, setShownSubject] = useState(subject);
  if (key !== drawnFor) {
    setDrawnFor(key);
    if (key) {
      setShownSubject(subject);
      setReason(null);
      setDetails("");
      setPhase("form");
      setError(null);
      setTried(false);
    }
  }

  const current = subject ?? shownSubject;
  const arcade = current?.kind === ARCADE_REPORT_KIND;
  const reasons = current
    ? reportReasonOptions(reportReasonsFor(current.kind), lang)
    : [];
  const problem = reportDetailsProblem(reason, details);
  const detailsRequired = reason === "OTHER";
  const showProblem = tried || (detailsRequired && details.length > 0);

  async function submit() {
    if (!current || pending || held) return;
    setTried(true);
    if (problem) return;
    setPending(true);
    setError(null);
    const { error: failure } = await settle(
      api.post<{ data: unknown }>(
        "/reports",
        current.kind === ARCADE_REPORT_KIND
          ? {
              on: current.kind,
              id: current.id,
              reason,
              details: details.trim() || null,
              ...(current.instanceId
                ? { instance_id: current.instanceId }
                : {}),
            }
          : {
              on: current.kind,
              ...(current.id ? { id: current.id } : {}),
              username: current.username,
              reason,
              details: details.trim() || null,
            },
      ),
    );
    setPending(false);
    if (!failure) return setPhase("sent");
    if (failure instanceof ApiError && failure.code === "conflict")
      return setPhase("already");
    setError(
      failure instanceof ApiError && failure.code === "rate_limited"
        ? tri(
            lang,
            "Muitas denúncias em pouco tempo. Tente de novo daqui a alguns minutos.",
            "Too many reports in a short time. Try again in a few minutes.",
            "Demasiadas denuncias en poco tiempo. Inténtalo de nuevo en unos minutos.",
          )
        : arcade && failure instanceof ApiError && failure.extra.reason
          ? arcadeErrorMessage(failure, lang)
          : tri(
              lang,
              "Não foi possível enviar a denúncia. Tente de novo.",
              "Could not send the report. Try again.",
              "No se pudo enviar la denuncia. Inténtalo de nuevo.",
            ),
    );
  }

  const done = phase !== "form";
  const guidelinesClass =
    "font-semibold text-brand-bright underline decoration-(--underline-quiet) underline-offset-3 hover:decoration-current";

  // From the bar the description goes with the fields, inside the part that
  // scrolls: kept in the fixed header it left a phone held sideways no room
  // for the fields, and no way to reach the buttons.
  const description = (
    <Dialog.Description className={dialogDescriptionClass}>
      {phase === "sent"
        ? arcade
          ? tri(
              lang,
              "Obrigado. A moderação vai olhar o jogo e, se ele violar as regras do Arcade, pode tirá-lo do ar. Você não recebe o resultado, e o desenvolvedor não fica sabendo quem denunciou.",
              "Thank you. Moderation will look at the game and, if it breaks Arcade's rules, can take it down. You will not be told the outcome, and the developer is not told who reported it.",
              "Gracias. Moderación revisará el juego y, si incumple las reglas de Arcade, puede retirarlo. No recibirás el resultado, y el desarrollador no sabrá quién lo denunció.",
            )
          : tri(
              lang,
              "Obrigado. A equipe de moderação vai ler e, se isto violar as diretrizes, remove o conteúdo ou age sobre a conta. Você não recebe o resultado, e a pessoa não fica sabendo quem denunciou.",
              "Thank you. The moderation team will read it and, if this breaks the guidelines, remove the content or act on the account. You will not be told the outcome, and the person is not told who reported them.",
              "Gracias. El equipo de moderación lo leerá y, si esto incumple las normas, quitará el contenido o actuará sobre la cuenta. No recibirás el resultado, y la persona no sabrá quién la denunció.",
            )
        : phase === "already"
          ? tri(
              lang,
              "Sua denúncia anterior ainda está com a moderação. Não é preciso enviar outra.",
              "Your earlier report is still with moderation. There is no need to send another.",
              "Tu denuncia anterior sigue con moderación. No hace falta enviar otra.",
            )
          : arcade
            ? tri(
                lang,
                "Uma pessoa da moderação lê cada denúncia. O desenvolvedor não fica sabendo quem denunciou. Se o jogo pediu sua senha, escolha Golpe ou phishing.",
                "A person on the moderation team reads every report. The developer is not told who reported it. If the game asked for your password, choose Scam or phishing.",
                "Una persona de moderación lee cada denuncia. El desarrollador no sabrá quién lo denunció. Si el juego te pidió la contraseña, elige Estafa o phishing.",
              )
            : tri(
                lang,
                "Uma pessoa da moderação lê cada denúncia. Quem foi denunciado não fica sabendo quem denunciou.",
                "A person on the moderation team reads every report. Whoever is reported is not told who reported them.",
                "Una persona del equipo de moderación lee cada denuncia. Quien es denunciado no sabe quién lo denunció.",
              )}
    </Dialog.Description>
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return;
        onOpenChange(next);
      }}
    >
      <Dialog.Portal container={container ?? undefined}>
        <Dialog.Overlay
          className={bar ? hostDialogBackdropClass() : dialogBackdropClass()}
        />
        <Dialog.Content
          // From the bar, the title and the buttons stay in view and only
          // the fields between them scroll, as in the player's other
          // dialogs: with the whole popup scrolling, focusing Cancelar at its
          // foot opened it scrolled to the end on a short phone, the title
          // hidden above.
          className={
            bar
              ? hostDialogPopupClass("overflow-hidden")
              : dialogPopupClass({ size: "sm" })
          }
          initialFocus={
            bar
              ? () => {
                  const button = cancel.current;
                  if (!button) return true;
                  button.focus({ preventScroll: true });
                  return false;
                }
              : undefined
          }
          data-report-dialog
          data-arcade-report-dialog={arcade || undefined}
        >
          <header className={dialogHeaderClass}>
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={dialogMarkClass({
                  tone: done ? "default" : "danger",
                  className: "size-10 rounded-10",
                })}
                aria-hidden
              >
                {done ? <Check size={18} /> : <Flag size={18} />}
              </span>
              <div className="min-w-0">
                <Dialog.Title
                  className={cn(dialogTitleClass, arcade && "wrap-anywhere")}
                >
                  {phase === "sent"
                    ? tri(
                        lang,
                        "Denúncia enviada",
                        "Report sent",
                        "Denuncia enviada",
                      )
                    : phase === "already"
                      ? arcade
                        ? tri(
                            lang,
                            "Você já denunciou este jogo",
                            "You already reported this game",
                            "Ya denunciaste este juego",
                          )
                        : tri(
                            lang,
                            "Você já denunciou isto",
                            "You already reported this",
                            "Ya denunciaste esto",
                          )
                      : current && reportTitle(current, lang)}
                </Dialog.Title>
                {!bar && description}
              </div>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              disabled={pending}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>

          {done ? (
            <>
              {bar && <BarFields bar>{description}</BarFields>}
              <footer className={dialogFooterClass}>
                <Dialog.Close
                  className={dialogActionClass({ tone: "primary" })}
                  data-ui
                >
                  {t.close}
                </Dialog.Close>
              </footer>
            </>
          ) : (
            <form
              className={cn("flex flex-col gap-4", bar && "min-h-0")}
              noValidate
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <BarFields bar={bar}>
                {bar && description}
                <div className={consoleLabelClass}>
                  <span id={`${id}-reason`}>{t.reason}</span>
                  <Select.Root
                    value={reason}
                    onValueChange={(value) => {
                      setReason(value);
                      setError(null);
                    }}
                  >
                    <Select.Trigger
                      className={cn(
                        consoleFieldClass,
                        "flex min-h-11 items-center gap-2 py-0 text-left",
                      )}
                      aria-labelledby={`${id}-reason`}
                      aria-invalid={tried && !reason ? true : undefined}
                      aria-describedby={
                        tried && !reason ? `${id}-reason-problem` : undefined
                      }
                      data-ui
                    >
                      <span className="min-w-0 flex-1 truncate">
                        <Select.Value
                          placeholder={
                            <span className="text-muted">
                              {tri(
                                lang,
                                "Escolha um motivo",
                                "Choose a reason",
                                "Elige un motivo",
                              )}
                            </span>
                          }
                        />
                      </span>
                      <Select.Icon className="flex-none text-muted">
                        <ChevronDown size={14} aria-hidden />
                      </Select.Icon>
                    </Select.Trigger>
                    <Select.Portal container={container ?? undefined}>
                      <Select.Content
                        className={menuPanelClass(
                          "max-h-[min(60dvh,440px)] w-(--anchor-width) overflow-y-auto",
                        )}
                        position="popper"
                        sideOffset={6}
                        collisionPadding={12}
                      >
                        <Select.Viewport>
                          {reasons.map(({ value, label, Icon }) => (
                            <Select.Item
                              key={value}
                              value={value}
                              className={menuItemClass({
                                className: "text-12 data-selected:text-fg",
                              })}
                            >
                              <Icon size={15} />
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
                  {tried && !reason && (
                    <span
                      id={`${id}-reason-problem`}
                      className="text-11 font-normal text-danger"
                    >
                      {tri(
                        lang,
                        "Escolha o motivo que mais se aproxima.",
                        "Choose the closest reason.",
                        "Elige el motivo que más se acerque.",
                      )}
                    </span>
                  )}
                </div>

                <label className={consoleLabelClass} htmlFor={`${id}-details`}>
                  <span>
                    {detailsRequired
                      ? tri(lang, "Detalhes", "Details", "Detalles")
                      : tri(
                          lang,
                          "Detalhes (opcional)",
                          "Details (optional)",
                          "Detalles (opcional)",
                        )}
                  </span>
                  <textarea
                    id={`${id}-details`}
                    className={consoleFieldClass}
                    value={details}
                    rows={3}
                    maxLength={REPORT_DETAILS_MAX}
                    aria-invalid={
                      showProblem && problem === "required" ? true : undefined
                    }
                    aria-describedby={`${id}-details-hint`}
                    placeholder={
                      arcade
                        ? tri(
                            lang,
                            "O que o jogo fez ou pediu, para a moderação entender o problema.",
                            "What the game did or asked for, so moderation can understand the problem.",
                            "Qué hizo o pidió el juego, para que moderación entienda el problema.",
                          )
                        : detailsRequired
                          ? tri(
                              lang,
                              "Conte o que aconteceu, para a moderação entender o problema.",
                              "Say what happened, so moderation can understand the problem.",
                              "Cuenta qué pasó, para que moderación entienda el problema.",
                            )
                          : tri(
                              lang,
                              "Algo que ajude a moderação a entender o problema.",
                              "Anything that helps moderation understand the problem.",
                              "Algo que ayude a moderación a entender el problema.",
                            )
                    }
                    onChange={(event) => setDetails(event.target.value)}
                  />
                  <span
                    id={`${id}-details-hint`}
                    className={cn(
                      "flex justify-between gap-3 text-10 font-normal tabular-nums",
                      showProblem && problem === "required"
                        ? "text-danger"
                        : "text-muted",
                    )}
                  >
                    <span>
                      {detailsRequired &&
                        tri(
                          lang,
                          `Com "Outro", escreva pelo menos ${REPORT_OTHER_MIN} caracteres.`,
                          `With "Other", write at least ${REPORT_OTHER_MIN} characters.`,
                          `Con "Otro", escribe al menos ${REPORT_OTHER_MIN} caracteres.`,
                        )}
                    </span>
                    <span>
                      {details.length}/{REPORT_DETAILS_MAX}
                    </span>
                  </span>
                </label>

                <p className="m-0 text-11 leading-normal text-muted">
                  {tri(
                    lang,
                    "O que pode ser denunciado está nas ",
                    "What can be reported is in the ",
                    "Lo que se puede denunciar está en las ",
                  )}
                  {bar ? (
                    <a
                      href={guidelinesHref(lang, reason)}
                      target="_blank"
                      rel="noopener"
                      className={guidelinesClass}
                      data-ui
                    >
                      {guidelinesLabel(lang)}
                    </a>
                  ) : (
                    <Link
                      href={guidelinesHref(lang, reason)}
                      target="_blank"
                      className={guidelinesClass}
                      data-ui
                    >
                      {guidelinesLabel(lang)}
                    </Link>
                  )}
                  .
                </p>
              </BarFields>

              {error && (
                <p
                  className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-11 leading-normal text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}

              <footer
                className={cn(
                  dialogFooterClass,
                  bar && "border-t border-line pt-4",
                )}
              >
                <Dialog.Close
                  ref={cancel}
                  type="button"
                  className={dialogActionClass()}
                  disabled={pending}
                  data-ui
                >
                  {t.cancel}
                </Dialog.Close>
                <button
                  type="submit"
                  className={dialogActionClass({ tone: "primary" })}
                  disabled={pending}
                  aria-disabled={held || undefined}
                  data-ui
                >
                  {pending && (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  )}
                  {tri(
                    lang,
                    "Enviar denúncia",
                    "Send report",
                    "Enviar denuncia",
                  )}
                </button>
              </footer>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
