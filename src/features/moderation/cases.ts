import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { commentPlainText } from "@/features/comments/comment-text";
import { deletedAccountLabel, targetMedia } from "./moderation";
import { reportReasonLabel } from "./report-reasons";
import {
  showsOpenWork,
  type QueueDecision,
  type QueueState,
} from "./queue-filters";
import type {
  BulkOutcome,
  CaseAuthorRecord,
  CaseHistoryLine,
  CasePriority,
  CaseReason,
  CaseReport,
  ModerationAccountRecord,
  ModerationCase,
  ModerationParty,
  ModerationTarget,
  Removal,
  ReporterStats,
} from "./types";

/**
 * The rules of a case, for the console to draw and act on.
 *
 * A plain module, so the list, the case, the bulk bar and the tests read the
 * same answers: what a case is called, how urgent it is, how long it has
 * waited, which of its reports a decision touches, and what this session
 * decided before the server says it back.
 */

type ReportStatus = QueueDecision["status"];

/** Whether a status (a report's or a case's) is work still to do. */
export function isOpenStatus(status: string | null | undefined) {
  return status === "OPEN" || status === "REVIEWING";
}

// --- priority ---------------------------------------------------------------

export const PRIORITY_LEVELS: readonly CasePriority[] = [
  "critical",
  "high",
  "normal",
  "low",
];

/** The level as the database sent it, or normal for anything it did not. */
export function priorityLevel(value: unknown): CasePriority {
  return PRIORITY_LEVELS.includes(value as CasePriority)
    ? (value as CasePriority)
    : "normal";
}

export function priorityLabel(level: CasePriority, lang: UiLang) {
  switch (level) {
    case "critical":
      return tri(lang, "Crítica", "Critical", "Crítica");
    case "high":
      return tri(lang, "Alta", "High", "Alta");
    case "low":
      return tri(lang, "Baixa", "Low", "Baja");
    default:
      return tri(lang, "Normal", "Normal", "Normal");
  }
}

/** "Prioridade alta", for a mark that is otherwise only a shape. */
export function priorityPhrase(level: CasePriority, lang: UiLang) {
  const word = priorityLabel(level, lang);
  return tri(
    lang,
    `Prioridade ${word.toLocaleLowerCase("pt-BR")}`,
    `${word} priority`,
    `Prioridad ${word.toLocaleLowerCase("es")}`,
  );
}

// --- reasons ----------------------------------------------------------------

/**
 * The worst reason and how many others: "Assédio +2". The database sends
 * them worst first, so the first is what the case is mostly about.
 */
export function reasonSummary(reasons: readonly CaseReason[], lang: UiLang) {
  const top = reasons[0]?.reason ?? null;
  const more = Math.max(0, reasons.length - 1);
  return {
    top,
    more,
    label: top ? reportReasonLabel(top, lang) : uiText(lang).other,
  };
}

/** Whether any report of the case names this reason. */
export function hasReason(reasons: readonly CaseReason[], reason: string) {
  return reasons.some((one) => one.reason === reason);
}

// --- time -------------------------------------------------------------------

/** After this long without a decision, a case's age is drawn as overdue. */
export const OVERDUE_MS = 24 * 60 * 60 * 1000;

export function isOverdue(from: string, now: number) {
  const at = Date.parse(from);
  return Number.isFinite(at) && now - at > OVERDUE_MS;
}

/**
 * How long, in the fewest characters a column can hold: "12 min", "3 h",
 * "4 d", "2 sem". The list's age column is read down a page, where "há 4
 * semanas 3 dias" was a sentence per row.
 */
export function shortDuration(seconds: number, lang: UiLang) {
  const s = Math.max(0, seconds);
  if (s < 60) return tri(lang, "agora", "now", "ahora");
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h`;
  const days = Math.floor(s / 86_400);
  if (days < 14) return `${days} d`;
  const weeks = Math.floor(days / 7);
  if (days < 61)
    return tri(lang, `${weeks} sem`, `${weeks} wk`, `${weeks} sem`);
  const months = Math.floor(days / 30.44);
  return tri(
    lang,
    `${months} ${months === 1 ? "mês" : "meses"}`,
    `${months} mo`,
    `${months} ${months === 1 ? "mes" : "meses"}`,
  );
}

/** How long ago, in the same short form. */
export function shortAge(from: string, now: number, lang: UiLang) {
  const at = Date.parse(from);
  return shortDuration(Number.isFinite(at) ? (now - at) / 1000 : 0, lang);
}

// --- what a case is about ---------------------------------------------------

function gameName(ref: {
  game_name?: string | null;
  game_slug?: string | null;
}) {
  return ref.game_name || (ref.game_slug ? slugTitle(ref.game_slug) : null);
}

/** The first line of a text, cut to a length a title can carry. */
function firstLine(text: string | null | undefined, max = 90) {
  const line = (text ?? "").trim().split(/\r?\n/)[0]?.trim() ?? "";
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/**
 * What the case is about, as its title: "Avaliação de Hades", "Lista
 * “Favoritos”", the comment's own words, the account's name. The cards said
 * the reason first and the thing last; a list of cases reads by the thing.
 */
export function caseTitle(
  item: Pick<ModerationCase, "content_type" | "target" | "author">,
  lang: UiLang,
) {
  const t = uiText(lang);
  const target: ModerationTarget = item.target ?? {
    kind: item.content_type ?? "PROFILE",
    id: null,
    exists: false,
  };
  const kind = item.content_type ?? "PROFILE";
  const game = gameName(target);
  switch (kind) {
    case "PROFILE": {
      const name =
        target.title ||
        (target.username ? `@${target.username}` : null) ||
        item.author?.display_name ||
        (item.author?.username ? `@${item.author.username}` : null);
      return name || deletedAccountLabel(lang);
    }
    case "REVIEW":
      return game
        ? tri(
            lang,
            `Avaliação de ${game}`,
            `Review of ${game}`,
            `Reseña de ${game}`,
          )
        : tri(lang, "Avaliação", "Review", "Reseña");
    case "DIARY":
      return game
        ? tri(
            lang,
            `Sessão de ${game}`,
            `Session of ${game}`,
            `Sesión de ${game}`,
          )
        : tri(lang, "Sessão", "Session", "Sesión");
    case "LIST":
      return target.title
        ? tri(
            lang,
            `Lista “${firstLine(target.title, 70)}”`,
            `List “${firstLine(target.title, 70)}”`,
            `Lista “${firstLine(target.title, 70)}”`,
          )
        : t.list;
    case "SCREENSHOT":
      return targetMedia(target) === "clip"
        ? game
          ? tri(lang, `Clip de ${game}`, `Clip of ${game}`, `Clip de ${game}`)
          : t.clip
        : game
          ? tri(lang, `Shot de ${game}`, `Shot of ${game}`, `Shot de ${game}`)
          : t.shot;
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT": {
      // Its first line, in words as the thread reads them rather than its
      // Markdown; a bold or code the line's end leaves open ends it.
      const text = (target.excerpt ?? "").trim();
      const line = text.split(/\r?\n/)[0] ?? "";
      const words = firstLine(
        commentPlainText(
          line,
          line.length < text.length ? Array.from(line).length : undefined,
        ),
      );
      return words
        ? `“${words}”`
        : tri(lang, "Comentário", "Comment", "Comentario");
    }
    // The approved name, which is what players saw; the developer's draft
    // never reaches a case.
    case "ARCADE_APP": {
      const name = firstLine(target.title, 70) || target.slug;
      return name
        ? tri(
            lang,
            `Jogo “${name}” no Arcade`,
            `Arcade game “${name}”`,
            `Juego “${name}” en Arcade`,
          )
        : tri(lang, "Jogo do Arcade", "Arcade game", "Juego de Arcade");
    }
    default:
      return kind;
  }
}

/** The state of a case, in words: who has it, or how it ended. */
export function caseStatusLabel(
  item: Pick<ModerationCase, "status" | "claimed_by" | "claimed_by_me">,
  lang: UiLang,
) {
  if (item.status === "RESOLVED")
    return tri(lang, "Resolvido", "Resolved", "Resuelto");
  if (item.status === "DISMISSED")
    return tri(lang, "Descartado", "Dismissed", "Descartado");
  if (item.claimed_by_me)
    return tri(
      lang,
      "Em análise com você",
      "Yours to review",
      "En revisión contigo",
    );
  if (item.claimed_by)
    return tri(lang, "Em análise", "Under review", "En revisión");
  return tri(lang, "Aberto", "Open", "Abierto");
}

// --- who --------------------------------------------------------------------

/** "@ana", or the words for an account that is gone. */
export function partyHandle(party: ModerationParty, lang: UiLang) {
  return party?.username ? `@${party.username}` : deletedAccountLabel(lang);
}

/** The name somebody goes by, and their handle when that is not it. */
export function partyName(party: ModerationParty, lang: UiLang) {
  if (!party) return deletedAccountLabel(lang);
  return party.display_name || partyHandle(party, lang);
}

/**
 * "12 denúncias · 9 procedentes · 2 descartadas": how often a reporter has
 * been right before, the weight their word carries. Null when the database
 * sent nothing to judge by.
 */
export function reporterRecord(stats: ReporterStats | null, lang: UiLang) {
  if (!stats) return null;
  const filed = stats.filed.toLocaleString(lang);
  const upheld = stats.resolved.toLocaleString(lang);
  const dismissed = stats.dismissed.toLocaleString(lang);
  return tri(
    lang,
    `${filed} ${stats.filed === 1 ? "denúncia" : "denúncias"} · ${upheld} ${stats.resolved === 1 ? "procedente" : "procedentes"} · ${dismissed} ${stats.dismissed === 1 ? "descartada" : "descartadas"}`,
    `${filed} ${stats.filed === 1 ? "report" : "reports"} · ${upheld} upheld · ${dismissed} dismissed`,
    `${filed} ${stats.filed === 1 ? "denuncia" : "denuncias"} · ${upheld} ${stats.resolved === 1 ? "procedente" : "procedentes"} · ${dismissed} ${stats.dismissed === 1 ? "descartada" : "descartadas"}`,
  );
}

/**
 * Whether most of what this reporter sent was dismissed: worth a second look
 * at their word, never a reason to ignore it, so it is a tint, not a verdict.
 */
export function reporterOftenDismissed(stats: ReporterStats | null) {
  if (!stats || stats.dismissed < 3) return false;
  return stats.dismissed / Math.max(1, stats.filed) >= 0.5;
}

/** The author's standing in short, from the case's record or the account's. */
export type AuthorStanding = {
  warnings: number;
  suspensions: number;
  removals: number;
  /** Null both when not suspended and when suspended for good: see `suspended`. */
  suspendedUntil: string | null;
  suspended: boolean;
  accountAgeDays: number;
  upheld90d: number | null;
};

export function authorStanding(
  record: CaseAuthorRecord | ModerationAccountRecord | null | undefined,
): AuthorStanding | null {
  if (!record) return null;
  return {
    warnings: Number(record.warning_count) || 0,
    // Suspensions alone: the unbans that ended them are not more of them.
    suspensions: Number(record.ban_count) || 0,
    removals: Number(record.removal_count) || 0,
    suspended: Boolean(record.suspended),
    suspendedUntil: record.suspended ? (record.banned_until ?? null) : null,
    accountAgeDays: Math.max(0, Number(record.account_age_days) || 0),
    upheld90d:
      "upheld_90d" in record && record.upheld_90d != null
        ? Number(record.upheld_90d)
        : null,
  };
}

// --- this session's decisions ------------------------------------------------

/**
 * The decision to draw over a case of this read, if there is one. A read
 * that already says what the decision did is left as it is: it also says who
 * has the case and how it closed, which drawing the decision again would
 * overwrite with guesses. A take is only said by a read that has the reader
 * holding it; another moderator's review is not it.
 */
function decisionFor(
  item: ModerationCase,
  decisions: ReadonlyMap<string, QueueDecision>,
) {
  const decided = decisions.get(item.case_key);
  if (!decided) return null;
  const shown =
    decided.status === "REVIEWING"
      ? isOpenStatus(item.status) && item.claimed_by_me
      : decided.status === "OPEN"
        ? isOpenStatus(item.status) && !item.claimed_by
        : item.status === decided.status;
  return shown ? null : decided;
}

/** One case with a decision drawn over it, the reader where it names them. */
export function withCaseDecision(
  item: ModerationCase,
  decided: QueueDecision,
  reader: NonNullable<ModerationParty>,
): ModerationCase {
  switch (decided.status) {
    case "RESOLVED":
    case "DISMISSED":
      return { ...item, status: decided.status, open_count: 0 };
    case "REVIEWING":
      return {
        ...item,
        status: "REVIEWING",
        open_count: Math.max(item.open_count, item.report_ids.length),
        claimed_by: reader,
        claimed_by_me: true,
      };
    default:
      return {
        ...item,
        status: "OPEN",
        claimed_by: null,
        claimed_by_me: false,
      };
  }
}

/** The cases as they stand: the server's read with this session's decisions. */
export function decidedCases(
  cases: readonly ModerationCase[],
  decisions: ReadonlyMap<string, QueueDecision>,
  reader: NonNullable<ModerationParty>,
): ModerationCase[] {
  return cases.map((item) => {
    const decided = decisionFor(item, decisions);
    return decided ? withCaseDecision(item, decided, reader) : item;
  });
}

/**
 * Whether a case, as it stands now, belongs on the tab the reader is looking
 * at. Asked of every row after a decision lands, so a case resolved from
 * "Abertas" leaves it, and one released from "Minhas" leaves that.
 */
export function caseBelongsToQueue(
  state: Pick<QueueState, "status" | "mine">,
  item: Pick<ModerationCase, "status" | "claimed_by" | "claimed_by_me">,
) {
  if (state.mine) return isOpenStatus(item.status) && item.claimed_by_me;
  if (state.status === "ALL") return true;
  if (state.status === "REVIEWING")
    return isOpenStatus(item.status) && Boolean(item.claimed_by);
  if (showsOpenWork(state)) return isOpenStatus(item.status);
  return item.status === state.status;
}

// --- which reports a decision touches ----------------------------------------

/** One report of a decision and the status it was seen in (null: not known). */
export type DecisionTarget = { report: string; expected: ReportStatus | null };

function asStatus(value: string): ReportStatus | null {
  return value === "OPEN" ||
    value === "REVIEWING" ||
    value === "RESOLVED" ||
    value === "DISMISSED"
    ? value
    : null;
}

/**
 * The reports a decision about a case is made of, each with the status it was
 * seen in, so the database refuses (and names) any that moved on meanwhile:
 * `moderation_cases` sends them as `report_statuses` beside `report_ids`, and
 * the open case its reports with who took each. Taking skips what the reader
 * already holds; releasing hands back only that.
 */
export function reportsToDecide(
  item: Pick<ModerationCase, "report_ids" | "report_statuses" | "status">,
  reports: readonly CaseReport[] | null,
  next: ReportStatus,
  viewerId: string,
): DecisionTarget[] {
  const seen: { id: string; status: string; mine: boolean | null }[] = reports
    ? reports.map((report) => ({
        id: report.id,
        status: report.status,
        mine: report.status === "REVIEWING" && report.reviewer?.id === viewerId,
      }))
    : item.report_ids.map((id, index) => ({
        id,
        status: item.report_statuses[index] ?? "",
        // A row says who took the case last, not who took each report.
        mine: null,
      }));
  const open = seen.filter((report) => isOpenStatus(report.status));
  const chosen =
    next === "REVIEWING"
      ? open.filter((report) => report.mine !== true)
      : next === "OPEN"
        ? open.filter((report) =>
            report.mine === null ? report.status === "REVIEWING" : report.mine,
          )
        : open;
  return chosen.map((report) => ({
    report: report.id,
    expected: asStatus(report.status),
  }));
}

/** How a decision about one case went, from the bulk call's answers. */
export type CaseOutcome = {
  /** The reports it decided. */
  done: string[];
  total: number;
  /** Already decided by somebody else, with the status they left. */
  conflicts: (string | null)[];
  gone: number;
  refused: number;
};

/** The bulk call's answers per report, gathered per case. */
export function caseOutcomes(
  owners: ReadonlyMap<string, string>,
  outcomes: readonly BulkOutcome[],
) {
  const byCase = new Map<string, CaseOutcome>();
  for (const key of new Set(owners.values()))
    byCase.set(key, { done: [], total: 0, conflicts: [], gone: 0, refused: 0 });
  for (const outcome of outcomes) {
    const key = owners.get(outcome.report);
    const one = key ? byCase.get(key) : undefined;
    if (!one) continue;
    one.total += 1;
    if (outcome.ok) one.done.push(outcome.report);
    else if (outcome.gone) one.gone += 1;
    else if (outcome.refused) one.refused += 1;
    else one.conflicts.push(outcome.current);
  }
  return byCase;
}

/**
 * Why a decision about a case moved none of its reports: out of the
 * reader's reach (refused), gone, or a conflict, somebody else's move got
 * there first. A release of a report another moderator took over meanwhile
 * is a conflict too (55006 with the status it is in), said like the others.
 */
export function caseRefusal(
  outcome: CaseOutcome | undefined,
): "out_of_reach" | "gone" | "conflict" {
  if (outcome?.refused) return "out_of_reach";
  if (outcome?.gone && !outcome.conflicts.length) return "gone";
  return "conflict";
}

// --- the case's history -------------------------------------------------------

/**
 * How many lines `moderation_case` sends of a case's history, the newest
 * ones, after folding (0124). A history that long may have more before it.
 */
export const CASE_HISTORY_LIMIT = 100;

/** A line of a case's history and how many audit lines it stands for. */
export type HistoryRun = { line: CaseHistoryLine; count: number };

/** Lines this close together are the same moment: one decision, in parts. */
const SAME_MOMENT_MS = 30_000;

const REPORT_LINES = new Set([
  "REPORT_RESOLVED",
  "REPORT_DISMISSED",
  "REPORT_REVIEWING",
  "REPORT_RELEASED",
  "REPORT_REOPENED",
]);

function sameMove(a: CaseHistoryLine, b: CaseHistoryLine) {
  return (
    a.action === b.action &&
    a.moderator_id === b.moderator_id &&
    a.moderator_deleted === b.moderator_deleted &&
    (a.reason ?? null) === (b.reason ?? null) &&
    Math.abs(Date.parse(a.created_at) - Date.parse(b.created_at)) <=
      SAME_MOMENT_MS
  );
}

/**
 * A case's history as the database sends it (newest first, the REPORT_*
 * lines of one decision in one instant already folded into one with their
 * `count`), with what one decision wrote in parts said once too: a bulk
 * decision goes in calls of at most 100 reports, each its own instant, and
 * read "Resolveu 100 denúncias" then "Resolveu 30 denúncias". Lines are
 * joined when they follow each other and are the same action on reports, by
 * the same moderator, with the same note, a few seconds apart; their counts
 * add up. The database's order stands: within one instant the action (a
 * warning, a removal) comes before the report moves it caused.
 */
export function historyRuns(lines: readonly CaseHistoryLine[]) {
  const runs: HistoryRun[] = [];
  let previous: CaseHistoryLine | null = null;
  for (const line of lines) {
    const count = Math.max(1, line.count);
    const run = runs.at(-1);
    if (
      run &&
      previous &&
      REPORT_LINES.has(line.action) &&
      sameMove(previous, line)
    )
      run.count += count;
    else runs.push({ line, count });
    previous = line;
  }
  return runs;
}

// --- what can be done to the content ------------------------------------------

/**
 * Taking a gallery item down, named by its kind. Without one (a removal
 * started from an account's content, which lists both kinds alike) it names
 * the two.
 */
export function screenshotRemovalLabel(
  media: ScreenshotKind | undefined,
  lang: UiLang,
) {
  return media === "clip"
    ? tri(lang, "Remover clip", "Remove clip", "Quitar clip")
    : media === "shot"
      ? tri(lang, "Remover shot", "Remove shot", "Quitar shot")
      : tri(
          lang,
          "Remover shot ou clip",
          "Remove shot or clip",
          "Quitar shot o clip",
        );
}

/** What a case's removal takes down, from what the case is about. */
export function removalForCase(
  item: Pick<ModerationCase, "content_type" | "content_id" | "target">,
  reports: string[],
): Removal | null {
  const target = item.target;
  if (!target?.exists || target.deleted || !item.content_id) return null;
  switch (item.content_type) {
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT":
      return {
        kind: "COMMENT",
        table: item.content_type,
        reports,
        commentId: item.content_id,
      };
    case "SCREENSHOT":
      return {
        kind: "SCREENSHOT",
        reports,
        screenshotId: item.content_id,
        media: targetMedia(target),
      };
    case "REVIEW":
    case "DIARY":
    case "LIST":
      return {
        kind: "POST",
        post: item.content_type,
        reports,
        postId: item.content_id,
      };
    default:
      return null;
  }
}

/**
 * The spoiler mark, offered only where somebody reported a spoiler and the
 * content can carry the mark and does not yet. Every content card used to
 * offer it, the violent screenshot and the self-harm entry included, where
 * it reads as a suggestion that a spoiler was the problem.
 *
 * On a comment the question is staff's own mark: its `contains_spoilers`
 * also holds when only its author marked it, a mark the author can take off
 * again. Staff's mark stays whatever the author does.
 */
export function spoilerForCase(
  item: Pick<
    ModerationCase,
    "content_type" | "content_id" | "target" | "reasons"
  >,
  reports: string[],
): Removal | null {
  const target = item.target;
  if (!target?.exists || target.deleted) return null;
  const comment =
    item.content_type === "PROFILE_COMMENT" ||
    item.content_type === "CONTENT_COMMENT";
  const marked = comment
    ? (target.staff_spoilers ?? target.contains_spoilers)
    : target.contains_spoilers;
  if (marked) return null;
  if (!item.content_id || !hasReason(item.reasons, "SPOILER")) return null;
  switch (item.content_type) {
    case "REVIEW":
    case "DIARY":
    case "SCREENSHOT":
    case "PROFILE_COMMENT":
    case "CONTENT_COMMENT":
      return {
        kind: "SPOILER",
        target: item.content_type,
        reports,
        contentId: item.content_id,
      };
    default:
      return null;
  }
}

/** What the removal button says, naming the thing that comes down. */
export function removalLabel(removal: Removal, lang: UiLang) {
  if (removal.kind === "COMMENT") return uiText(lang).removeComment;
  if (removal.kind === "SCREENSHOT")
    return screenshotRemovalLabel(removal.media, lang);
  if (removal.kind === "POST")
    return removal.post === "REVIEW"
      ? tri(lang, "Remover avaliação", "Remove review", "Quitar reseña")
      : removal.post === "DIARY"
        ? tri(lang, "Remover sessão", "Remove session", "Quitar sesión")
        : tri(lang, "Remover lista", "Remove list", "Quitar lista");
  return tri(
    lang,
    "Marcar como spoiler",
    "Mark as a spoiler",
    "Marcar como spoiler",
  );
}

/** The id of whatever a removal acts on, for keys and pending flags. */
export function removalId(one: Removal) {
  return one.kind === "COMMENT"
    ? one.commentId
    : one.kind === "SCREENSHOT"
      ? one.screenshotId
      : one.kind === "SPOILER"
        ? one.contentId
        : one.postId;
}
