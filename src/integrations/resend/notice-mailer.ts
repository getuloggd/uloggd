import { Resend } from "resend";

/**
 * A notice about something that happened to the account's own things: a
 * game submitted, approved, taken down. Unlike the auth emails it carries no
 * token, only a link to the page where the account can see the rest, so the
 * copy belongs to the feature that sends it and this file only gives it the
 * site's envelope. A message from the contact form, sent to the team, is the
 * one without a link: it carries the visitor's address as the reply-to.
 */
export type NoticeEmail = {
  to: string;
  locale: "pt-BR" | "en" | "es";
  subject: string;
  /** Plain text, one paragraph each; escaped here. */
  paragraphs: string[];
  /** The page to open; a message to the team has none, only a reply. */
  action?: { label: string; url: string };
  /**
   * Where a reply goes instead of the sender: the visitor who wrote through
   * the contact form. One plain address, already checked by the database.
   */
  replyTo?: string;
};

export type NoticeMailer = { send(message: NoticeEmail): Promise<void> };

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
}

export function renderNoticeEmail(message: NoticeEmail) {
  const paragraphs = message.paragraphs
    .map((one) => `<p style="line-height:1.6">${escapeHtml(one)}</p>`)
    .join("");
  const { action } = message;
  return {
    subject: message.subject,
    text: `uloggd\n\n${message.paragraphs.join("\n\n")}${action ? `\n\n${action.label}: ${action.url}` : ""}`,
    html: `<html lang="${message.locale}"><body style="margin:0;background:#f5f5f7;color:#202027;font-family:Arial,sans-serif"><main style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border:1px solid #e4e4e8;border-radius:16px"><h1 style="font-size:24px">uloggd</h1><h2 style="font-size:20px">${escapeHtml(message.subject)}</h2>${paragraphs}${action ? `<p><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:14px 20px;border-radius:10px;background:#5956f5;color:#fff;text-decoration:none">${escapeHtml(action.label)}</a></p>` : ""}</main></body></html>`,
  };
}

export function createResendNoticeMailer(
  apiKey: string,
  from: string,
): NoticeMailer {
  const resend = new Resend(apiKey);
  return {
    async send(message) {
      const response = await resend.emails.send({
        from,
        to: message.to,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
        ...renderNoticeEmail(message),
      });
      // Never include the recipient, provider response or API key in logs/errors.
      if (response.error) throw new Error("Notice email delivery failed");
    },
  };
}
