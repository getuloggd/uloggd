import {
  isModerationAction,
  isModerationContentType,
  isModerationStatus,
  type ModerationActionType,
  type ModerationContentType,
  type ModerationStatus,
} from "./moderation";
import { REPORT_REASONS, type ReportReason } from "./report-reasons";
import type {
  ModerationParty,
  ModerationReport,
  ModerationRole,
} from "./types";

/**
 * Everything the console shows, as it is written in the address bar.
 *
 * The view, the queue's filters and both pagers live in the URL so a reload,
 * a link handed to a colleague and the loading skeleton all land on the same
 * place. The view was kept out of it once, as "a place to stand, not a view
 * worth linking to", and a moderator handing over an audit page sent people
 * to the queue instead.
 *
 * A plain module: the page parses it on the server, the console and the
 * loading skeleton on the client, and the tests without either.
 */

export const MODERATION_VIEWS = ["reports", "accounts", "audit"] as const;
export type ModerationView = (typeof MODERATION_VIEWS)[number];

export type QueueSort = "oldest" | "newest";

export type QueueState = {
  view: ModerationView;
  /** REVIEWING whenever `mine` is on: "Minhas" is a part of that tab. */
  status: ModerationStatus;
  /** "Minhas": the reports under review that the reader took. */
  mine: boolean;
  /**
   * One report by id, in whatever state it is in now: where an audit line
   * opens its report. The tabs then select nothing.
   */
  report: string | null;
  reason: ReportReason | null;
  kind: ModerationContentType | null;
  /** Null is the status's own default: oldest first while work is open. */
  sort: QueueSort | null;
  /** As asked for; the server clamps it to what the filters can show. */
  page: number;
  /** The account search, as last submitted. */
  q: string;
  audit: number;
  /** Audit filters: a moderator's id, an action, a target's handle. */
  by: string | null;
  action: ModerationActionType | null;
  who: string;
};

export const DEFAULT_QUEUE_STATE: QueueState = {
  view: "reports",
  status: "OPEN",
  mine: false,
  report: null,
  reason: null,
  kind: null,
  sort: null,
  page: 1,
  q: "",
  audit: 1,
  by: null,
  action: null,
  who: "",
};

type Input =
  | URLSearchParams
  | { get(name: string): string | null }
  | Record<string, string | string[] | undefined>;

function reader(input: Input) {
  if (typeof (input as URLSearchParams).get === "function")
    return (name: string) =>
      (input as { get(name: string): string | null }).get(name) ?? "";
  return (name: string) => {
    const value = (input as Record<string, string | string[] | undefined>)[
      name
    ];
    return typeof value === "string" ? value : "";
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pageNumber(raw: string) {
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, 10_000) : 1;
}

/** A handle as typed: trimmed, without the @, at most the 32 a handle has. */
export function cleanHandle(raw: string) {
  return raw.trim().replace(/^@+/, "").slice(0, 32);
}

export function parseQueueState(input: Input): QueueState {
  const read = reader(input);
  const view = read("view");
  const status = read("status").toUpperCase();
  const reason = read("reason").toUpperCase();
  const kind = read("kind").toUpperCase();
  const sort = read("sort").toLowerCase();
  const by = read("by");
  const action = read("action").toUpperCase();
  const report = read("report");
  const wanted = UUID.test(report) ? report.toLowerCase() : null;
  // A named report is shown whatever its state, so "Minhas" cannot narrow it.
  const mine = !wanted && read("mine") === "1";
  return {
    view: (MODERATION_VIEWS as readonly string[]).includes(view)
      ? (view as ModerationView)
      : "reports",
    status: mine ? "REVIEWING" : isModerationStatus(status) ? status : "OPEN",
    mine,
    report: wanted,
    reason: (REPORT_REASONS as readonly string[]).includes(reason)
      ? (reason as ReportReason)
      : null,
    kind: isModerationContentType(kind) ? kind : null,
    sort: sort === "oldest" || sort === "newest" ? sort : null,
    page: pageNumber(read("page")),
    q: read("q").trim().slice(0, 32),
    audit: pageNumber(read("audit")),
    by: UUID.test(by) ? by.toLowerCase() : null,
    action: isModerationAction(action) ? action : null,
    who: cleanHandle(read("who")),
  };
}

/**
 * The address for a state, leaving out every default so a link to the plain
 * queue stays the plain address. Keys in a fixed order, so the same view is
 * always the same string.
 */
export function queueSearch(state: QueueState) {
  const params = new URLSearchParams();
  if (state.view !== "reports") params.set("view", state.view);
  // "Minhas" implies its status, so the address says only one of the two.
  if (state.mine && !state.report) params.set("mine", "1");
  else if (state.status !== "OPEN") params.set("status", state.status);
  if (state.report) params.set("report", state.report);
  if (state.reason) params.set("reason", state.reason);
  if (state.kind) params.set("kind", state.kind);
  if (state.sort) params.set("sort", state.sort);
  if (state.page > 1) params.set("page", String(state.page));
  if (state.q) params.set("q", state.q);
  if (state.audit > 1) params.set("audit", String(state.audit));
  if (state.by) params.set("by", state.by);
  if (state.action) params.set("action", state.action);
  if (state.who) params.set("who", state.who);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * The order a status is read in when nobody chose one: the open work oldest
 * first, because the oldest report has waited longest; what is closed newest
 * first, because that is what somebody comes back to check.
 */
export function effectiveSort(state: Pick<QueueState, "status" | "sort">) {
  return (
    state.sort ??
    (state.status === "OPEN" || state.status === "REVIEWING"
      ? "oldest"
      : "newest")
  );
}

/**
 * Whether a report, as it stands now, belongs on the queue the reader is
 * looking at. The console asks it of every row after a decision lands, so a
 * report released from "Minhas" leaves that view the way a resolved one
 * leaves "Abertas", and a report opened by id stays whatever is decided.
 */
export function belongsToQueue(
  state: Pick<QueueState, "status" | "mine" | "report">,
  report: { status: string; reviewed_by: string | null },
  viewerId: string,
) {
  if (state.report) return true;
  if (state.mine)
    return report.status === "REVIEWING" && report.reviewed_by === viewerId;
  return state.status === "ALL" || report.status === state.status;
}

/**
 * Whether the reader may decide a report (take it, release it, resolve or
 * dismiss it), by the rule `moderate_report` enforces: nobody decides a report
 * about themselves, a moderator only reports about ordinary accounts, and an
 * admin any other report. A report whose account is gone names nobody.
 *
 * `role` is the reported account's role as the console read it (its record),
 * or null when it is not known, which is left for the database to answer. The
 * console used to offer every button on every card, and a moderator's
 * decision on a report about staff came back as "Não foi possível atualizar".
 */
export function mayDecideReport(
  report: Pick<ModerationReport, "target_profile_id">,
  role: ModerationRole | null | undefined,
  viewerId: string,
  actorRole: "MODERATOR" | "ADMIN",
) {
  const target = report.target_profile_id;
  if (!target) return true;
  if (target === viewerId) return false;
  if (actorRole === "ADMIN") return true;
  return role == null || role === "USER";
}

type ReportStatus = Exclude<ModerationStatus, "ALL">;

/**
 * What this session decided, before the server has said it back.
 *
 * Every decision asks for a fresh read, and the console holds its decisions
 * until every read it asked for has landed (`heldDecisions`). From then on
 * the read on screen was taken after all of them, and whatever it says (the
 * decision landed, somebody else took the report over or released it, or
 * nothing happened at all) is the truth.
 *
 * It was matched on the status the report had when it was decided, and that
 * never expired: a report that came back to that status, taken over by
 * another moderator or released by one, showed this session's decision again,
 * offered "Devolver à fila" on somebody else's report, and survived the
 * refresh after a refused decision. Then it was tied to the read on screen
 * when it was decided and dropped as soon as any other read arrived, and two
 * decisions inside one refresh brought the second card back as open: Next
 * runs refreshes one after another, so the first decision's read could land
 * taken before the second decision committed.
 */
export type QueueDecision = {
  status: ReportStatus;
  note: string | null;
  at: string;
};

/** One more decision, over any earlier one about the same report. */
export function withDecision(
  decisions: ReadonlyMap<string, QueueDecision>,
  reportId: string,
  decision: QueueDecision,
) {
  return new Map(decisions).set(reportId, decision);
}

/**
 * The decisions still drawn by hand. While a refresh asked for after a
 * decision is on its way, the read on screen may have been taken before some
 * of them committed, so all of them stay. Once none is, that read was taken
 * after every one of them, and they are let go. The same map back while
 * nothing changes, so the console can tell when to let go.
 */
export function heldDecisions(
  decisions: Map<string, QueueDecision>,
  waiting: boolean,
) {
  return waiting || decisions.size === 0
    ? decisions
    : new Map<string, QueueDecision>();
}

/**
 * The decision to draw over a report of this read, if there is one. A read
 * that already says what the decision did is left as it is: it also says who
 * took the report and who decided it, which drawing the decision again would
 * overwrite with guesses. A take is only said by a read that has the reader
 * as the one reviewing it; another moderator's REVIEWING is not it.
 */
function decisionFor(
  report: ModerationReport,
  decisions: ReadonlyMap<string, QueueDecision>,
  readerId: string,
) {
  const decided = decisions.get(report.id);
  if (!decided) return null;
  const shown =
    report.status === decided.status &&
    (decided.status !== "REVIEWING" || report.reviewed_by === readerId);
  return shown ? null : decided;
}

/**
 * The reports as they stand: the server's read with this session's decisions
 * over it, the reader in the parts the database would fill with them.
 */
export function decidedRows(
  reports: readonly ModerationReport[],
  decisions: ReadonlyMap<string, QueueDecision>,
  reader: NonNullable<ModerationParty>,
): ModerationReport[] {
  return reports.map((report) => {
    const decided = decisionFor(report, decisions, reader.id);
    if (!decided) return report;
    const closed =
      decided.status === "RESOLVED" || decided.status === "DISMISSED";
    // Who took it, as `moderate_report` writes it: nobody once released, the
    // reader once taken, and whoever had taken it when it is closed.
    const keepsTaker = report.status === "REVIEWING" && !!report.reviewed_by;
    return {
      ...report,
      status: decided.status,
      moderator_note: decided.note ?? report.moderator_note,
      reviewed_at: closed ? decided.at : null,
      reviewed_by:
        decided.status === "OPEN"
          ? null
          : decided.status === "REVIEWING" || !keepsTaker
            ? reader.id
            : report.reviewed_by,
      reviewer:
        decided.status === "OPEN"
          ? null
          : decided.status === "REVIEWING" || !keepsTaker
            ? reader
            : report.reviewer,
      decided_by: closed ? reader.id : null,
      decider: closed ? reader : null,
    };
  });
}

/**
 * The tab counts with this session's decisions moved across them, from the
 * same read as the rows: a decision the read already says is counted by the
 * read, and one that no longer draws on its card no longer counts either.
 */
export function decidedCounts(
  reports: readonly ModerationReport[],
  decisions: ReadonlyMap<string, QueueDecision>,
  counts: Readonly<Record<ModerationStatus, number>>,
  mine: number,
  readerId: string,
) {
  const next = { ...counts };
  let mineNow = mine;
  for (const report of reports) {
    const decided = decisionFor(report, decisions, readerId);
    if (!decided) continue;
    const from = report.status as ReportStatus;
    next[from] = Math.max(0, (next[from] ?? 0) - 1);
    next[decided.status] = (next[decided.status] ?? 0) + 1;
    // Taking a report makes it the reader's; any other decision about one
    // they held hands it on.
    const wasMine = from === "REVIEWING" && report.reviewed_by === readerId;
    mineNow += Number(decided.status === "REVIEWING") - Number(wasMine);
  }
  return { counts: next, mine: Math.max(0, mineNow) };
}

/** Whether any of the queue's own filters narrows it beyond the status. */
export function queueFiltered(state: QueueState) {
  return Boolean(state.reason || state.kind || state.sort);
}

/** Whether the audit log is narrowed at all. */
export function auditFiltered(state: QueueState) {
  return Boolean(state.by || state.action || state.who);
}
