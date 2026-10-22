import "server-only";
import {
  createResendNoticeMailer,
  type NoticeEmail,
  type NoticeMailer,
} from "@/integrations/resend/notice-mailer";
import { getSiteConfig } from "@/shared/constants/site-config";
import { contactSubjectLabel } from "@/features/contact/contact-message";
import type { ContactInput } from "./contact-message";

export type ContactMail = ContactInput & {
  id: string;
  /** The account that sent it, when one did. */
  profileId: string | null;
};

/**
 * The email the team gets, in Portuguese, which is what the team reads.
 * Replying answers the visitor: their address is the reply-to, and the
 * site's sender is only the envelope.
 */
export function writeContactMail(
  message: ContactMail,
  username: string | null,
): NoticeEmail {
  const subject = contactSubjectLabel("pt-BR", message.subject);
  const from = message.name
    ? `${message.name} <${message.email}>`
    : message.email;
  const account = message.profileId
    ? `Conta: ${username ? `@${username}` : "sem nome"} (${message.profileId})`
    : "Conta: nenhuma, enviada sem entrar";
  return {
    to: getSiteConfig().contactEmail,
    locale: "pt-BR",
    subject: `Contato: ${subject}, de ${message.name ?? message.email}`,
    paragraphs: [
      `De: ${from}`,
      account,
      `Assunto: ${subject}`,
      // Each line of the message as it was written; the envelope would
      // otherwise run them together.
      ...message.message.split(/\r?\n/).filter((line) => line.trim()),
      `Responder a este e-mail escreve para quem enviou. Mensagem ${message.id}.`,
    ],
    replyTo: message.email,
  };
}

declare global {
  var uloggdContactMailer: NoticeMailer | null | undefined;
}

/**
 * The mailer, or null where none may send: unconfigured, or an end-to-end
 * run, whose server must never reach the email provider whatever key the
 * environment holds (the test guard also gives every test run an inert key).
 */
function mailer(): NoticeMailer | null {
  if (globalThis.uloggdContactMailer !== undefined)
    return globalThis.uloggdContactMailer;
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.AUTH_FROM_EMAIL;
  globalThis.uloggdContactMailer =
    apiKey && from && process.env.ULOGGD_E2E !== "1"
      ? createResendNoticeMailer(apiKey, from)
      : null;
  return globalThis.uloggdContactMailer;
}

/**
 * Emails a stored message to the team. Never throws: the message is kept
 * whether or not the email leaves, and the team reads the table either way.
 * The username is asked for only when there is a mailer to use it. Logs
 * only that it failed, never the address or the words.
 */
export async function sendContactMail(
  message: ContactMail,
  username?: () => Promise<string | null>,
) {
  try {
    const send = mailer();
    if (!send) return;
    const named = username ? await username().catch(() => null) : null;
    await send.send(writeContactMail(message, named));
  } catch {
    console.error("contact.mail.failed", { id: message.id });
  }
}
