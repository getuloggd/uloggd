import type { ComponentType } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  BadgeAlert,
  BookOpen,
  CircleHelp,
  EyeOff,
  HeartCrack,
  Lock,
  Megaphone,
  MessageSquareWarning,
  ShieldAlert,
  Swords,
  UserRoundX,
  UserX,
} from "lucide-react";

/**
 * One icon per report reason code, shared by every report menu so a reason
 * reads the same whether it is flagged on a list, a screenshot, or a comment.
 * Unknown codes fall back to the neutral "other" icon.
 */
const REASON_ICON: Record<string, ComponentType<{ size?: number }>> = {
  IMPERSONATION: UserRoundX,
  HARASSMENT: UserX,
  HATE_SPEECH: MessageSquareWarning,
  SEXUAL_CONTENT: EyeOff,
  SPAM: Megaphone,
  CHILD_SAFETY: ShieldAlert,
  SELF_HARM: HeartCrack,
  VIOLENCE: Swords,
  PRIVACY: Lock,
  SPOILER: BookOpen,
  SCAM: BadgeAlert,
  OTHER: CircleHelp,
};

export function reportReasonIcon(reason: string): ComponentType<{
  size?: number;
}> {
  return REASON_ICON[reason] ?? CircleHelp;
}

/**
 * What each reason is called.
 *
 * The icons were shared from the start and the words were not: four report
 * menus and the moderation console each wrote the eight labels out, and they
 * had already drifted: the same `IMPERSONATION` read "Falsa identidade" on a
 * profile and "Falsidade ideológica" in the console, which is one code and two
 * accusations.
 */
export function reportReasonLabel(value: string, lang: UiLang) {
  switch (value) {
    case "HARASSMENT":
      return tri(lang, "Assédio", "Harassment", "Acoso");
    case "HATE_SPEECH":
      return tri(lang, "Discurso de ódio", "Hate speech", "Discurso de odio");
    case "SPAM":
      return "Spam";
    case "IMPERSONATION":
      return tri(lang, "Falsidade ideológica", "Impersonation", "Suplantación");
    case "SEXUAL_CONTENT":
      return tri(lang, "Conteúdo sexual", "Sexual content", "Contenido sexual");
    case "CHILD_SAFETY":
      return tri(
        lang,
        "Segurança infantil",
        "Child safety",
        "Seguridad infantil",
      );
    case "SELF_HARM":
      return tri(lang, "Automutilação", "Self-harm", "Autolesión");
    case "VIOLENCE":
      return tri(lang, "Violência", "Violence", "Violencia");
    case "PRIVACY":
      return uiText(lang).privacy;
    case "SPOILER":
      return tri(
        lang,
        "Spoiler sem aviso",
        "Unmarked spoiler",
        "Spoiler sin aviso",
      );
    case "SCAM":
      return tri(
        lang,
        "Golpe ou phishing",
        "Scam or phishing",
        "Estafa o phishing",
      );
    case "OTHER":
      return uiText(lang).other;
    default:
      return value;
  }
}

/** The codes a surface offers, each with its word and its mark. */
export function reportReasonOptions(codes: readonly string[], lang: UiLang) {
  return codes.map((code) => ({
    value: code,
    label: reportReasonLabel(code, lang),
    Icon: reportReasonIcon(code),
  }));
}

/**
 * The reasons the site's own posts, comments and accounts can be reported
 * for, in the order the console lists them: every value of the database's
 * `ReportReason` but SCAM, which phase 1 accepts only about an Arcade game.
 * Each has a rule of its own in the community guidelines.
 */
export const REPORT_REASONS = [
  "CHILD_SAFETY",
  "SELF_HARM",
  "VIOLENCE",
  "HARASSMENT",
  "HATE_SPEECH",
  "SEXUAL_CONTENT",
  "IMPERSONATION",
  "PRIVACY",
  "SPOILER",
  "SPAM",
  "OTHER",
] as const;

export type ReportReason = (typeof REPORT_REASONS)[number];

/**
 * Every value of the database's `ReportReason`, in the order the console
 * lists them, for its reason filter: a scam waits right after what cannot
 * wait, as the queue weighs it.
 */
export const MODERATION_REPORT_REASONS = [
  "CHILD_SAFETY",
  "SELF_HARM",
  "VIOLENCE",
  "SCAM",
  "HARASSMENT",
  "HATE_SPEECH",
  "SEXUAL_CONTENT",
  "IMPERSONATION",
  "PRIVACY",
  "SPOILER",
  "SPAM",
  "OTHER",
] as const satisfies readonly (ReportReason | "SCAM")[];

export type ModerationReportReason = (typeof MODERATION_REPORT_REASONS)[number];

/**
 * What a player can say about an Arcade game, most likely first: a game is
 * a live site, so a scam (a fake sign-in, an instruction to run a command, a
 * download) is the first thing to name. Impersonation is here because a game
 * can pass itself off as a brand or as uloggd; a spoiler is not, since a
 * game is not a post about one.
 */
export const ARCADE_REPORT_REASONS = [
  "SCAM",
  "SEXUAL_CONTENT",
  "VIOLENCE",
  "CHILD_SAFETY",
  "SELF_HARM",
  "HATE_SPEECH",
  "HARASSMENT",
  "IMPERSONATION",
  "PRIVACY",
  "SPAM",
  "OTHER",
] as const satisfies readonly ModerationReportReason[];

/**
 * The reasons that cannot wait. The queue puts them above everything else,
 * whatever the sort, and the console covers the images reported for them.
 */
export const CRITICAL_REPORT_REASONS: readonly string[] = [
  "CHILD_SAFETY",
  "SELF_HARM",
  "VIOLENCE",
];

/** What can be reported, by the words the reports API uses. */
export const REPORT_KINDS = [
  "PROFILE",
  "REVIEW",
  "DIARY",
  "LIST",
  "SCREENSHOT",
  "PROFILE_COMMENT",
  "CONTENT_COMMENT",
] as const;

export type ReportKind = (typeof REPORT_KINDS)[number];

/** An Arcade game, reported from the player bar or its store page (`on: "ARCADE_APP"`). */
export const ARCADE_REPORT_KIND = "ARCADE_APP";

/** Everything the reports API takes in `on`. */
export type ReportSubjectKind = ReportKind | typeof ARCADE_REPORT_KIND;

const WRITTEN = [
  "SPOILER",
  "HARASSMENT",
  "HATE_SPEECH",
  "SPAM",
  "SEXUAL_CONTENT",
  "VIOLENCE",
  "SELF_HARM",
  "CHILD_SAFETY",
  "PRIVACY",
  "OTHER",
] as const;

/**
 * Which reasons fit which kind of thing, most likely first.
 *
 * In one place since every surface used to choose its own four or five, and
 * a screenshot could not be reported for child safety or violence while a
 * comment could: an image showing either arrived as "Conteúdo sexual" or
 * "Outro" and was never sorted as critical. A spoiler is something a post or
 * a comment contains, never an account, and the database refuses a SPOILER
 * report about a profile, so it is not offered there.
 */
const REASONS_BY_KIND: Record<ReportKind, readonly ReportReason[]> = {
  PROFILE: [
    "IMPERSONATION",
    "HARASSMENT",
    "HATE_SPEECH",
    "SPAM",
    "SEXUAL_CONTENT",
    "VIOLENCE",
    "SELF_HARM",
    "CHILD_SAFETY",
    "PRIVACY",
    "OTHER",
  ],
  REVIEW: WRITTEN,
  DIARY: WRITTEN,
  LIST: WRITTEN,
  // What an image shows comes first: that is what a picture is reported for.
  SCREENSHOT: [
    "SEXUAL_CONTENT",
    "VIOLENCE",
    "CHILD_SAFETY",
    "SELF_HARM",
    "SPOILER",
    "HARASSMENT",
    "HATE_SPEECH",
    "PRIVACY",
    "SPAM",
    "OTHER",
  ],
  PROFILE_COMMENT: [
    "HARASSMENT",
    "HATE_SPEECH",
    "SPAM",
    "SPOILER",
    "SEXUAL_CONTENT",
    "VIOLENCE",
    "SELF_HARM",
    "CHILD_SAFETY",
    "PRIVACY",
    "OTHER",
  ],
  CONTENT_COMMENT: [
    "HARASSMENT",
    "HATE_SPEECH",
    "SPAM",
    "SPOILER",
    "SEXUAL_CONTENT",
    "VIOLENCE",
    "SELF_HARM",
    "CHILD_SAFETY",
    "PRIVACY",
    "OTHER",
  ],
};

export function reportReasonsFor(kind: ReportKind): readonly ReportReason[];
export function reportReasonsFor(
  kind: ReportSubjectKind,
): readonly ModerationReportReason[];
export function reportReasonsFor(
  kind: ReportSubjectKind,
): readonly ModerationReportReason[] {
  return kind === ARCADE_REPORT_KIND
    ? ARCADE_REPORT_REASONS
    : REASONS_BY_KIND[kind];
}

/** One limit for every report, the one the API stores. */
export const REPORT_DETAILS_MAX = 1000;

/**
 * "Outro" says nothing on its own. A report filed as OTHER without a word
 * reached the queue as "Denúncia sem conteúdo anexado", which nobody can act
 * on, so that one reason asks for a sentence.
 */
export const REPORT_OTHER_MIN = 10;

export function reportDetailsProblem(
  reason: string | null,
  details: string,
): "reason" | "required" | "too_long" | null {
  if (!reason) return "reason";
  const length = details.trim().length;
  if (length > REPORT_DETAILS_MAX) return "too_long";
  if (reason === "OTHER" && length < REPORT_OTHER_MIN) return "required";
  return null;
}
