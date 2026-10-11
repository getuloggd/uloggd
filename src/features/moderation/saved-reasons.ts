import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Reasons staff write often enough to keep at hand.
 *
 * Typing a reason for every action is slow on a phone, and the same offence
 * written five ways makes the audit log and the notices people receive read
 * like five different rules. A chip fills the field and the moderator can
 * still edit it: these are a start, not a menu that replaces the sentence.
 *
 * Each one names a rule from the community guidelines on /safety, so the
 * person reading the notice can find the rule it points at.
 */

export type SavedReasonKind = "WARN" | "BAN" | "UNBAN" | "REMOVAL" | "SPOILER";

export function savedReasons(kind: SavedReasonKind, lang: UiLang): string[] {
  switch (kind) {
    case "WARN":
      return [
        tri(
          lang,
          "Spoiler publicado sem a marcação de spoiler.",
          "Spoiler posted without the spoiler mark.",
          "Spoiler publicado sin la marca de spoiler.",
        ),
        tri(
          lang,
          "Ataques pessoais ou assédio contra outra pessoa.",
          "Personal attacks or harassment against someone.",
          "Ataques personales o acoso contra otra persona.",
        ),
        tri(
          lang,
          "Spam ou divulgação repetida.",
          "Spam or repeated self-promotion.",
          "Spam o promoción repetida.",
        ),
        tri(
          lang,
          "Discurso de ódio contra um grupo de pessoas.",
          "Hate speech against a group of people.",
          "Discurso de odio contra un grupo de personas.",
        ),
      ];
    case "BAN":
      return [
        tri(
          lang,
          "Assédio repetido depois de um aviso.",
          "Repeated harassment after a warning.",
          "Acoso repetido después de un aviso.",
        ),
        tri(lang, "Spam em massa.", "Mass spam.", "Spam masivo."),
        tri(lang, "Discurso de ódio.", "Hate speech.", "Discurso de odio."),
        tri(
          lang,
          "Conta se passando por outra pessoa.",
          "Account impersonating someone else.",
          "Cuenta que se hace pasar por otra persona.",
        ),
      ];
    case "UNBAN":
      return [
        tri(
          lang,
          "Contestação aceita.",
          "Appeal accepted.",
          "Apelación aceptada.",
        ),
        tri(
          lang,
          "Suspensão aplicada por engano.",
          "Suspension applied by mistake.",
          "Suspensión aplicada por error.",
        ),
      ];
    case "REMOVAL":
      return [
        tri(
          lang,
          "Spoiler sem a marcação de spoiler.",
          "Spoiler without the spoiler mark.",
          "Spoiler sin la marca de spoiler.",
        ),
        tri(
          lang,
          "Assédio ou ataque pessoal.",
          "Harassment or a personal attack.",
          "Acoso o ataque personal.",
        ),
        tri(
          lang,
          "Spam ou divulgação.",
          "Spam or self-promotion.",
          "Spam o promoción.",
        ),
        tri(
          lang,
          "Expõe dados pessoais de alguém.",
          "Exposes someone's personal information.",
          "Expone datos personales de alguien.",
        ),
        tri(lang, "Conteúdo sexual.", "Sexual content.", "Contenido sexual."),
      ];
    case "SPOILER":
      return [
        tri(
          lang,
          "Revela o final ou uma virada da história sem aviso.",
          "Reveals the ending or a plot twist without warning.",
          "Revela el final o un giro de la historia sin aviso.",
        ),
        tri(
          lang,
          "Mostra conteúdo de fim de jogo sem aviso.",
          "Shows late-game content without warning.",
          "Muestra contenido del final del juego sin aviso.",
        ),
      ];
  }
}
