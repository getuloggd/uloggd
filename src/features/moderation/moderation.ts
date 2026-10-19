import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { ModerationTarget } from "./types";

/** Real values of reports.status. "ALL" is a view, not a status. */
export const MODERATION_REPORT_STATE_VALUES = [
  "OPEN",
  "REVIEWING",
  "RESOLVED",
  "DISMISSED",
] as const;

export const MODERATION_REPORT_STATUSES = [
  ...MODERATION_REPORT_STATE_VALUES,
  "ALL",
] as const;

export type ModerationStatus = (typeof MODERATION_REPORT_STATUSES)[number];

export function isModerationStatus(value: string): value is ModerationStatus {
  return (MODERATION_REPORT_STATUSES as readonly string[]).includes(value);
}

// Small enough that a page of the log reads as a list instead of a wall, and
// everything past the first page is one click away.
export const MODERATION_AUDIT_PAGE_SIZE = 12;

// A case is one row of the list, a few lines tall, so a page holds what a
// screen and a scroll show; the cards it replaced were half a screen each.
export const MODERATION_CASE_PAGE_SIZE = 25;

/**
 * The most reports one bulk decision may carry: a full page of cases, each
 * deciding all of its open reports. A spam wave fills a page or two; anything
 * larger is a job for a query, not a selection, and is refused above this.
 */
export const MODERATION_BULK_LIMIT = 100;

/**
 * The most open reports a warning, a suspension, a removal or a spoiler mark
 * taken from a case may name, which the database resolves with it in the same
 * transaction (`private.resolve_case_reports` refuses more with 22023). A
 * crowd bigger than that has the rest resolved right after, in decisions of
 * `MODERATION_BULK_LIMIT`.
 */
export const MODERATION_CASE_ACTION_LIMIT = 1000;

/**
 * Where the reports an action named stand, in one word, whatever order the
 * database returned them in: OPEN while one is still untaken, REVIEWING
 * while one is taken and none untaken, RESOLVED once none is open (the
 * action closed them, or somebody else had already). Null for none.
 *
 * It took the first row the database returned, in no order: with one of
 * the named reports dismissed by somebody else meanwhile, a sanction that
 * had resolved the rest could read as DISMISSED, and the console left the
 * case's reports past the first hundred open without a word.
 */
export function namedReportsStatus(statuses: readonly string[]) {
  if (!statuses.length) return null;
  if (statuses.includes("OPEN")) return "OPEN";
  if (statuses.includes("REVIEWING")) return "REVIEWING";
  return "RESOLVED";
}

/** 1-based, clamped to what the current result set can actually show. */
export function clampPage(raw: unknown, total: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const parsed = Number.parseInt(typeof raw === "string" ? raw : "", 10);
  if (!Number.isFinite(parsed) || parsed < 1) return { page: 1, pageCount };
  return { page: Math.min(parsed, pageCount), pageCount };
}

/**
 * The moderator's time zone from the cookie the console writes, when it is
 * shaped like a zone name, or null. The cookie is the browser's to write, so
 * it is held to the characters a zone name has and a length. Whether
 * PostgreSQL knows the zone is its own answer (22023 when not, and the
 * overview falls back to UTC): the runtime's own list
 * (`Intl.supportedValuesOf`) leaves out names browsers report, such as
 * Asia/Kolkata, Europe/Kyiv and America/Argentina/Buenos_Aires.
 */
export function moderationTimeZone(raw: string | null | undefined) {
  let zone = "";
  try {
    zone = raw ? decodeURIComponent(raw).trim() : "";
  } catch {
    return null;
  }
  if (!zone || zone.length > 64 || !/^[A-Za-z0-9_+\-/]+$/.test(zone))
    return null;
  return zone;
}

export const MODERATION_BAN_DURATIONS = [
  { value: "1", days: 1 },
  { value: "7", days: 7 },
  { value: "30", days: 30 },
] as const;

export const MODERATION_CONTENT_TYPES = [
  "PROFILE",
  "REVIEW",
  "DIARY",
  "LIST",
  "SCREENSHOT",
  "PROFILE_COMMENT",
  "CONTENT_COMMENT",
  "ARCADE_APP",
] as const;

export type ModerationContentType = (typeof MODERATION_CONTENT_TYPES)[number];

export function isModerationContentType(
  value: string,
): value is ModerationContentType {
  return (MODERATION_CONTENT_TYPES as readonly string[]).includes(value);
}

/**
 * Whether a reported gallery item is a shot or a clip, from what the target
 * stores ('image' or 'video'). A target from a replica on the build before
 * clips has no kind, and every item was a shot then.
 */
export function targetMedia(
  target: Pick<ModerationTarget, "media_kind"> | null | undefined,
): ScreenshotKind {
  return target?.media_kind === "video" ? "clip" : "shot";
}

/**
 * What the report is about, which decides which evidence the card can show.
 * A gallery item is named by its kind when the case says it (`media`), and
 * as the gallery where the label is a kind of case (the queue's filter).
 */
export function reportContentLabel(
  value: string | null,
  lang: UiLang,
  media?: ScreenshotKind,
) {
  const t = uiText(lang);
  switch (value) {
    case "PROFILE_COMMENT":
      return tri(
        lang,
        "Comentário de perfil",
        "Profile comment",
        "Comentario de perfil",
      );
    case "CONTENT_COMMENT":
      return tri(lang, "Comentário", "Comment", "Comentario");
    case "SCREENSHOT":
      return media === "clip" ? t.clip : media === "shot" ? t.shot : t.gallery;
    // These three reached the queue as "LIST", "REVIEW" and "DIARY", the raw
    // enum, in every language.
    case "REVIEW":
      return tri(lang, "Avaliação", "Review", "Reseña");
    case "DIARY":
      return tri(lang, "Sessão", "Session", "Sesión");
    case "LIST":
      return t.list;
    case "ARCADE_APP":
      return tri(lang, "Jogo do Arcade", "Arcade game", "Juego de Arcade");
    case "PROFILE":
    case null:
      return t.profile;
    default:
      return value;
  }
}

/** The staff role, in words. The account card used to print "MODERATOR". */
export function moderationRoleLabel(role: string, lang: UiLang) {
  return role === "ADMIN"
    ? tri(lang, "Administrador", "Admin", "Administrador")
    : tri(lang, "Moderador", "Moderator", "Moderador");
}

/**
 * Who did it, when the account that did it is gone. The audit log outlives
 * the moderator; the name does not, and the log says so rather than leaving
 * a blank where a person was.
 */
export function deletedAccountLabel(lang: UiLang) {
  return tri(lang, "Conta excluída", "Deleted account", "Cuenta eliminada");
}

export function reportStatusLabel(value: string, lang: UiLang) {
  switch (value) {
    case "OPEN":
      return tri(lang, "Aberta", "Open", "Abierta");
    case "REVIEWING":
      return tri(lang, "Em análise", "Reviewing", "En revisión");
    case "RESOLVED":
      return tri(lang, "Resolvida", "Resolved", "Resuelta");
    case "DISMISSED":
      return tri(lang, "Descartada", "Dismissed", "Descartada");
    default:
      return value;
  }
}

/** A line of the audit log, written as something somebody did. */
export function moderationActionLabel(value: string, lang: UiLang) {
  switch (value) {
    case "REPORT_RESOLVED":
      return tri(
        lang,
        "Resolveu uma denúncia",
        "Resolved a report",
        "Resolvió una denuncia",
      );
    case "REPORT_DISMISSED":
      return tri(
        lang,
        "Descartou uma denúncia",
        "Dismissed a report",
        "Descartó una denuncia",
      );
    case "REPORT_REVIEWING":
      return tri(
        lang,
        "Assumiu uma denúncia",
        "Took a report",
        "Asumió una denuncia",
      );
    case "REPORT_RELEASED":
      return tri(
        lang,
        "Devolveu uma denúncia à fila",
        "Released a report",
        "Devolvió una denuncia a la cola",
      );
    case "REPORT_REOPENED":
      return tri(
        lang,
        "Reabriu uma denúncia",
        "Reopened a report",
        "Reabrió una denuncia",
      );
    case "SPOILER_MARKED":
      return tri(
        lang,
        "Marcou como spoiler",
        "Marked as a spoiler",
        "Marcó como spoiler",
      );
    case "SPOILER_UNMARKED":
      return tri(
        lang,
        "Retirou a marca de spoiler",
        "Removed a spoiler mark",
        "Quitó la marca de spoiler",
      );
    case "USER_WARNED":
      return tri(
        lang,
        "Avisou uma conta",
        "Warned an account",
        "Avisó a una cuenta",
      );
    case "USER_BANNED":
      return tri(
        lang,
        "Baniu uma conta",
        "Banned an account",
        "Baneó una cuenta",
      );
    case "USER_UNBANNED":
      return tri(
        lang,
        "Desbaniu uma conta",
        "Unbanned an account",
        "Desbaneó una cuenta",
      );
    case "USER_VERIFIED":
      return tri(
        lang,
        "Verificou uma conta",
        "Verified an account",
        "Verificó una cuenta",
      );
    case "USER_UNVERIFIED":
      return tri(
        lang,
        "Retirou uma verificação",
        "Removed a verification",
        "Quitó una verificación",
      );
    case "USER_ORG_REVOKED":
      return tri(
        lang,
        "Revogou uma organização",
        "Revoked an organization",
        "Revocó una organización",
      );
    case "COMMENT_REMOVED":
      return tri(
        lang,
        "Removeu um comentário",
        "Removed a comment",
        "Eliminó un comentario",
      );
    // The line does not say which kind it was.
    case "SCREENSHOT_REMOVED":
      return tri(
        lang,
        "Removeu um shot ou clip",
        "Removed a shot or clip",
        "Eliminó un shot o clip",
      );
    // The three the post removal writes. They had no case, so the audit log
    // printed the fallback: "review removed", in English, in lower case,
    // between lines of proper Portuguese. Every value the check constraint
    // accepts is named here now, and `assertEveryActionIsNamed` in the tests
    // fails if the constraint grows another.
    case "REVIEW_REMOVED":
      return tri(
        lang,
        "Removeu uma avaliação",
        "Removed a review",
        "Eliminó una reseña",
      );
    case "ENTRY_REMOVED":
      return tri(
        lang,
        "Removeu uma sessão",
        "Removed a session",
        "Eliminó una sesión",
      );
    case "LIST_REMOVED":
      return tri(
        lang,
        "Removeu uma lista",
        "Removed a list",
        "Eliminó una lista",
      );
    case "ARCADE_RELEASE_APPROVED":
      return tri(
        lang,
        "Aprovou um lançamento do Arcade",
        "Approved an Arcade release",
        "Aprobó un lanzamiento de Arcade",
      );
    case "ARCADE_RELEASE_REJECTED":
      return tri(
        lang,
        "Recusou um lançamento do Arcade",
        "Rejected an Arcade release",
        "Rechazó un lanzamiento de Arcade",
      );
    case "ARCADE_LISTING_APPROVED":
      return tri(
        lang,
        "Aprovou uma página da loja do Arcade",
        "Approved an Arcade store page",
        "Aprobó una página de la tienda de Arcade",
      );
    case "ARCADE_LISTING_REJECTED":
      return tri(
        lang,
        "Recusou uma página da loja do Arcade",
        "Rejected an Arcade store page",
        "Rechazó una página de la tienda de Arcade",
      );
    case "ARCADE_REREVIEW_PASSED":
      return tri(
        lang,
        "Aprovou uma re-revisão do Arcade",
        "Passed an Arcade re-review",
        "Aprobó una nueva revisión de Arcade",
      );
    case "ARCADE_REREVIEW_SCHEDULED":
      return tri(
        lang,
        "Agendou uma re-revisão do Arcade",
        "Scheduled an Arcade re-review",
        "Programó una nueva revisión de Arcade",
      );
    case "ARCADE_APP_SUSPENDED":
      return tri(
        lang,
        "Suspendeu um jogo do Arcade",
        "Suspended an Arcade game",
        "Suspendió un juego de Arcade",
      );
    case "ARCADE_APP_RESTORED":
      return tri(
        lang,
        "Restaurou um jogo do Arcade",
        "Restored an Arcade game",
        "Restableció un juego de Arcade",
      );
    case "ARCADE_FLAG_SET":
      return tri(
        lang,
        "Ativou um bloqueio do Arcade",
        "Set an Arcade kill switch",
        "Activó un bloqueo de Arcade",
      );
    case "ARCADE_FLAG_CLEARED":
      return tri(
        lang,
        "Retirou um bloqueio do Arcade",
        "Cleared an Arcade kill switch",
        "Quitó un bloqueo de Arcade",
      );
    case "ARCADE_ACCESS_CHANGED":
      return tri(
        lang,
        "Mudou o acesso ao Arcade",
        "Changed Arcade access",
        "Cambió el acceso a Arcade",
      );
    default:
      return value.replaceAll("_", " ").toLowerCase();
  }
}

/**
 * The same move over several reports at once, as a case's history says it
 * ("Resolveu 130 denúncias"). One report, or an action that is not about
 * reports, reads as `moderationActionLabel`.
 */
export function moderationActionCountLabel(
  value: string,
  count: number,
  lang: UiLang,
) {
  if (count < 2) return moderationActionLabel(value, lang);
  const n = count.toLocaleString(lang);
  switch (value) {
    case "REPORT_RESOLVED":
      return tri(
        lang,
        `Resolveu ${n} denúncias`,
        `Resolved ${n} reports`,
        `Resolvió ${n} denuncias`,
      );
    case "REPORT_DISMISSED":
      return tri(
        lang,
        `Descartou ${n} denúncias`,
        `Dismissed ${n} reports`,
        `Descartó ${n} denuncias`,
      );
    case "REPORT_REVIEWING":
      return tri(
        lang,
        `Assumiu ${n} denúncias`,
        `Took ${n} reports`,
        `Asumió ${n} denuncias`,
      );
    case "REPORT_RELEASED":
      return tri(
        lang,
        `Devolveu ${n} denúncias à fila`,
        `Released ${n} reports`,
        `Devolvió ${n} denuncias a la cola`,
      );
    case "REPORT_REOPENED":
      return tri(
        lang,
        `Reabriu ${n} denúncias`,
        `Reopened ${n} reports`,
        `Reabrió ${n} denuncias`,
      );
    default:
      return moderationActionLabel(value, lang);
  }
}

/**
 * Every action the audit log can hold, for its filter. In the order a
 * moderator thinks of them: reports, then accounts, then content.
 */
export const MODERATION_ACTIONS = [
  "REPORT_REVIEWING",
  "REPORT_RELEASED",
  "REPORT_RESOLVED",
  "REPORT_DISMISSED",
  "REPORT_REOPENED",
  "USER_WARNED",
  "USER_BANNED",
  "USER_UNBANNED",
  "USER_VERIFIED",
  "USER_UNVERIFIED",
  "USER_ORG_REVOKED",
  "COMMENT_REMOVED",
  "SCREENSHOT_REMOVED",
  "REVIEW_REMOVED",
  "ENTRY_REMOVED",
  "LIST_REMOVED",
  "SPOILER_MARKED",
  "SPOILER_UNMARKED",
] as const;

/**
 * What Arcade's staff functions write to the same log (0128): decisions on
 * releases, store pages and re-reviews, a game suspended or restored, the
 * kill switches and access. Kept apart from `MODERATION_ACTIONS`, which is
 * held equal to 0116's constraint; `AUDIT_ACTIONS` is both, for the filter.
 */
export const ARCADE_MODERATION_ACTIONS = [
  "ARCADE_RELEASE_APPROVED",
  "ARCADE_RELEASE_REJECTED",
  "ARCADE_LISTING_APPROVED",
  "ARCADE_LISTING_REJECTED",
  "ARCADE_REREVIEW_PASSED",
  "ARCADE_REREVIEW_SCHEDULED",
  "ARCADE_APP_SUSPENDED",
  "ARCADE_APP_RESTORED",
  "ARCADE_FLAG_SET",
  "ARCADE_FLAG_CLEARED",
  "ARCADE_ACCESS_CHANGED",
] as const;

export const AUDIT_ACTIONS = [
  ...MODERATION_ACTIONS,
  ...ARCADE_MODERATION_ACTIONS,
] as const;

export type ModerationActionType = (typeof AUDIT_ACTIONS)[number];

export function isModerationAction(
  value: string,
): value is ModerationActionType {
  return (AUDIT_ACTIONS as readonly string[]).includes(value);
}
