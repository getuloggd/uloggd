import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A line of an account's own record, as its owner reads it.
 *
 * `profile_infractions` stores what kind of entry it is in Portuguese
 * ("Aviso", "Suspensão", "Banimento permanente"), written by the database
 * function that moderates, and the moderator's sentence beside it. The kind is
 * a fixed set, so it is translated here; the sentence is whatever the
 * moderator wrote and is shown as written.
 */
export type InfractionEntry = {
  id: string;
  /** The kind, as stored. */
  reason: string;
  /** The moderator's sentence, if there was one. */
  details: string | null;
  expires_at: string | null;
  created_at: string;
};

export function infractionKindLabel(reason: string, lang: UiLang) {
  switch (reason.trim().toLocaleLowerCase("pt-BR")) {
    case "aviso":
      return tri(lang, "Aviso", "Warning", "Aviso");
    case "suspensão":
      return tri(lang, "Suspensão", "Suspension", "Suspensión");
    case "banimento permanente":
      return tri(
        lang,
        "Suspensão permanente",
        "Permanent suspension",
        "Suspensión permanente",
      );
    default:
      return reason;
  }
}

/** Whether an entry is a warning rather than a suspension. */
export function infractionIsWarning(reason: string) {
  return reason.trim().toLocaleLowerCase("pt-BR") === "aviso";
}

/**
 * The sentence the database writes when staff remove something without
 * saying why. It is stored in Portuguese, and an English or Spanish reader
 * was shown it verbatim, as though it were the moderator's own words.
 */
export const REMOVAL_FALLBACK_PT =
  "Removido por violar as regras da comunidade.";

/** A moderation reason as the reader should see it, the stored fallback translated. */
export function moderationReasonText(text: string | null, lang: UiLang) {
  const clean = text?.trim() ?? "";
  if (!clean) return null;
  if (clean === REMOVAL_FALLBACK_PT)
    return tri(
      lang,
      REMOVAL_FALLBACK_PT,
      "Removed for breaking the community guidelines.",
      "Eliminado por incumplir las normas de la comunidad.",
    );
  return clean;
}
