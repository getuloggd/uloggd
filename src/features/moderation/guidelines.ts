import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Where the community guidelines live, and which rule each report reason and
 * each record points at.
 *
 * The rules are a section of /safety rather than a document of their own:
 * that page already says what moderation does, and the rules are the half of
 * it a reporter or a suspended person needs. Every report dialog, the
 * suspension screen and the infractions card link here, so the anchors are
 * a contract; the ids are in English like the page's other sections, and the
 * same in every language, so a link copied in one language works in another.
 */

export const GUIDELINES_ID = "safety-guidelines";
export const ENFORCEMENT_ID = "safety-enforcement";

const RULE_ANCHOR: Record<string, string> = {
  HARASSMENT: "guideline-respect",
  HATE_SPEECH: "guideline-hate",
  IMPERSONATION: "guideline-identity",
  SEXUAL_CONTENT: "guideline-sexual",
  CHILD_SAFETY: "guideline-children",
  SELF_HARM: "guideline-harm",
  VIOLENCE: "guideline-harm",
  PRIVACY: "guideline-privacy",
  SPOILER: "guideline-spoilers",
  SPAM: "guideline-spam",
};

/** The anchor for a reason's rule, or the guidelines' top for anything else. */
export function guidelineAnchor(reason?: string | null) {
  return (reason && RULE_ANCHOR[reason]) || GUIDELINES_ID;
}

export function guidelinesHref(lang: UiLang, reason?: string | null) {
  return `/${lang}/safety#${guidelineAnchor(reason)}`;
}

export function enforcementHref(lang: UiLang) {
  return `/${lang}/safety#${ENFORCEMENT_ID}`;
}

/** "Diretrizes da comunidade", the link text every surface uses. */
export function guidelinesLabel(lang: UiLang) {
  return tri(
    lang,
    "Diretrizes da comunidade",
    "Community guidelines",
    "Normas de la comunidad",
  );
}
