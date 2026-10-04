import { Resend } from "resend";
import type {
  AuthenticationMailer,
  AuthEmail,
} from "@/server/auth/email-contract";

const messages = {
  "pt-BR": {
    "confirm-email-change": {
      subject: "Confirme a troca de e-mail no uloggd",
      action: "Autorizar troca",
      explanation:
        "Uma troca do e-mail da sua conta foi solicitada. Autorize apenas se foi você; depois, o novo endereço também precisa ser confirmado.",
    },
    "verify-email": {
      subject: "Confirme seu e-mail no uloggd",
      action: "Confirmar e-mail",
      explanation: "Confirme seu endereço para acessar sua conta.",
    },
    "reset-password": {
      subject: "Redefina sua senha no uloggd",
      action: "Redefinir senha",
      explanation:
        "Use o link abaixo para escolher uma nova senha. Se você não solicitou isso, ignore esta mensagem.",
    },
  },
  en: {
    "confirm-email-change": {
      subject: "Confirm your uloggd email change",
      action: "Authorize change",
      explanation:
        "An email change was requested for your account. Authorize it only if you requested it; the new address must then be verified too.",
    },
    "verify-email": {
      subject: "Verify your uloggd email",
      action: "Verify email",
      explanation: "Confirm your email address to access your account.",
    },
    "reset-password": {
      subject: "Reset your uloggd password",
      action: "Reset password",
      explanation:
        "Use the link below to choose a new password. If you did not request this, ignore this message.",
    },
  },
  es: {
    "confirm-email-change": {
      subject: "Confirma el cambio de correo en uloggd",
      action: "Autorizar cambio",
      explanation:
        "Se solicitó cambiar el correo de tu cuenta. Autorízalo solo si lo solicitaste; después también debe verificarse la nueva dirección.",
    },
    "verify-email": {
      subject: "Confirma tu correo en uloggd",
      action: "Confirmar correo",
      explanation: "Confirma tu dirección para acceder a tu cuenta.",
    },
    "reset-password": {
      subject: "Restablece tu contraseña en uloggd",
      action: "Restablecer contraseña",
      explanation:
        "Usa el enlace para elegir una nueva contraseña. Si no lo solicitaste, ignora este mensaje.",
    },
  },
};

function escapeHtml(value: string) {
  return value.replace(
    /[&<>"']/g,
    (character) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        character
      ]!,
  );
}

export function renderAuthEmail(message: AuthEmail) {
  const copy = messages[message.locale][message.kind];
  return {
    subject: copy.subject,
    text: `uloggd\n\n${copy.explanation}\n\n${copy.action}: ${message.url}`,
    html: `<html lang="${message.locale}"><body style="margin:0;background:#f5f5f7;color:#202027;font-family:Arial,sans-serif"><main style="max-width:560px;margin:32px auto;padding:32px;background:#fff;border:1px solid #e4e4e8;border-radius:16px"><h1 style="font-size:24px">uloggd</h1><h2 style="font-size:20px">${copy.subject}</h2><p style="line-height:1.6">${copy.explanation}</p><p><a href="${escapeHtml(message.url)}" style="display:inline-block;padding:14px 20px;border-radius:10px;background:#5956f5;color:#fff;text-decoration:none">${copy.action}</a></p></main></body></html>`,
  };
}

export function createResendAuthMailer(
  apiKey: string,
  from: string,
): AuthenticationMailer {
  const resend = new Resend(apiKey);
  return {
    async send(message) {
      const response = await resend.emails.send({
        from,
        to: message.to,
        ...renderAuthEmail(message),
      });
      // Never include the recipient, token URL, provider response or API key in logs/errors.
      if (response.error)
        throw new Error("Authentication email delivery failed");
    },
  };
}
