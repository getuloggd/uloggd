"use client";

import {
  Bug,
  LifeBuoy,
  Lightbulb,
  LoaderCircle,
  MailCheck,
  MessageCircleMore,
  Newspaper,
  Send,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { IconTile } from "@/components/shared/page-sections";
import { buttonClass } from "@/components/ui/button";
import { fieldClass, fieldLabelClass } from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { api, ApiError } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  contactAlertClass,
  contactFieldClass,
  contactFieldErrorClass,
  contactFormClass,
  contactHintClass,
  contactPairClass,
  contactTileClass,
  contactTileItemClass,
  contactTilesClass,
} from "../contact-classes";
import {
  CONTACT_EMAIL_MAX,
  CONTACT_MESSAGE_MAX,
  CONTACT_NAME_MAX,
  CONTACT_SUBJECTS,
  contactLength,
  contactPayload,
  contactProblems,
  contactProblemText,
  contactRateLimitedText,
  contactRefusal,
  contactSubjectLabel,
  contactWaitText,
  firstContactProblem,
  trimContactText,
  type ContactField,
  type ContactProblems,
  type ContactRefusal,
  type ContactSubject,
} from "../contact-message";
import { keepEmailWhole } from "./keep-email-whole";

const SUBJECT_ICONS: Record<ContactSubject, LucideIcon> = {
  support: LifeBuoy,
  bug: Bug,
  suggestion: Lightbulb,
  account: ShieldCheck,
  press: Newspaper,
  other: MessageCircleMore,
};

/** A refusal of the whole message rather than of one field. */
type Failure = Exclude<ContactRefusal, { kind: "field" }>;

/**
 * The contact form: a subject, an optional name, the address to answer and
 * the message, sent to `POST /api/v1/contact` signed in or not. It says
 * what is wrong under each field before sending (the database's rules,
 * mirrored in `contact-message.ts`), and after a refusal the field the
 * database named, or the address to write to instead: after the sender's
 * limit, with how long to wait; after the ceiling every signed-out sender
 * shares, with the wait and no word of blame; after anything else, with a
 * try again. The first field called wrong takes the focus once the error
 * under it is in place. Once sent, the form gives way to a thank-you that
 * says where any reply will go, with focus on its title so a screen reader
 * hears it.
 */
export function ContactForm({
  lang,
  contactEmail,
  defaultEmail,
}: {
  lang: UiLang;
  /** The team's address, for business and for when the form fails. */
  contactEmail: string;
  /** The signed-in reader's address, to start the e-mail field with. */
  defaultEmail: string;
}) {
  const id = useId();
  const said = uiText(lang);
  const [subject, setSubject] = useState<ContactSubject>("support");
  const [name, setName] = useState("");
  const [email, setEmail] = useState(defaultEmail);
  const [message, setMessage] = useState("");
  // The rules are shown from the first attempt to send, and then follow the
  // typing, so a field is not called wrong while it is still being filled.
  const [attempted, setAttempted] = useState(false);
  // A field the database refused, until that field changes.
  const [refused, setRefused] = useState<ContactField | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  // The field to focus once the render that calls it wrong has committed,
  // so a screen reader hears the error its `aria-describedby` now names
  // rather than the hint it named a moment before. A new object each time:
  // a second attempt with the same problems changes nothing else, and would
  // otherwise skip the render and the focus with it.
  const [focusRequest, setFocusRequest] = useState<{
    field: ContactField;
  } | null>(null);

  const subjectRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);
  const sentRef = useRef<HTMLHeadingElement>(null);

  const draft = { subject, name, email, message };
  const problems: ContactProblems = attempted ? contactProblems(draft) : {};
  if (refused && !problems[refused]) problems[refused] = "invalid";

  // Sent, the thank-you's title takes the focus; written again, the empty
  // message does, since the button that asked for it is gone.
  const writingAgain = useRef(false);
  useEffect(() => {
    if (sentTo) sentRef.current?.focus();
    else if (writingAgain.current) {
      writingAgain.current = false;
      messageRef.current?.focus();
    }
  }, [sentTo]);

  useEffect(() => {
    const field = focusRequest?.field;
    if (field === "subject")
      subjectRef.current
        ?.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]')
        ?.focus();
    else if (field === "name") nameRef.current?.focus();
    else if (field === "email") emailRef.current?.focus();
    else if (field === "message") messageRef.current?.focus();
  }, [focusRequest]);

  function edited(field: ContactField) {
    if (refused === field) setRefused(null);
    if (failure?.kind === "failed") setFailure(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setAttempted(true);
    setFailure(null);
    const found = contactProblems(draft);
    const first = firstContactProblem(found);
    if (first) {
      setFocusRequest({ field: first });
      return;
    }
    const payload = contactPayload(draft);
    setSending(true);
    try {
      await api.post<{ data: { id: string } }>("/contact", payload);
      setSentTo(payload.email);
      setMessage("");
      setAttempted(false);
      setRefused(null);
    } catch (error) {
      const refusal =
        error instanceof ApiError
          ? contactRefusal(error.code, error.extra)
          : contactRefusal(undefined);
      if (refusal.kind === "field") {
        setRefused(refusal.field);
        setFocusRequest({ field: refusal.field });
      } else setFailure(refusal);
    } finally {
      setSending(false);
    }
  }

  if (sentTo)
    return (
      <div className="flex min-w-0 flex-col items-start gap-5 rounded-12 border border-line bg-canvas p-5 sm:p-6">
        <IconTile icon={MailCheck} size="lg" />
        <div className="flex min-w-0 flex-col gap-2">
          <h2
            ref={sentRef}
            tabIndex={-1}
            className="m-0 text-20 leading-tight font-[680] tracking-[-0.03em] text-fg outline-none"
          >
            {tri(lang, "Mensagem enviada", "Message sent", "Mensaje enviado")}
          </h2>
          <p className="m-0 max-w-[520px] text-14 leading-relaxed text-pretty wrap-break-word text-dim">
            {tri(
              lang,
              "Obrigado por escrever. Sua mensagem chegou à equipe, e qualquer resposta vai para ",
              "Thanks for writing. Your message has reached the team, and any reply will go to ",
              "Gracias por escribir. Tu mensaje llegó al equipo, y cualquier respuesta irá a ",
            )}
            <strong className="font-semibold text-fg">{sentTo}</strong>.
          </p>
          <p className="m-0 max-w-[520px] text-13 leading-relaxed text-pretty text-muted">
            {tri(
              lang,
              "Se lembrar de mais alguma coisa, é só mandar outra mensagem.",
              "If you think of anything else, just send another message.",
              "Si recuerdas algo más, solo envía otro mensaje.",
            )}
          </p>
        </div>
        <button
          type="button"
          className={buttonClass({ tone: "neutral", size: "lg" })}
          onClick={() => {
            writingAgain.current = true;
            setSentTo(null);
          }}
          data-ui
        >
          {tri(
            lang,
            "Escrever outra mensagem",
            "Write another message",
            "Escribir otro mensaje",
          )}
        </button>
      </div>
    );

  const subjectLabelId = `${id}-subject`;
  const errorId = (field: ContactField) => `${id}-${field}-error`;
  const messageLength = contactLength(trimContactText(message));

  return (
    <form
      className={contactFormClass}
      onSubmit={submit}
      noValidate
      aria-busy={sending || undefined}
    >
      <div className="flex min-w-0 flex-col gap-2" ref={subjectRef}>
        <span id={subjectLabelId} className="text-12 font-semibold text-dim">
          {tri(lang, "Assunto", "Subject", "Asunto")}
        </span>
        <RadioGroup
          className={contactTilesClass}
          value={subject}
          onValueChange={(value) => {
            setSubject(value as ContactSubject);
            edited("subject");
          }}
          aria-labelledby={subjectLabelId}
          aria-describedby={problems.subject ? errorId("subject") : undefined}
        >
          {CONTACT_SUBJECTS.map((option) => {
            const Icon = SUBJECT_ICONS[option];
            return (
              <RadioGroupItem
                key={option}
                value={option}
                className={contactTileItemClass}
                data-subject={option}
              >
                <span className={contactTileClass}>
                  <Icon size={19} strokeWidth={1.9} aria-hidden />
                  {contactSubjectLabel(lang, option)}
                </span>
              </RadioGroupItem>
            );
          })}
        </RadioGroup>
        {problems.subject && (
          <span id={errorId("subject")} className={contactFieldErrorClass}>
            {contactProblemText(lang, "subject", problems.subject)}
          </span>
        )}
      </div>

      <div className={contactPairClass}>
        <div className={contactFieldClass}>
          <label className={fieldLabelClass}>
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              {said.name}
              <span className="font-normal text-muted">({said.optional})</span>
            </span>
            <input
              ref={nameRef}
              className={fieldClass()}
              name="name"
              autoComplete="name"
              maxLength={CONTACT_NAME_MAX}
              value={name}
              onChange={(event) => {
                setName(event.target.value);
                edited("name");
              }}
              placeholder={tri(
                lang,
                "Como podemos te chamar?",
                "What should we call you?",
                "¿Cómo te llamamos?",
              )}
              aria-invalid={problems.name ? true : undefined}
              aria-describedby={problems.name ? errorId("name") : undefined}
            />
          </label>
          {problems.name && (
            <span id={errorId("name")} className={contactFieldErrorClass}>
              {contactProblemText(lang, "name", problems.name)}
            </span>
          )}
        </div>
        <div className={contactFieldClass}>
          <label className={fieldLabelClass}>
            {tri(lang, "E-mail", "Email", "Correo electrónico")}
            <input
              ref={emailRef}
              className={fieldClass()}
              type="email"
              name="email"
              inputMode="email"
              autoComplete="email"
              spellCheck={false}
              maxLength={CONTACT_EMAIL_MAX}
              value={email}
              onChange={(event) => {
                setEmail(event.target.value);
                edited("email");
              }}
              placeholder={tri(
                lang,
                "voce@exemplo.com",
                "you@example.com",
                "tu@ejemplo.com",
              )}
              aria-invalid={problems.email ? true : undefined}
              aria-describedby={
                problems.email ? errorId("email") : `${id}-email-hint`
              }
            />
          </label>
          {problems.email ? (
            <span id={errorId("email")} className={contactFieldErrorClass}>
              {keepEmailWhole(
                contactProblemText(lang, "email", problems.email),
              )}
            </span>
          ) : (
            <span id={`${id}-email-hint`} className={contactHintClass}>
              {tri(
                lang,
                "A resposta vai para este endereço.",
                "Any reply goes to this address.",
                "La respuesta irá a esta dirección.",
              )}
            </span>
          )}
        </div>
      </div>

      <div className={contactFieldClass}>
        <label className={fieldLabelClass}>
          {tri(lang, "Mensagem", "Message", "Mensaje")}
          {/* A big box to write in, as the owner's reference: a minimum, so
              it still grows with the text from the base style. */}
          <textarea
            ref={messageRef}
            className={fieldClass({ className: "min-h-36" })}
            name="message"
            value={message}
            onChange={(event) => {
              setMessage(event.target.value);
              edited("message");
            }}
            placeholder={tri(
              lang,
              "Conte o que aconteceu ou o que você tem em mente.",
              "Tell us what happened or what's on your mind.",
              "Cuéntanos qué pasó o qué tienes en mente.",
            )}
            aria-invalid={problems.message ? true : undefined}
            aria-describedby={
              problems.message
                ? `${errorId("message")} ${id}-message-count`
                : `${id}-message-hint ${id}-message-count`
            }
          />
        </label>
        <span className={contactHintClass}>
          {problems.message ? (
            <span id={errorId("message")} className={contactFieldErrorClass}>
              {contactProblemText(lang, "message", problems.message)}
            </span>
          ) : (
            <span id={`${id}-message-hint`}>
              {tri(
                lang,
                "Quanto mais detalhes, mais fácil ajudar.",
                "The more detail, the easier it is to help.",
                "Cuantos más detalles, más fácil es ayudar.",
              )}
            </span>
          )}
          <span
            id={`${id}-message-count`}
            className={cn(
              "flex-none tabular-nums",
              messageLength > CONTACT_MESSAGE_MAX && "text-danger",
            )}
          >
            <span className="sr-only">
              {tri(lang, "Caracteres:", "Characters:", "Caracteres:")}{" "}
            </span>
            {messageLength.toLocaleString(lang)}/
            {CONTACT_MESSAGE_MAX.toLocaleString(lang)}
          </span>
        </span>
      </div>

      {/* Every refusal of the whole message ends with the address, a way
          to write that no limit of the form's holds back. The ceiling all
          signed-out senders share (`busy`) is not this sender's doing, so
          it says only that many messages are arriving. */}
      {failure && (
        <p className={cn(contactAlertClass, "m-0")} role="alert">
          {failure.kind === "failed"
            ? tri(
                lang,
                "Não deu para enviar agora. Tente de novo em instantes ou escreva para ",
                "Your message couldn't be sent. Try again in a moment or write to ",
                "No se pudo enviar ahora. Inténtalo de nuevo en un momento o escribe a ",
              )
            : failure.busy
              ? tri(
                  lang,
                  `Estamos recebendo muitas mensagens agora. Tente de novo daqui a ${contactWaitText(lang, failure.retryAfter)} ou escreva para `,
                  `We're getting a lot of messages right now. Try again in ${contactWaitText(lang, failure.retryAfter)} or write to `,
                  `Estamos recibiendo muchos mensajes ahora mismo. Inténtalo de nuevo dentro de ${contactWaitText(lang, failure.retryAfter)} o escribe a `,
                )
              : `${contactRateLimitedText(lang, failure.retryAfter)} ${tri(
                  lang,
                  "Se não puder esperar, escreva para ",
                  "If it can't wait, write to ",
                  "Si no puedes esperar, escribe a ",
                )}`}
          <a
            className="font-semibold text-danger underline underline-offset-3"
            href={`mailto:${contactEmail}`}
            data-ui
          >
            {contactEmail}
          </a>
          .
        </p>
      )}

      <button
        type="submit"
        className={buttonClass({
          tone: "primary",
          size: "lg",
          className: "w-full",
        })}
        aria-disabled={sending || undefined}
        data-ui
      >
        {sending ? (
          <LoaderCircle className="animate-spin" size={16} aria-hidden />
        ) : (
          <Send size={16} aria-hidden />
        )}
        {sending
          ? tri(lang, "Enviando…", "Sending…", "Enviando…")
          : tri(lang, "Enviar mensagem", "Send message", "Enviar mensaje")}
      </button>
    </form>
  );
}
