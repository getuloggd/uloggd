import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_QUEUE_STATE,
  belongsToQueue,
  cleanHandle,
  decidedCounts,
  decidedRows,
  effectiveSort,
  heldDecisions,
  mayDecideReport,
  parseQueueState,
  queueFiltered,
  queueSearch,
  withDecision,
  type QueueDecision,
} from "@/features/moderation/queue-filters";
import type {
  ModerationParty,
  ModerationReport,
} from "@/features/moderation/types";

/**
 * The console's whole view lives in the address bar, so a reload, a link
 * handed to a colleague and the loading skeleton land on the same place.
 * These hold the round trip and the defaults that keep a plain link plain.
 */

test("an empty address is the open queue, oldest first", () => {
  const state = parseQueueState(new URLSearchParams());
  assert.deepEqual(state, DEFAULT_QUEUE_STATE);
  assert.equal(effectiveSort(state), "oldest");
  assert.equal(queueSearch(state), "");
});

test("every part of the view survives the round trip", () => {
  const address =
    "?view=audit&status=DISMISSED&reason=SPOILER&kind=REVIEW&sort=oldest&page=3&q=ana&audit=2&by=0f9c2a54-7d0b-4c49-9a43-2d1f1c1f6b6a&action=USER_BANNED&who=bob";
  const state = parseQueueState(new URLSearchParams(address));
  assert.equal(state.view, "audit");
  assert.equal(state.status, "DISMISSED");
  assert.equal(state.reason, "SPOILER");
  assert.equal(state.kind, "REVIEW");
  assert.equal(state.sort, "oldest");
  assert.equal(state.page, 3);
  assert.equal(state.q, "ana");
  assert.equal(state.audit, 2);
  assert.equal(state.by, "0f9c2a54-7d0b-4c49-9a43-2d1f1c1f6b6a");
  assert.equal(state.action, "USER_BANNED");
  assert.equal(state.who, "bob");
  assert.equal(queueSearch(state), address);
});

test("the server's record of search params reads the same as the browser's", () => {
  const fromServer = parseQueueState({
    status: "resolved",
    view: "accounts",
    q: ["ignored", "array"],
  });
  assert.equal(fromServer.status, "RESOLVED");
  assert.equal(fromServer.view, "accounts");
  // Repeated params arrive as arrays on the server; only a single value counts.
  assert.equal(fromServer.q, "");
});

test("anything the console does not know falls back instead of failing", () => {
  const state = parseQueueState(
    new URLSearchParams(
      "view=nope&status=SOON&reason=RUDE&kind=GAME&sort=random&page=-4&audit=abc&by=not-a-uuid&action=DELETED",
    ),
  );
  assert.equal(state.view, "reports");
  assert.equal(state.status, "OPEN");
  assert.equal(state.reason, null);
  assert.equal(state.kind, null);
  assert.equal(state.sort, null);
  assert.equal(state.page, 1);
  assert.equal(state.audit, 1);
  assert.equal(state.by, null);
  assert.equal(state.action, null);
});

test("closed reports read newest first unless somebody chose otherwise", () => {
  assert.equal(effectiveSort({ status: "RESOLVED", sort: null }), "newest");
  assert.equal(effectiveSort({ status: "ALL", sort: null }), "newest");
  assert.equal(effectiveSort({ status: "REVIEWING", sort: null }), "oldest");
  assert.equal(effectiveSort({ status: "OPEN", sort: "newest" }), "newest");
});

test("only the queue's own filters count as narrowing it", () => {
  assert.equal(queueFiltered(DEFAULT_QUEUE_STATE), false);
  assert.equal(
    queueFiltered({ ...DEFAULT_QUEUE_STATE, status: "RESOLVED", page: 4 }),
    false,
  );
  assert.equal(queueFiltered({ ...DEFAULT_QUEUE_STATE, reason: "SPAM" }), true);
});

const REPORT = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";
const ME = "0f9c2a54-7d0b-4c49-9a43-2d1f1c1f6b6a";
const SOMEONE = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

test("'Minhas' is a part of the reviewing tab, and says so once", () => {
  const state = parseQueueState(new URLSearchParams("mine=1&status=OPEN"));
  // The database reads the reader's REVIEWING reports whatever the status
  // says, so the state carries the status that is true of them.
  assert.equal(state.mine, true);
  assert.equal(state.status, "REVIEWING");
  assert.equal(effectiveSort(state), "oldest");
  assert.equal(queueSearch(state), "?mine=1");
  assert.deepEqual(parseQueueState(new URLSearchParams("?mine=1")), state);
  // Anything but 1 is the plain queue.
  assert.equal(parseQueueState(new URLSearchParams("mine=yes")).mine, false);
});

test("a report opened from the audit log keeps the tab it came from", () => {
  const state = parseQueueState(
    new URLSearchParams(`status=RESOLVED&report=${REPORT.toUpperCase()}`),
  );
  assert.equal(state.report, REPORT);
  assert.equal(state.status, "RESOLVED");
  assert.equal(queueSearch(state), `?status=RESOLVED&report=${REPORT}`);
  // A named report is shown in whatever state it is in, so "Minhas" cannot
  // narrow it, and a malformed id is no report at all.
  const both = parseQueueState(new URLSearchParams(`mine=1&report=${REPORT}`));
  assert.equal(both.mine, false);
  assert.equal(both.report, REPORT);
  assert.equal(
    parseQueueState(new URLSearchParams("report=not-a-uuid")).report,
    null,
  );
});

test("a decision moves a report out of the view it no longer belongs to", () => {
  const open = { ...DEFAULT_QUEUE_STATE };
  const mine = {
    ...DEFAULT_QUEUE_STATE,
    status: "REVIEWING" as const,
    mine: true,
  };
  const one = { ...DEFAULT_QUEUE_STATE, report: REPORT };
  const all = { ...DEFAULT_QUEUE_STATE, status: "ALL" as const };
  const taken = { status: "REVIEWING", reviewed_by: ME };
  assert.equal(
    belongsToQueue(open, { status: "OPEN", reviewed_by: null }, ME),
    true,
  );
  assert.equal(belongsToQueue(open, taken, ME), false);
  // "Minhas": taken by the reader, and still under review.
  assert.equal(belongsToQueue(mine, taken, ME), true);
  assert.equal(
    belongsToQueue(mine, { status: "REVIEWING", reviewed_by: SOMEONE }, ME),
    false,
  );
  assert.equal(
    belongsToQueue(mine, { status: "RESOLVED", reviewed_by: ME }, ME),
    false,
  );
  assert.equal(
    belongsToQueue(mine, { status: "OPEN", reviewed_by: null }, ME),
    false,
  );
  // One report by id stays whatever is decided; "Todas" keeps everything.
  assert.equal(
    belongsToQueue(one, { status: "DISMISSED", reviewed_by: ME }, ME),
    true,
  );
  assert.equal(
    belongsToQueue(all, { status: "DISMISSED", reviewed_by: null }, ME),
    true,
  );
});

test("a handle is matched without its @ and at most 32 characters", () => {
  assert.equal(cleanHandle("  @@Ana "), "Ana");
  assert.equal(cleanHandle("x".repeat(40)).length, 32);
});

/*
 * The console draws its own decisions over the server's read until a read
 * taken after all of them has landed. These hold that the drawing lasts
 * exactly that long: it was matched on the status the report had when
 * decided, never expired, and came back whenever the report returned to that
 * status; then it expired on any new read, even one taken before the
 * decision it dropped.
 */

const party = (id: string, username: string): NonNullable<ModerationParty> => ({
  id,
  username,
  display_name: null,
  avatar_url: null,
  role: "MODERATOR",
  suspended: false,
});
const READER = party(ME, "eu");
const OTHER = party(SOMEONE, "outra");
const THIRD_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const THIRD = party(THIRD_ID, "terceira");

function report(patch: Partial<ModerationReport> = {}): ModerationReport {
  return {
    id: REPORT,
    reporter_id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    target_profile_id: null,
    content_type: "REVIEW",
    content_id: null,
    reason: "SPAM",
    details: null,
    status: "OPEN",
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: null,
    moderator_note: null,
    reviewed_at: null,
    reviewed_by: null,
    decided_by: null,
    critical: false,
    same_target_open: 0,
    same_account_open: 0,
    target: { kind: "REVIEW", id: null, exists: true },
    reporter: null,
    reviewer: null,
    decider: null,
    ...patch,
  };
}

const COUNTS = { OPEN: 1, REVIEWING: 0, RESOLVED: 0, DISMISSED: 0, ALL: 1 };

function decide(
  status: QueueDecision["status"],
  earlier: ReadonlyMap<string, QueueDecision> = new Map(),
  id = REPORT,
) {
  return withDecision(earlier, id, {
    status,
    note: null,
    at: "2026-10-02T00:00:00.000Z",
  });
}

/** Every refresh the console asked for has landed. */
const settled = (decisions: Map<string, QueueDecision>) =>
  heldDecisions(decisions, false);

test("a decision is drawn over the read until the server says it", () => {
  const read = [report()];
  const decisions = decide("REVIEWING");
  const [row] = decidedRows(read, decisions, READER);
  assert.equal(row.status, "REVIEWING");
  assert.equal(row.reviewed_by, ME);
  assert.equal(row.reviewer?.username, "eu");
  // Out of "Abertas" and into "Minhas" before the server says so.
  assert.equal(belongsToQueue(DEFAULT_QUEUE_STATE, row, ME), false);
  const { counts, mine } = decidedCounts(read, decisions, COUNTS, 0, ME);
  assert.equal(counts.OPEN, 0);
  assert.equal(counts.REVIEWING, 1);
  assert.equal(mine, 1);

  const closed = decidedRows(read, decide("RESOLVED"), READER)[0];
  assert.equal(closed.status, "RESOLVED");
  assert.equal(closed.decider?.username, "eu");
  assert.equal(closed.reviewed_at, "2026-10-02T00:00:00.000Z");
});

test("decisions are held while a refresh is on its way, and let go after", () => {
  const decisions = decide("DISMISSED", decide("RESOLVED"), SOMEONE);
  assert.equal(decisions.size, 2);
  // The same map back while held, and while there is nothing to let go, so
  // the console's render can tell when something changed.
  assert.equal(heldDecisions(decisions, true), decisions);
  const none = new Map<string, QueueDecision>();
  assert.equal(heldDecisions(none, false), none);
  assert.equal(settled(decisions).size, 0);
  // A later decision about the same report replaces the earlier one.
  assert.equal(decide("OPEN", decide("REVIEWING")).get(REPORT)?.status, "OPEN");
});

test("two decisions inside one refresh: the first read does not bring the second back", () => {
  // Resolve one card, then dismiss the next before the first refresh lands.
  // Next runs the two refreshes one after another, and the first read was
  // taken before the second decision committed: it carries the first and
  // not the second. Dropping every decision on any new read brought the
  // second card back as open, with the counts bumped back, until its own
  // refresh landed.
  const B = SOMEONE;
  const decisions = decide("DISMISSED", decide("RESOLVED"), B);
  const held = heldDecisions(decisions, true);
  const first = [
    report({ status: "RESOLVED", decided_by: ME, decider: READER }),
    report({ id: B }),
  ];
  const counts = { OPEN: 1, REVIEWING: 0, RESOLVED: 1, DISMISSED: 0, ALL: 2 };
  const [a, b] = decidedRows(first, held, READER);
  assert.equal(a.status, "RESOLVED");
  assert.equal(b.status, "DISMISSED");
  assert.equal(b.decider?.username, "eu");
  assert.deepEqual(decidedCounts(first, held, counts, 0, ME), {
    counts: { ...counts, OPEN: 0, DISMISSED: 1 },
    mine: 0,
  });
  // On "Abertas" the first read no longer has the resolved card at all, and
  // the dismissed one stays out of it.
  const open = decidedRows([report({ id: B })], held, READER).filter((row) =>
    belongsToQueue(DEFAULT_QUEUE_STATE, row, ME),
  );
  assert.deepEqual(open, []);
});

test("a read that already says a decision is drawn as the server says it", () => {
  // Another moderator had taken the report and the reader resolved it: the
  // server keeps the one who took it, which the decision cannot know.
  const decisions = decide("RESOLVED");
  const read = [
    report({
      status: "RESOLVED",
      reviewed_by: SOMEONE,
      reviewer: OTHER,
      decided_by: ME,
      decider: READER,
      reviewed_at: "2026-10-02T00:00:05.000Z",
    }),
  ];
  const [row] = decidedRows(read, decisions, READER);
  assert.equal(row, read[0]);
  const counts = { ...COUNTS, OPEN: 0, RESOLVED: 1 };
  assert.deepEqual(decidedCounts(read, decisions, counts, 0, ME), {
    counts,
    mine: 0,
  });
  // A take is said only by a read with the reader reviewing it: taking a
  // report over from another moderator is still drawn over their REVIEWING.
  const theirs = [
    report({ status: "REVIEWING", reviewed_by: SOMEONE, reviewer: OTHER }),
  ];
  const taken = decidedRows(theirs, decide("REVIEWING"), READER)[0];
  assert.equal(taken.reviewed_by, ME);
  assert.equal(
    decidedCounts(
      theirs,
      decide("REVIEWING"),
      { ...COUNTS, OPEN: 0, REVIEWING: 1 },
      0,
      ME,
    ).mine,
    1,
  );
});

test("a take-over by somebody else is not drawn as the reader's", () => {
  // The reader took it over from another moderator, and then a third took
  // it over in turn. A take-over leaves the status at REVIEWING, which is
  // what the reader's decision was made from, so the card kept naming the
  // reader and offered "Devolver à fila" on the third moderator's report.
  const decisions = settled(decide("REVIEWING"));
  const later = [
    report({ status: "REVIEWING", reviewed_by: THIRD_ID, reviewer: THIRD }),
  ];
  const [row] = decidedRows(later, decisions, READER);
  assert.equal(row.reviewed_by, THIRD_ID);
  assert.equal(row.reviewer?.username, "terceira");
  const mineView = {
    ...DEFAULT_QUEUE_STATE,
    status: "REVIEWING" as const,
    mine: true,
  };
  assert.equal(belongsToQueue(mineView, row, ME), false);
  // And the counts are the server's again.
  const counts = { ...COUNTS, OPEN: 0, REVIEWING: 1 };
  assert.deepEqual(decidedCounts(later, decisions, counts, 0, ME), {
    counts,
    mine: 0,
  });
});

test("a report released by somebody else is back in Abertas", () => {
  // The decision landed, then another moderator released it to the queue:
  // OPEN again, the status it was decided from.
  const decisions = settled(decide("REVIEWING"));
  const released = [report()];
  const [row] = decidedRows(released, decisions, READER);
  assert.equal(row.status, "OPEN");
  assert.equal(row.reviewed_by, null);
  assert.equal(belongsToQueue(DEFAULT_QUEUE_STATE, row, ME), true);
});

test("a decision the database did nothing with does not outlive the next read", () => {
  // A removal of something already down changed nothing, so the report is
  // still OPEN on the server. The read after the refresh says so.
  const decisions = decide("RESOLVED");
  const unchanged = [report()];
  assert.equal(decidedRows(unchanged, decisions, READER)[0].status, "RESOLVED");
  assert.equal(
    decidedRows(unchanged, settled(decisions), READER)[0].status,
    "OPEN",
  );
});

test("the refresh after a refused decision shows the report as it is", () => {
  // The reader released it (drawn OPEN), somebody else took it, and the
  // reader's "Assumir" came back 409. The refresh it asked for has the
  // report under review by the other moderator, and that is what is drawn.
  const theirs = [
    report({ status: "REVIEWING", reviewed_by: ME, reviewer: READER }),
  ];
  const decisions = decide("OPEN");
  assert.equal(decidedRows(theirs, decisions, READER)[0].status, "OPEN");
  const refreshed = [
    report({ status: "REVIEWING", reviewed_by: SOMEONE, reviewer: OTHER }),
  ];
  const [row] = decidedRows(refreshed, settled(decisions), READER);
  assert.equal(row.status, "REVIEWING");
  assert.equal(row.reviewed_by, SOMEONE);
});

test("the console offers a decision only where the database would take it", () => {
  // `moderate_report` (0118): nobody decides a report about themselves, a
  // moderator only reports about ordinary accounts, an admin any other.
  const me = "00000000-0000-4000-8000-00000000f001";
  const other = "00000000-0000-4000-8000-00000000f002";
  const about = (target: string | null) => ({ target_profile_id: target });
  for (const actor of ["MODERATOR", "ADMIN"] as const) {
    assert.equal(mayDecideReport(about(me), "USER", me, actor), false, actor);
    assert.equal(mayDecideReport(about(other), "USER", me, actor), true, actor);
    // An account that is gone names nobody to protect.
    assert.equal(mayDecideReport(about(null), null, me, actor), true, actor);
  }
  assert.equal(
    mayDecideReport(about(other), "MODERATOR", me, "MODERATOR"),
    false,
  );
  assert.equal(mayDecideReport(about(other), "ADMIN", me, "MODERATOR"), false);
  // Somebody has to decide a report about an admin, and nobody outranks one.
  assert.equal(mayDecideReport(about(other), "ADMIN", me, "ADMIN"), true);
  assert.equal(mayDecideReport(about(other), "MODERATOR", me, "ADMIN"), true);
  // A role the console could not read is left to the database to answer.
  assert.equal(mayDecideReport(about(other), null, me, "MODERATOR"), true);
});
