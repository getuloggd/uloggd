import {
  isModerationAction,
  isModerationContentType,
  type ModerationActionType,
  type ModerationContentType,
  type ModerationStatus,
} from "./moderation";
import { parseCaseKey } from "./case-key";
import {
  MODERATION_REPORT_REASONS,
  type ModerationReportReason,
} from "./report-reasons";
import type { ModerationReport, ModerationRole } from "./types";

/**
 * Everything the console shows, as it is written in the address bar.
 *
 * The view, the queue's filters, the case open beside it and both pagers live
 * in the URL so a reload, a link handed to a colleague and the loading
 * skeleton all land on the same place. The view was kept out of it once, as
 * "a place to stand, not a view worth linking to", and a moderator handing
 * over an audit page sent people to the queue instead.
 *
 * A plain module: the page parses it on the server, the console and the
 * loading skeleton on the client, and the tests without either.
 */

export const MODERATION_VIEWS = [
  "reports",
  "accounts",
  "audit",
  "arcade",
] as const;
export type ModerationView = (typeof MODERATION_VIEWS)[number];

/**
 * The Arcade view's tabs: the review queue, the published games, and who may
 * publish and review (admins only, which the database checks too).
 */
export const ARCADE_CONSOLE_TABS = ["queue", "published", "access"] as const;
export type ArcadeConsoleTab = (typeof ARCADE_CONSOLE_TABS)[number];

/** A review in the Arcade queue, as `<kind>:<uuid>` (`release`, `listing`, `rereview`). */
const ARCADE_ITEM = /^(release|listing|rereview):([0-9a-f-]{36})$/i;

/**
 * The queue's tabs. A case is open while any of its reports is open or under
 * review, so "Abertas" holds what somebody has taken too, with who has it in
 * its row; "Em análise" narrows it to those, and "Minhas" (`mine`) to the
 * reader's own.
 */
export const QUEUE_TABS = [
  "OPEN",
  "REVIEWING",
  "RESOLVED",
  "DISMISSED",
  "ALL",
] as const;
export type QueueTab = (typeof QUEUE_TABS)[number];

export type QueueSort = "priority" | "oldest" | "newest";

export type QueueState = {
  view: ModerationView;
  status: QueueTab;
  /** "Minhas": the open cases the reader has under review. OPEN with it. */
  mine: boolean;
  /** The case open beside the list (`?case=`), as `<KIND>:<uuid>`. */
  caseKey: string | null;
  /**
   * One report by id, where an audit line opens it. The page reads which
   * case it belongs to and opens that case, whatever the list is showing.
   */
  report: string | null;
  reason: ModerationReportReason | null;
  kind: ModerationContentType | null;
  /** Null is the tab's own default: priority while work is open. */
  sort: QueueSort | null;
  /** An author's or reporter's handle or name, from two letters. */
  find: string;
  /** As asked for; the server clamps it to what the filters can show. */
  page: number;
  /** The account search, as last submitted. */
  q: string;
  audit: number;
  /** Audit filters: a moderator's id, an action, a target's handle. */
  by: string | null;
  action: ModerationActionType | null;
  who: string;
  /** The Arcade view's tab. */
  arcade: ArcadeConsoleTab;
  /** The review open in the Arcade queue, as `<kind>:<uuid>`. */
  item: string | null;
  /** The published game open in the Arcade view, by its app id. */
  app: string | null;
};

export const DEFAULT_QUEUE_STATE: QueueState = {
  view: "reports",
  status: "OPEN",
  mine: false,
  caseKey: null,
  report: null,
  reason: null,
  kind: null,
  sort: null,
  find: "",
  page: 1,
  q: "",
  audit: 1,
  by: null,
  action: null,
  who: "",
  arcade: "queue",
  item: null,
  app: null,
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

function queueTab(raw: string): QueueTab {
  return (QUEUE_TABS as readonly string[]).includes(raw)
    ? (raw as QueueTab)
    : "OPEN";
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
  const parsedCase = parseCaseKey(read("case"));
  const arcade = read("arcade").toLowerCase();
  const item = ARCADE_ITEM.exec(read("item").trim());
  const app = read("app");
  // "Minhas" is a part of the open cases; `status=MINE` is the database's
  // word for the same thing, read as it.
  const mine = read("mine") === "1" || status === "MINE";
  return {
    view: (MODERATION_VIEWS as readonly string[]).includes(view)
      ? (view as ModerationView)
      : "reports",
    // The tab "Minhas" narrows, so the address says only one of the two.
    status: mine ? "OPEN" : queueTab(status),
    mine,
    caseKey: parsedCase ? parsedCase.key : null,
    report: UUID.test(report) ? report.toLowerCase() : null,
    reason: (MODERATION_REPORT_REASONS as readonly string[]).includes(reason)
      ? (reason as ModerationReportReason)
      : null,
    kind: isModerationContentType(kind) ? kind : null,
    sort:
      sort === "priority" || sort === "oldest" || sort === "newest"
        ? sort
        : null,
    find: [...read("find").trim().replace(/^@+/, "")].slice(0, 32).join(""),
    page: pageNumber(read("page")),
    q: read("q").trim().slice(0, 32),
    audit: pageNumber(read("audit")),
    by: UUID.test(by) ? by.toLowerCase() : null,
    action: isModerationAction(action) ? action : null,
    who: cleanHandle(read("who")),
    arcade: (ARCADE_CONSOLE_TABS as readonly string[]).includes(arcade)
      ? (arcade as ArcadeConsoleTab)
      : "queue",
    item:
      item && UUID.test(item[2])
        ? `${item[1].toLowerCase()}:${item[2].toLowerCase()}`
        : null,
    app: UUID.test(app) ? app.toLowerCase() : null,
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
  // "Minhas" implies its tab, so the address says only one of the two.
  if (state.mine) params.set("mine", "1");
  else if (state.status !== "OPEN") params.set("status", state.status);
  if (state.caseKey) params.set("case", state.caseKey);
  if (state.report) params.set("report", state.report);
  if (state.reason) params.set("reason", state.reason);
  if (state.kind) params.set("kind", state.kind);
  if (state.sort) params.set("sort", state.sort);
  if (state.find) params.set("find", state.find);
  if (state.page > 1) params.set("page", String(state.page));
  if (state.q) params.set("q", state.q);
  if (state.audit > 1) params.set("audit", String(state.audit));
  if (state.by) params.set("by", state.by);
  if (state.action) params.set("action", state.action);
  if (state.who) params.set("who", state.who);
  if (state.arcade !== "queue") params.set("arcade", state.arcade);
  if (state.item) params.set("item", state.item);
  if (state.app) params.set("app", state.app);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/**
 * The name the queue looks for, or null when it is too short to look. Counted
 * in characters as the database counts them (code points): an emoji is one,
 * though JavaScript's `length` says two, and `moderation_cases` refuses a
 * one-character search.
 */
export function caseSearch(find: string) {
  const term = find.trim().replace(/^@+/, "");
  return [...term].length >= 2 ? term : null;
}

/**
 * A case the reader picked that the address does not say yet: `key` (null
 * for closing the open one), and whether the navigation that writes it has
 * been sent (keyboard steps wait a moment before they write it).
 *
 * `behind`, once sent: the addresses (search strings, as `queueSearch`
 * writes them without its "?") that were on screen or on their way when it
 * was. Whatever lands for one of those was asked for before the pick.
 */
export type ChosenCase = {
  key: string | null;
  sent: boolean;
  behind?: readonly string[];
} | null;

/**
 * The addresses this console sent that are still on their way, once
 * `landed` is on screen: it and every one sent before it are done with (the
 * router applies its navigations in the order they were made).
 */
export function stillOnTheirWay(sending: readonly string[], landed: string) {
  const at = sending.indexOf(landed);
  return at < 0 ? sending : sending.slice(at + 1);
}

/**
 * The case the address names: `?case=`, or for `?report=` the case the page
 * read the report belongs to.
 */
export function addressCase(
  live: Pick<QueueState, "caseKey" | "report">,
  mappedKey: string | null,
) {
  return live.caseKey ?? (live.report ? mappedKey : null);
}

/**
 * What every new address is built from: the address as the router has it,
 * with the case the reader picked over it. Built from the committed address
 * alone, a tab clicked while a picked case was on its way named the case
 * before it, and its navigation took the place of the pick's: the pick
 * stayed drawn, waiting for a read nothing would make.
 */
export function addressBase(live: QueueState, chosen: ChosenCase): QueueState {
  return chosen ? { ...live, caseKey: chosen.key, report: null } : live;
}

/**
 * The pick after a render: let go once the address says it. After its
 * navigation was sent, a read that lands without it, or an address that
 * moves without it, means another navigation took its place (the back
 * button, a link; the router drops a navigation a newer one replaces, and
 * every address the console writes carries the pick): the address is the
 * truth again. Kept while its write still waits, whatever lands meanwhile:
 * the poll's refresh, or the read of the case stepped from.
 *
 * Also kept when what lands is for an address in `behind` (`landed.address`,
 * the address on screen after it): a navigation or a refresh asked for
 * before the pick. The router hands each one its page at once and streams
 * the read after, so nothing replaces it, and its read can land after the
 * pick was sent, naming the case before. A section clicked and then a case
 * within a round trip drew the case before again until the pick's own read
 * landed, and "Descartar" clicked in that gap decided the case before, with
 * its half-written note.
 */
export function chosenAfterRead(
  chosen: ChosenCase,
  addressKey: string | null,
  landed: { read: boolean; moved: boolean; address?: string },
): ChosenCase {
  if (!chosen) return null;
  if (chosen.key === addressKey) return null;
  if (!chosen.sent) return chosen;
  if (landed.address !== undefined && chosen.behind?.includes(landed.address))
    return chosen;
  return landed.read || landed.moved ? null : chosen;
}

/** Whether the list shows work still to do: open cases, all or some of them. */
export function showsOpenWork(state: Pick<QueueState, "status" | "mine">) {
  return state.mine || state.status === "OPEN" || state.status === "REVIEWING";
}

/**
 * The order a tab is read in when nobody chose one: the open work by
 * priority, so a report about a child is never under forty spoilers; what is
 * closed newest first, because that is what somebody comes back to check.
 */
export function effectiveSort(
  state: Pick<QueueState, "status" | "mine" | "sort">,
): QueueSort {
  return state.sort ?? (showsOpenWork(state) ? "priority" : "newest");
}

/** The `case_status` `moderation_cases` takes for the tab on screen. */
export function caseStatusParam(state: Pick<QueueState, "status" | "mine">) {
  return state.mine ? "MINE" : state.status;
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
 * A case is the same question about its account.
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
 * Every decision asks for a fresh read, and the console holds each decision
 * until a read taken after it is on screen (`heldDecisions`): `at` is when
 * the write had committed and every read carries when it started, both by
 * the server's clock. From then on that read is the truth, whatever it says
 * (the decision landed, somebody else took the case over or released it, or
 * nothing happened at all).
 *
 * The holding used to end with the transition that asked for the refresh.
 * Next ends that transition before the refreshed page lands, and a decided
 * case came back as open for as long as the page from before the decision
 * stayed on screen.
 *
 * It was matched on the status a report had when it was decided, and that
 * never expired: a report that came back to that status, taken over by
 * another moderator or released by one, showed this session's decision again,
 * offered "Devolver à fila" on somebody else's report, and survived the
 * refresh after a refused decision. Then it was tied to the read on screen
 * when it was decided and dropped as soon as any other read arrived, and two
 * decisions inside one refresh brought the second card back as open: Next
 * runs refreshes one after another, so the first decision's read could land
 * taken before the second decision committed. Keyed by case now, the same
 * rules hold.
 */
export type QueueDecision = {
  status: ReportStatus;
  note: string | null;
  /**
   * When the write had committed, by the server's clock; null when the
   * server did not say (an answer from the build before, during a deploy).
   */
  at: string | null;
  /**
   * The read on screen when it was decided. A decision with no time is let
   * go by the next read after that one: the browser's own clock was used
   * instead once, and it may be minutes off the server's.
   */
  readBefore?: string | null;
};

/** One more decision, over any earlier one about the same case. */
export function withDecision(
  decisions: ReadonlyMap<string, QueueDecision>,
  key: string,
  decision: QueueDecision,
) {
  return new Map(decisions).set(key, decision);
}

/**
 * The decisions still drawn by hand: those the read on screen was taken
 * before. A read started after a decision committed says it (or says what
 * happened since), so that decision is let go; a read from before it, a page
 * still on screen or one that was already on its way, cannot, so the
 * decision stays drawn over it. With no time on the read, every decision
 * stays. The same map back while nothing changes, so the console can tell
 * when to let go.
 */
export function heldDecisions(
  decisions: Map<string, QueueDecision>,
  readAt: string | null,
) {
  if (!decisions.size || !readAt) return decisions;
  const read = Date.parse(readAt);
  if (!Number.isFinite(read)) return decisions;
  let changed = false;
  const kept = new Map<string, QueueDecision>();
  for (const [key, decision] of decisions) {
    const at = decision.at ? Date.parse(decision.at) : Number.NaN;
    const covered = Number.isFinite(at)
      ? at < read
      : // No time from the server: any read after the one it was made on.
        readAt !== (decision.readBefore ?? null);
    if (covered) changed = true;
    else kept.set(key, decision);
  }
  return changed ? kept : decisions;
}

/**
 * Whether any of the queue's own filters narrows it beyond the tab. A name
 * too short to look for (`caseSearch`) narrows nothing: the page reads the
 * whole queue for it, and offered "Limpar filtros" over it as if it had.
 */
export function queueFiltered(state: QueueState) {
  return Boolean(
    state.reason || state.kind || state.sort || caseSearch(state.find),
  );
}

/** Whether the audit log is narrowed at all. */
export function auditFiltered(state: QueueState) {
  return Boolean(state.by || state.action || state.who);
}
