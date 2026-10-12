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
 *
 * When the action comes from a case, the case's own reasons come first: a
 * removal of a violent screenshot used to offer "Spoiler sem a marcação de
 * spoiler." as its first suggestion, the same list for every kind of report.
 * A spoiler sentence is offered only when somebody reported a spoiler.
 */

export type SavedReasonKind = "WARN" | "BAN" | "UNBAN" | "REMOVAL" | "SPOILER";

/** The sentence a removal, a warning or a ban gives for each report reason. */
function forReason(
  kind: "WARN" | "BAN" | "REMOVAL",
  reason: string,
  lang: UiLang,
): string | null {
  switch (reason) {
    case "SPOILER":
      return kind === "WARN"
        ? tri(
            lang,
            "Spoiler publicado sem a marcação de spoiler.",
            "Spoiler posted without the spoiler mark.",
            "Spoiler publicado sin la marca de spoiler.",
          )
        : kind === "REMOVAL"
          ? tri(
              lang,
              "Spoiler sem a marcação de spoiler.",
              "Spoiler without the spoiler mark.",
              "Spoiler sin la marca de spoiler.",
            )
          : null;
    case "HARASSMENT":
      return kind === "BAN"
        ? tri(
            lang,
            "Assédio repetido depois de um aviso.",
            "Repeated harassment after a warning.",
            "Acoso repetido después de un aviso.",
          )
        : kind === "WARN"
          ? tri(
              lang,
              "Ataques pessoais ou assédio contra outra pessoa.",
              "Personal attacks or harassment against someone.",
              "Ataques personales o acoso contra otra persona.",
            )
          : tri(
              lang,
              "Assédio ou ataque pessoal.",
              "Harassment or a personal attack.",
              "Acoso o ataque personal.",
            );
    case "HATE_SPEECH":
      return kind === "WARN"
        ? tri(
            lang,
            "Discurso de ódio contra um grupo de pessoas.",
            "Hate speech against a group of people.",
            "Discurso de odio contra un grupo de personas.",
          )
        : tri(lang, "Discurso de ódio.", "Hate speech.", "Discurso de odio.");
    case "SPAM":
      return kind === "BAN"
        ? tri(lang, "Spam em massa.", "Mass spam.", "Spam masivo.")
        : kind === "WARN"
          ? tri(
              lang,
              "Spam ou divulgação repetida.",
              "Spam or repeated self-promotion.",
              "Spam o promoción repetida.",
            )
          : tri(
              lang,
              "Spam ou divulgação.",
              "Spam or self-promotion.",
              "Spam o promoción.",
            );
    case "PRIVACY":
      return tri(
        lang,
        "Expõe dados pessoais de alguém.",
        "Exposes someone's personal information.",
        "Expone datos personales de alguien.",
      );
    case "SEXUAL_CONTENT":
      return tri(
        lang,
        "Conteúdo sexual.",
        "Sexual content.",
        "Contenido sexual.",
      );
    case "VIOLENCE":
      return tri(
        lang,
        "Violência explícita ou ameaça.",
        "Graphic violence or a threat.",
        "Violencia explícita o amenaza.",
      );
    case "SELF_HARM":
      return kind === "REMOVAL"
        ? tri(
            lang,
            "Conteúdo sobre automutilação que não pode ficar público.",
            "Self-harm content that cannot stay public.",
            "Contenido sobre autolesión que no puede quedar público.",
          )
        : null;
    case "CHILD_SAFETY":
      return tri(
        lang,
        "Coloca a segurança de crianças em risco.",
        "Puts children's safety at risk.",
        "Pone en riesgo la seguridad de menores.",
      );
    case "IMPERSONATION":
      return kind === "REMOVAL"
        ? null
        : tri(
            lang,
            "Conta se passando por outra pessoa.",
            "Account impersonating someone else.",
            "Cuenta que se hace pasar por otra persona.",
          );
    default:
      return null;
  }
}

/** The usual suggestions, in the order they were always offered. */
const USUAL: Record<"WARN" | "BAN" | "REMOVAL", readonly string[]> = {
  WARN: ["SPOILER", "HARASSMENT", "SPAM", "HATE_SPEECH"],
  BAN: ["HARASSMENT", "SPAM", "HATE_SPEECH", "IMPERSONATION"],
  REMOVAL: ["SPOILER", "HARASSMENT", "SPAM", "PRIVACY", "SEXUAL_CONTENT"],
};

/** At most this many chips: a wall of them is a form, not a shortcut. */
const MOST = 5;

export function savedReasons(
  kind: SavedReasonKind,
  lang: UiLang,
  /** The case's report reasons, worst first, when the action comes from one. */
  reasons: readonly string[] = [],
): string[] {
  switch (kind) {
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
    default: {
      // From a case, its reasons first, and the usual spoiler sentence only
      // when a spoiler is what was reported.
      const fromCase = reasons.length > 0;
      const order = [
        ...reasons,
        ...USUAL[kind].filter(
          (reason) =>
            !(fromCase && reason === "SPOILER" && !reasons.includes("SPOILER")),
        ),
      ];
      const chips: string[] = [];
      for (const reason of order) {
        const sentence = forReason(kind, reason, lang);
        if (sentence && !chips.includes(sentence)) chips.push(sentence);
        if (chips.length === MOST) break;
      }
      return chips;
    }
  }
}
