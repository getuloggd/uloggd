import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A message for the team, as the contact form writes it and as
 * `POST /api/v1/contact` takes it. The rules mirror the database's
 * (`public.submit_contact_message`, migration 0137), so the form can say
 * what is wrong before sending: the same six subjects, edges trimmed of
 * spaces and line breaks, a name of at most 80 characters, an address in
 * the browser's own shape with a dot in its domain, and 10 to 4000
 * characters of message. Lengths count characters as PostgreSQL does (code
 * points), so an emoji is one, not two. The database still decides: a
 * refusal it names comes back as `fields_invalid` with the same field.
 */

export const CONTACT_SUBJECTS = [
  "support",
  "bug",
  "suggestion",
  "account",
  "press",
  "other",
] as const;

export type ContactSubject = (typeof CONTACT_SUBJECTS)[number];

/** The API's names for the inputs, in the order the form shows them. */
export const CONTACT_FIELDS = ["subject", "name", "email", "message"] as const;

export type ContactField = (typeof CONTACT_FIELDS)[number];

export const CONTACT_NAME_MAX = 80;
export const CONTACT_EMAIL_MAX = 254;
export const CONTACT_MESSAGE_MIN = 10;
export const CONTACT_MESSAGE_MAX = 4000;
/**
 * The most a body may declare, in bytes. The longest fields the form can
 * send, every character escaped, stay well under it; anything larger is not
 * a message and is refused before it is read.
 */
export const CONTACT_BODY_MAX_BYTES = 64 * 1024;

/** What is wrong with a field: empty, too short, too long, or not its shape. */
export type ContactProblem = "required" | "short" | "long" | "invalid";

export type ContactProblems = Partial<Record<ContactField, ContactProblem>>;

export type ContactDraft = {
  subject: string;
  name: string;
  email: string;
  message: string;
};

export type ContactPayload = {
  subject: ContactSubject;
  name?: string;
  email: string;
  message: string;
};

export function isContactSubject(value: unknown): value is ContactSubject {
  return (
    typeof value === "string" &&
    (CONTACT_SUBJECTS as readonly string[]).includes(value)
  );
}

export function isContactField(value: unknown): value is ContactField {
  return (
    typeof value === "string" &&
    (CONTACT_FIELDS as readonly string[]).includes(value)
  );
}

/** Spaces, tabs and line breaks at both ends, as `btrim(value, E' \t\n\r')`. */
export function trimContactText(value: string) {
  return value.replace(/^[ \t\n\r]+|[ \t\n\r]+$/g, "");
}

/** Characters as PostgreSQL's `char_length` counts them. */
export function contactLength(value: string) {
  return [...value].length;
}

const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
const CONTROL_BUT_BREAKS =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/;

/**
 * The HTML "valid email address", with a dot required in the domain: the
 * database's `private.valid_contact_email`, character for character (a unit
 * test holds the two together).
 */
export const CONTACT_EMAIL_SHAPE =
  /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

export function isContactEmail(value: string) {
  return (
    value.length <= CONTACT_EMAIL_MAX &&
    value.split("@")[0].length <= 64 &&
    CONTACT_EMAIL_SHAPE.test(value)
  );
}

/** Each field that would be refused, and why; empty when the draft can go. */
export function contactProblems(draft: ContactDraft): ContactProblems {
  const problems: ContactProblems = {};
  if (!isContactSubject(draft.subject)) problems.subject = "required";

  const name = trimContactText(draft.name);
  if (contactLength(name) > CONTACT_NAME_MAX) problems.name = "long";
  else if (CONTROL.test(name)) problems.name = "invalid";

  const email = trimContactText(draft.email);
  if (!email) problems.email = "required";
  else if (!isContactEmail(email)) problems.email = "invalid";

  const message = trimContactText(draft.message);
  const length = contactLength(message);
  if (!length) problems.message = "required";
  else if (length < CONTACT_MESSAGE_MIN) problems.message = "short";
  else if (length > CONTACT_MESSAGE_MAX) problems.message = "long";
  else if (CONTROL_BUT_BREAKS.test(message)) problems.message = "invalid";

  return problems;
}

/** The first field with a problem, in the form's order, for the focus. */
export function firstContactProblem(problems: ContactProblems) {
  return CONTACT_FIELDS.find((field) => problems[field]) ?? null;
}

/** The body the API takes: trimmed, the name left out when there is none. */
export function contactPayload(draft: ContactDraft): ContactPayload {
  const name = trimContactText(draft.name);
  return {
    subject: draft.subject as ContactSubject,
    ...(name ? { name } : {}),
    email: trimContactText(draft.email),
    message: trimContactText(draft.message),
  };
}

/** A subject's name, as its tile on the form says it. */
export function contactSubjectLabel(lang: UiLang, subject: ContactSubject) {
  switch (subject) {
    case "support":
      return tri(lang, "Suporte geral", "General support", "Soporte general");
    case "bug":
      return tri(lang, "Problema ou bug", "Problem or bug", "Problema o error");
    case "suggestion":
      return tri(lang, "Sugestão", "Suggestion", "Sugerencia");
    case "account":
      return tri(
        lang,
        "Conta e privacidade",
        "Account and privacy",
        "Cuenta y privacidad",
      );
    case "press":
      return tri(
        lang,
        "Imprensa e parcerias",
        "Press and partnerships",
        "Prensa y alianzas",
      );
    case "other":
      return uiText(lang).other;
  }
}

function count(lang: UiLang, value: number) {
  return value.toLocaleString(lang);
}

/** What the form says under a field that would be refused. */
export function contactProblemText(
  lang: UiLang,
  field: ContactField,
  problem: ContactProblem,
) {
  switch (field) {
    case "subject":
      return tri(
        lang,
        "Escolha um assunto.",
        "Choose a subject.",
        "Elige un asunto.",
      );
    case "name":
      return problem === "long"
        ? tri(
            lang,
            `O nome pode ter até ${count(lang, CONTACT_NAME_MAX)} caracteres.`,
            `The name can be up to ${count(lang, CONTACT_NAME_MAX)} characters.`,
            `El nombre puede tener hasta ${count(lang, CONTACT_NAME_MAX)} caracteres.`,
          )
        : tri(
            lang,
            "Esse nome não pode ser usado. Tente sem símbolos especiais.",
            "That name can't be used. Try it without special symbols.",
            "Ese nombre no se puede usar. Prueba sin símbolos especiales.",
          );
    case "email":
      return problem === "required"
        ? tri(
            lang,
            "Informe um e-mail para a resposta.",
            "Enter an email for the reply.",
            "Escribe un correo para la respuesta.",
          )
        : tri(
            lang,
            "Esse e-mail não parece certo. Confira se está como nome@exemplo.com.",
            "That email doesn't look right. Check that it reads like name@example.com.",
            "Ese correo no parece correcto. Revisa que sea como nombre@ejemplo.com.",
          );
    case "message":
      if (problem === "required")
        return tri(
          lang,
          "Escreva sua mensagem.",
          "Write your message.",
          "Escribe tu mensaje.",
        );
      if (problem === "short")
        return tri(
          lang,
          `Escreva pelo menos ${count(lang, CONTACT_MESSAGE_MIN)} caracteres.`,
          `Write at least ${count(lang, CONTACT_MESSAGE_MIN)} characters.`,
          `Escribe al menos ${count(lang, CONTACT_MESSAGE_MIN)} caracteres.`,
        );
      if (problem === "long")
        return tri(
          lang,
          `A mensagem passou de ${count(lang, CONTACT_MESSAGE_MAX)} caracteres.`,
          `The message is over ${count(lang, CONTACT_MESSAGE_MAX)} characters.`,
          `El mensaje pasa de ${count(lang, CONTACT_MESSAGE_MAX)} caracteres.`,
        );
      return tri(
        lang,
        `A mensagem precisa ter de ${count(lang, CONTACT_MESSAGE_MIN)} a ${count(lang, CONTACT_MESSAGE_MAX)} caracteres de texto.`,
        `The message needs ${count(lang, CONTACT_MESSAGE_MIN)} to ${count(lang, CONTACT_MESSAGE_MAX)} characters of text.`,
        `El mensaje necesita de ${count(lang, CONTACT_MESSAGE_MIN)} a ${count(lang, CONTACT_MESSAGE_MAX)} caracteres de texto.`,
      );
  }
}

/**
 * How long until another message may go, from the API's `retry_after` in
 * seconds: whole minutes under an hour, whole hours from there, always
 * rounded up so the form never says less than the limit still holds.
 */
export function contactWaitText(lang: UiLang, seconds: number) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 60;
  const minutes = Math.ceil(safe / 60);
  if (minutes < 60)
    return minutes === 1
      ? tri(lang, "1 minuto", "1 minute", "1 minuto")
      : tri(
          lang,
          `${minutes} minutos`,
          `${minutes} minutes`,
          `${minutes} minutos`,
        );
  const hours = Math.ceil(safe / 3600);
  return hours === 1
    ? tri(lang, "1 hora", "1 hour", "1 hora")
    : tri(lang, `${hours} horas`, `${hours} hours`, `${hours} horas`);
}

/** The refusal of a sender over the limit, with how long to wait. */
export function contactRateLimitedText(lang: UiLang, seconds: number) {
  const wait = contactWaitText(lang, seconds);
  return tri(
    lang,
    `Você mandou várias mensagens em pouco tempo. Dá para enviar outra daqui a ${wait}.`,
    `You've sent several messages in a short time. You can send another in ${wait}.`,
    `Enviaste varios mensajes en poco tiempo. Podrás enviar otro dentro de ${wait}.`,
  );
}

/** What the form does with an API refusal. */
export type ContactRefusal =
  | { kind: "field"; field: ContactField }
  | { kind: "rate_limited"; retryAfter: number; busy: boolean }
  | { kind: "failed" };

/**
 * Reads the API's answer to a refused message: a field the database named
 * (400 `invalid_request`, reason `fields_invalid`), a limit (429
 * `rate_limited` with `retry_after`; `busy` when it is the ceiling every
 * signed-out sender shares, reason `busy`, rather than the sender's own), or
 * anything else, which the form answers with the address to write to
 * instead.
 */
export function contactRefusal(
  code: string | undefined,
  extra: Record<string, unknown> = {},
): ContactRefusal {
  if (
    code === "invalid_request" &&
    extra.reason === "fields_invalid" &&
    isContactField(extra.field)
  )
    return { kind: "field", field: extra.field };
  if (code === "rate_limited") {
    const wait = Number(extra.retry_after);
    return {
      kind: "rate_limited",
      retryAfter: Number.isFinite(wait) && wait > 0 ? wait : 60,
      busy: extra.reason === "busy",
    };
  }
  return { kind: "failed" };
}
