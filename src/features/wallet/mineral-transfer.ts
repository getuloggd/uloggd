import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { MineralHolding, MineralKind } from "@/features/wallet/minerals";

/**
 * Sending minerals, as the dialog and `/api/v1/minerals/transfers` agree on
 * it. The rules themselves live in the database (migration 0146,
 * `docs/architecture/minerals.md`): it answers every refusal with one of
 * the reasons below as `error.reason`, and `GET .../allowance` tells the
 * dialog the ceilings before it asks. Nothing here is a control; it is what
 * lets the interface say which rule was hit in words.
 */

export const TRANSFER_REASONS = [
  "authentication_required",
  "account_suspended",
  "email_unverified",
  "account_too_new",
  "cannot_send_to_self",
  "recipient_not_found",
  "blocked",
  "recipient_unavailable",
  "invalid_items",
  "too_many_minerals",
  "insufficient_balance",
  "invalid_note",
  "note_links",
  "invalid_request_key",
  "request_key_reused",
  "confirmation_required",
  "transfer_limit",
  "daily_limit",
  "pair_limit",
] as const;

export type TransferReason = (typeof TRANSFER_REASONS)[number];

export function isTransferReason(value: unknown): value is TransferReason {
  return (
    typeof value === "string" &&
    (TRANSFER_REASONS as readonly string[]).includes(value)
  );
}

/** Who receives, as `GET /minerals/transfers/allowance` draws them. */
export type TransferRecipient = {
  id: string;
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  created_at: string;
};

/** What the caller may send to that account right now. */
export type TransferAllowance = {
  /** Why nothing can be sent now, or null. */
  reason: TransferReason | null;
  /** When that reason lifts on its own, if it does. */
  available_at: string | null;
  per_transfer: number;
  /** From this many minerals in one send, or with a ruby, it is confirmed. */
  confirm_from: number;
  day_minerals_left: number;
  day_transfers_left: number;
  pair_minerals_left: number;
  note_max: number;
};

export type TransferPreview = {
  recipient: TransferRecipient;
  allowance: TransferAllowance;
  /** The sender's own balances, read with the allowance. */
  wallet: MineralHolding[];
};

/** What a successful send answers. */
export type TransferReceipt = {
  id: string;
  username: string;
  /** The same request had already been sent: nothing moved twice. */
  replayed: boolean;
};

/** The longest note before the allowance has said, as the database keeps it. */
export const TRANSFER_NOTE_MAX = 140;

/**
 * The most of one mineral the steppers offer: what the sender holds, within
 * one send's ceiling, the day's and this recipient's, less what the other
 * minerals already take of them.
 */
export function stepperCeiling(
  held: number,
  chosenElsewhere: number,
  allowance: Pick<
    TransferAllowance,
    "per_transfer" | "day_minerals_left" | "pair_minerals_left"
  > | null,
) {
  if (!allowance) return Math.max(0, held);
  const room =
    Math.min(
      allowance.per_transfer,
      allowance.day_minerals_left,
      allowance.pair_minerals_left,
    ) - chosenElsewhere;
  return Math.max(0, Math.min(held, room));
}

/** Whether the send will ask the owner to prove it is them. */
export function needsConfirmation(
  items: Partial<Record<MineralKind, number>>,
  confirmFrom: number,
) {
  const total = Object.values(items).reduce(
    (sum, value) => sum + (value ?? 0),
    0,
  );
  return total >= confirmFrom || (items.RUBY ?? 0) > 0;
}

/**
 * The note as the database will keep it: one line, spaces collapsed, trimmed.
 * Shown on the review exactly as the recipient will read it.
 */
export function cleanTransferNote(note: string) {
  return note.replace(/\s+/g, " ").trim();
}

/**
 * Whether the note holds a link, as the database decides it
 * (`public.transfer_minerals`): an address with a scheme, one starting with
 * www, or a name with one of the endings spam uses. Said before sending so the
 * field can explain, rather than the send failing.
 */
const LINK =
  /(https?:\/\/|www\.|[\p{L}\p{N}-]+\.(com|net|org|io|gg|me|ly|br|xyz|app|dev|link|site|shop|online|store|ru|tk|co|info|biz|top|click|gift)(?![\p{L}\p{N}_]))/iu;
export function noteHasLink(note: string) {
  return LINK.test(note);
}

/** A whole number of minutes, hours or days, in words, for a wait. */
function waitWords(seconds: number, lang: UiLang) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60)
    return tri(
      lang,
      `${minutes} ${minutes === 1 ? "minuto" : "minutos"}`,
      `${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
      `${minutes} ${minutes === 1 ? "minuto" : "minutos"}`,
    );
  const hours = Math.ceil(minutes / 60);
  return tri(
    lang,
    `${hours} ${hours === 1 ? "hora" : "horas"}`,
    `${hours} ${hours === 1 ? "hour" : "hours"}`,
    `${hours} ${hours === 1 ? "hora" : "horas"}`,
  );
}

/**
 * Why a send cannot happen, in the reader's language. `extra` is what came
 * with the refusal: the mineral that ran short, the wait, the date an account
 * becomes old enough.
 */
export function transferRefusalText(
  reason: TransferReason,
  lang: UiLang,
  extra: {
    mineralName?: string | null;
    retryAfter?: number | null;
    availableAt?: string | null;
    limit?: number | null;
  } = {},
) {
  const when = extra.availableAt
    ? new Date(extra.availableAt).toLocaleDateString(lang, {
        day: "numeric",
        month: "long",
      })
    : null;
  const wait =
    typeof extra.retryAfter === "number" && extra.retryAfter > 0
      ? waitWords(extra.retryAfter, lang)
      : null;
  switch (reason) {
    case "authentication_required":
      return tri(
        lang,
        "Entre na sua conta para enviar minérios.",
        "Sign in to send minerals.",
        "Inicia sesión para enviar minerales.",
      );
    case "account_suspended":
      return tri(
        lang,
        "Uma conta suspensa não pode enviar minérios.",
        "A suspended account cannot send minerals.",
        "Una cuenta suspendida no puede enviar minerales.",
      );
    case "email_unverified":
      return tri(
        lang,
        "Confirme o e-mail da sua conta para enviar minérios.",
        "Confirm your account's email to send minerals.",
        "Confirma el correo de tu cuenta para enviar minerales.",
      );
    case "account_too_new":
      return when
        ? tri(
            lang,
            `Contas novas enviam minérios depois da primeira semana. A sua poderá enviar a partir de ${when}.`,
            `New accounts can send minerals after their first week. Yours can from ${when}.`,
            `Las cuentas nuevas envían minerales después de su primera semana. La tuya podrá a partir del ${when}.`,
          )
        : tri(
            lang,
            "Contas novas enviam minérios depois da primeira semana.",
            "New accounts can send minerals after their first week.",
            "Las cuentas nuevas envían minerales después de su primera semana.",
          );
    case "cannot_send_to_self":
      return tri(
        lang,
        "Você não pode enviar minérios para você mesmo.",
        "You cannot send minerals to yourself.",
        "No puedes enviarte minerales a ti mismo.",
      );
    case "recipient_not_found":
      return tri(
        lang,
        "Essa conta não existe mais.",
        "That account no longer exists.",
        "Esa cuenta ya no existe.",
      );
    case "blocked":
      return tri(
        lang,
        "Não dá para enviar minérios entre contas que se bloquearam.",
        "Minerals cannot be sent between accounts where one blocked the other.",
        "No se pueden enviar minerales entre cuentas que se bloquearon.",
      );
    case "recipient_unavailable":
      return tri(
        lang,
        "Essa conta não pode receber minérios de você agora.",
        "This account cannot receive minerals from you right now.",
        "Esta cuenta no puede recibir minerales de ti ahora.",
      );
    case "invalid_items":
      return tri(
        lang,
        "Escolha quantidades inteiras de minérios.",
        "Choose whole amounts of minerals.",
        "Elige cantidades enteras de minerales.",
      );
    case "too_many_minerals":
      return tri(
        lang,
        `Cada envio leva no máximo ${extra.limit ?? 10} minérios.`,
        `Each send carries at most ${extra.limit ?? 10} minerals.`,
        `Cada envío lleva como máximo ${extra.limit ?? 10} minerales.`,
      );
    case "insufficient_balance":
      return extra.mineralName
        ? tri(
            lang,
            `Você não tem ${extra.mineralName} suficiente.`,
            `You do not have enough ${extra.mineralName}.`,
            `No tienes suficiente ${extra.mineralName}.`,
          )
        : tri(
            lang,
            "Você não tem tudo isso.",
            "You do not have all of that.",
            "No tienes todo eso.",
          );
    case "invalid_note":
      return tri(
        lang,
        `O recado tem até ${extra.limit ?? TRANSFER_NOTE_MAX} caracteres, em uma linha.`,
        `The message is up to ${extra.limit ?? TRANSFER_NOTE_MAX} characters, on one line.`,
        `El mensaje tiene hasta ${extra.limit ?? TRANSFER_NOTE_MAX} caracteres, en una línea.`,
      );
    case "note_links":
      return tri(
        lang,
        "O recado não pode ter links.",
        "The message cannot have links.",
        "El mensaje no puede tener enlaces.",
      );
    case "invalid_request_key":
    case "request_key_reused":
      return tri(
        lang,
        "Esse envio mudou enquanto era enviado. Revise e confirme de novo.",
        "This send changed while it was being sent. Review it and confirm again.",
        "Este envío cambió mientras se enviaba. Revísalo y confirma de nuevo.",
      );
    case "confirmation_required":
      return tri(
        lang,
        "Envios grandes pedem que você confirme que é você.",
        "Large sends ask you to confirm it is you.",
        "Los envíos grandes piden que confirmes que eres tú.",
      );
    case "transfer_limit":
      return wait
        ? tri(
            lang,
            `Você chegou ao limite de envios do dia. Tente de novo em ${wait}.`,
            `You reached today's limit of sends. Try again in ${wait}.`,
            `Llegaste al límite de envíos del día. Inténtalo de nuevo en ${wait}.`,
          )
        : tri(
            lang,
            "Você chegou ao limite de envios do dia.",
            "You reached today's limit of sends.",
            "Llegaste al límite de envíos del día.",
          );
    case "daily_limit":
      return wait
        ? tri(
            lang,
            `Isso passa do limite de minérios enviados em 24 horas. Tente de novo em ${wait}, ou envie menos.`,
            `That goes past the limit of minerals sent in 24 hours. Try again in ${wait}, or send fewer.`,
            `Eso supera el límite de minerales enviados en 24 horas. Inténtalo de nuevo en ${wait}, o envía menos.`,
          )
        : tri(
            lang,
            "Você chegou ao limite de minérios enviados em 24 horas.",
            "You reached the limit of minerals sent in 24 hours.",
            "Llegaste al límite de minerales enviados en 24 horas.",
          );
    case "pair_limit":
      return wait
        ? tri(
            lang,
            `Isso passa do limite de minérios para esta pessoa em 24 horas. Tente de novo em ${wait}, ou envie menos.`,
            `That goes past the limit of minerals to this person in 24 hours. Try again in ${wait}, or send fewer.`,
            `Eso supera el límite de minerales para esta persona en 24 horas. Inténtalo de nuevo en ${wait}, o envía menos.`,
          )
        : tri(
            lang,
            "Você chegou ao limite de minérios para esta pessoa em 24 horas.",
            "You reached the limit of minerals to this person in 24 hours.",
            "Llegaste al límite de minerales para esta persona en 24 horas.",
          );
  }
}
