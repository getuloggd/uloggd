import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_QUEUE_STATE,
  addressBase,
  addressCase,
  caseStatusParam,
  chosenAfterRead,
  cleanHandle,
  effectiveSort,
  heldDecisions,
  mayDecideReport,
  parseQueueState,
  queueFiltered,
  queueSearch,
  stillOnTheirWay,
  withDecision,
  type ChosenCase,
  type QueueDecision,
} from "@/features/moderation/queue-filters";

/**
 * The console's whole view lives in the address bar, so a reload, a link
 * handed to a colleague and the loading skeleton land on the same place.
 * These hold the round trip and the defaults that keep a plain link plain.
 */

const CASE = "REVIEW:4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";
const REPORT = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";

test("an empty address is the open queue, by priority", () => {
  const state = parseQueueState(new URLSearchParams());
  assert.deepEqual(state, DEFAULT_QUEUE_STATE);
  // Open work by priority, so a report about a child is never under forty
  // spoilers; the old queue read the oldest first.
  assert.equal(effectiveSort(state), "priority");
  assert.equal(caseStatusParam(state), "OPEN");
  assert.equal(queueSearch(state), "");
});

test("every part of the view survives the round trip", () => {
  const address = `?view=audit&status=DISMISSED&case=${encodeURIComponent(CASE)}&reason=SPOILER&kind=REVIEW&sort=oldest&find=ana&page=3&q=ana&audit=2&by=0f9c2a54-7d0b-4c49-9a43-2d1f1c1f6b6a&action=USER_BANNED&who=bob`;
  const state = parseQueueState(new URLSearchParams(address));
  assert.equal(state.view, "audit");
  assert.equal(state.status, "DISMISSED");
  assert.equal(state.caseKey, CASE);
  assert.equal(state.reason, "SPOILER");
  assert.equal(state.kind, "REVIEW");
  assert.equal(state.sort, "oldest");
  assert.equal(state.find, "ana");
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
      "view=nope&status=SOON&reason=RUDE&kind=GAME&sort=random&page=-4&audit=abc&by=not-a-uuid&action=DELETED&case=GAME:4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a",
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
  assert.equal(state.caseKey, null);
  assert.equal(
    parseQueueState(new URLSearchParams("case=REVIEW:42")).caseKey,
    null,
  );
});

test("closed cases read newest first unless somebody chose otherwise", () => {
  const sort = (
    status: "OPEN" | "REVIEWING" | "RESOLVED" | "ALL",
    extra = {},
  ) => effectiveSort({ status, mine: false, sort: null, ...extra });
  assert.equal(sort("RESOLVED"), "newest");
  assert.equal(sort("ALL"), "newest");
  assert.equal(sort("REVIEWING"), "priority");
  assert.equal(sort("OPEN", { mine: true }), "priority");
  assert.equal(sort("OPEN", { sort: "newest" }), "newest");
  assert.equal(sort("RESOLVED", { sort: "priority" }), "priority");
});

test("only the queue's own filters count as narrowing it", () => {
  assert.equal(queueFiltered(DEFAULT_QUEUE_STATE), false);
  assert.equal(
    queueFiltered({
      ...DEFAULT_QUEUE_STATE,
      status: "RESOLVED",
      page: 4,
      caseKey: CASE,
    }),
    false,
  );
  assert.equal(queueFiltered({ ...DEFAULT_QUEUE_STATE, reason: "SPAM" }), true);
  // A name looked for narrows it like a reason does.
  assert.equal(queueFiltered({ ...DEFAULT_QUEUE_STATE, find: "ana" }), true);
  // One too short to look for narrows nothing: the page reads the whole
  // queue for it, and "Limpar filtros" was offered over it.
  for (const find of ["😀", "a", "@a", " "])
    assert.equal(queueFiltered({ ...DEFAULT_QUEUE_STATE, find }), false, find);
  assert.equal(queueFiltered({ ...DEFAULT_QUEUE_STATE, find: "😀😀" }), true);
});

test("'Meus' is a part of the open cases, and says so once", () => {
  const state = parseQueueState(new URLSearchParams("mine=1&status=RESOLVED"));
  // The database reads the reader's cases among the open ones whatever the
  // status says, so the state carries the tab that is true of them.
  assert.equal(state.mine, true);
  assert.equal(state.status, "OPEN");
  assert.equal(caseStatusParam(state), "MINE");
  assert.equal(effectiveSort(state), "priority");
  assert.equal(queueSearch(state), "?mine=1");
  assert.deepEqual(parseQueueState(new URLSearchParams("?mine=1")), state);
  // The database's own word for it reads the same.
  assert.deepEqual(parseQueueState(new URLSearchParams("status=MINE")), state);
  // Anything but 1 is the plain queue.
  assert.equal(parseQueueState(new URLSearchParams("mine=yes")).mine, false);
});

test("'Em análise' is a tab of its own, of the open cases somebody took", () => {
  const state = parseQueueState(new URLSearchParams("status=REVIEWING"));
  assert.equal(state.status, "REVIEWING");
  assert.equal(caseStatusParam(state), "REVIEWING");
  assert.equal(queueSearch(state), "?status=REVIEWING");
});

test("a report opened from the audit log keeps the tab it came from", () => {
  const state = parseQueueState(
    new URLSearchParams(`status=RESOLVED&report=${REPORT.toUpperCase()}`),
  );
  assert.equal(state.report, REPORT);
  assert.equal(state.status, "RESOLVED");
  assert.equal(queueSearch(state), `?status=RESOLVED&report=${REPORT}`);
  // The report's case opens beside the list whatever the list shows, so the
  // list keeps the reader's own tab, "Meus" included, and a malformed id is
  // no report at all.
  const both = parseQueueState(new URLSearchParams(`mine=1&report=${REPORT}`));
  assert.equal(both.mine, true);
  assert.equal(both.report, REPORT);
  assert.equal(
    parseQueueState(new URLSearchParams("report=not-a-uuid")).report,
    null,
  );
});

test("a case is named the way the database names it", () => {
  const upper = parseQueueState(
    new URLSearchParams(`case=review:${REPORT.toUpperCase()}`),
  );
  assert.equal(upper.caseKey, CASE);
  const deleted = parseQueueState(new URLSearchParams(`case=REPORT:${REPORT}`));
  assert.equal(deleted.caseKey, `REPORT:${REPORT}`);
});

test("a handle is matched without its @ and at most 32 characters", () => {
  assert.equal(cleanHandle("  @@Ana "), "Ana");
  assert.equal(cleanHandle("x".repeat(40)).length, 32);
  assert.equal(parseQueueState(new URLSearchParams("find=@@ana")).find, "ana");
});

/*
 * The console draws its own decisions over the server's read until a read
 * taken after all of them has landed. The case-level drawing is tested in
 * cases.test.mts; these hold the holding itself.
 */

function decide(
  status: QueueDecision["status"],
  earlier: ReadonlyMap<string, QueueDecision> = new Map(),
  id = CASE,
) {
  return withDecision(earlier, id, {
    status,
    note: null,
    at: "2026-10-02T00:00:00.000Z",
  });
}

test("decisions are held until a read taken after them is on screen", () => {
  const other = "PROFILE:7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
  const decisions = decide("DISMISSED", decide("RESOLVED"), other);
  assert.equal(decisions.size, 2);
  // Both committed at 2026-10-02T00:00:00Z. A read from before them (the
  // page on screen, or one already on its way) cannot say them: held, and
  // the same map back, so the console's render can tell nothing changed.
  assert.equal(heldDecisions(decisions, "2026-10-01T23:59:59.000Z"), decisions);
  // A read with no time on it lets nothing go.
  assert.equal(heldDecisions(decisions, null), decisions);
  const none = new Map<string, QueueDecision>();
  assert.equal(heldDecisions(none, "2026-10-03T00:00:00.000Z"), none);
  // A read started after them says them: let go.
  assert.equal(heldDecisions(decisions, "2026-10-02T00:00:00.500Z").size, 0);
  // Only the ones the read is newer than.
  const later = withDecision(decisions, CASE, {
    status: "OPEN",
    note: null,
    at: "2026-10-02T00:00:01.000Z",
  });
  assert.deepEqual(
    [...heldDecisions(later, "2026-10-02T00:00:00.500Z").keys()],
    [CASE],
  );
  // A later decision about the same case replaces the earlier one.
  assert.equal(decide("OPEN", decide("REVIEWING")).get(CASE)?.status, "OPEN");
});

test("a decision the server gave no time for waits for the next read, not a clock", () => {
  // An answer without `at` (the build before, during a deploy) was timed by
  // the browser's clock, which may be minutes off the server's: ahead, it
  // held the decision over reads that said otherwise; behind, it let a read
  // from before it bring the case back. Now it waits for any read after the
  // one on screen when it was decided.
  const onScreen = "2026-10-02T00:00:00.000Z";
  const untimed = withDecision(new Map(), CASE, {
    status: "RESOLVED",
    note: null,
    at: null,
    readBefore: onScreen,
  });
  // That read drawn again: held, and the same map back.
  assert.equal(heldDecisions(untimed, onScreen), untimed);
  // Any read after it: let go.
  assert.equal(heldDecisions(untimed, "2026-10-02T00:00:05.000Z").size, 0);
  // Decided over a read with no time (the build before): the first read
  // that has one lets it go, and one without lets nothing go.
  const first = withDecision(new Map(), CASE, {
    status: "RESOLVED",
    note: null,
    at: null,
  });
  assert.equal(heldDecisions(first, null), first);
  assert.equal(heldDecisions(first, onScreen).size, 0);
  // A timed decision beside it keeps its own rule.
  const both = withDecision(
    untimed,
    "PROFILE:7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    {
      status: "DISMISSED",
      note: null,
      at: "2026-10-02T00:00:10.000Z",
    },
  );
  assert.deepEqual(
    [...heldDecisions(both, "2026-10-02T00:00:05.000Z").keys()],
    ["PROFILE:7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d"],
  );
});

// --- the case open, and the addresses built around it -------------------------------

const PICKED = "PROFILE:7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

test("the address names its case, or the case of the report it named", () => {
  assert.equal(addressCase({ caseKey: CASE, report: null }, null), CASE);
  // An audit line names a report; the page reads which case it belongs to.
  assert.equal(addressCase({ caseKey: null, report: REPORT }, CASE), CASE);
  assert.equal(addressCase({ caseKey: null, report: REPORT }, null), null);
  // A case the page read for some other address is not this one's.
  assert.equal(addressCase({ caseKey: null, report: null }, CASE), null);
});

test("every address is built over the case just picked", () => {
  // The address still names the case before; the reader picked another and
  // clicked a tab before the pick's read landed. Built from the address
  // alone, the tab named the case before and its navigation replaced the
  // pick's: the pick stayed drawn, waiting for a read nothing would make.
  const live: typeof DEFAULT_QUEUE_STATE = {
    ...DEFAULT_QUEUE_STATE,
    caseKey: CASE,
  };
  const over = addressBase(live, { key: PICKED, sent: true });
  const tab = parseQueueState(
    new URLSearchParams(queueSearch({ ...over, status: "REVIEWING" })),
  );
  assert.equal(tab.caseKey, PICKED);
  assert.equal(tab.status, "REVIEWING");
  // A step still waiting rides on it the same way.
  assert.equal(addressBase(live, { key: PICKED, sent: false }).caseKey, PICKED);
  // A case just closed stays closed in the next address.
  assert.equal(addressBase(live, { key: null, sent: true }).caseKey, null);
  // A pick takes the place of a report the address named.
  const fromAudit = { ...DEFAULT_QUEUE_STATE, report: REPORT };
  const picked = addressBase(fromAudit, { key: PICKED, sent: true });
  assert.equal(picked.report, null);
  assert.equal(picked.caseKey, PICKED);
  // Nothing picked: the address as it is.
  assert.equal(addressBase(live, null), live);
});

test("a pick lets go when the address says it, or when its navigation was replaced", () => {
  const nothing = { read: false, moved: false };
  const read = { read: true, moved: false };
  const moved = { read: false, moved: true };
  const sent: ChosenCase = { key: PICKED, sent: true };
  // The address says it: done, read or not.
  assert.equal(chosenAfterRead(sent, PICKED, read), null);
  assert.equal(chosenAfterRead(sent, PICKED, nothing), null);
  assert.equal(chosenAfterRead(sent, PICKED, moved), null);
  // On its way: kept, the same pick back.
  assert.equal(chosenAfterRead(sent, CASE, nothing), sent);
  // A read that lands without it after it was sent: its navigation was
  // replaced, and the address is the truth again. It used to keep the case
  // loading for ever.
  assert.equal(chosenAfterRead(sent, CASE, read), null);
  // An address that moved without it was written by somebody else (the
  // back button drawing the page it had, which reads nothing new).
  assert.equal(chosenAfterRead(sent, CASE, moved), null);
  // A keyboard step whose write still waits is kept, whatever lands
  // meanwhile: the poll's refresh, or the case stepped from arriving in the
  // address (written when the stepping last paused).
  const waiting: ChosenCase = { key: PICKED, sent: false };
  assert.equal(chosenAfterRead(waiting, CASE, read), waiting);
  assert.equal(chosenAfterRead(waiting, CASE, nothing), waiting);
  assert.equal(
    chosenAfterRead(waiting, CASE, { read: true, moved: true }),
    waiting,
  );
  // Closing a case: let go once the address names none.
  const closing: ChosenCase = { key: null, sent: true };
  assert.equal(chosenAfterRead(closing, CASE, nothing), closing);
  assert.equal(chosenAfterRead(closing, null, nothing), null);
  assert.equal(chosenAfterRead(null, CASE, read), null);
});

/**
 * Recorded in a trace: "Denúncias" clicked (its navigation names the case
 * open then), another case picked 75 ms later, and the section's read landed
 * between the pick and the pick's own read. The router hands a navigation
 * its page at once and streams the read, so nothing replaces it. The console
 * let go of the pick, drew the case before again, and "Descartar" clicked in
 * that gap dismissed the case before, with the note half written on it.
 */
test("a read asked for before the pick does not take it back", () => {
  const before = queueSearch({ ...DEFAULT_QUEUE_STATE, caseKey: CASE }).slice(
    1,
  );
  const accounts = queueSearch({
    ...DEFAULT_QUEUE_STATE,
    view: "accounts",
    caseKey: CASE,
    q: "someone",
  }).slice(1);
  const reports = queueSearch({
    ...DEFAULT_QUEUE_STATE,
    caseKey: CASE,
    q: "someone",
  }).slice(1);
  const picked = queueSearch({
    ...DEFAULT_QUEUE_STATE,
    caseKey: PICKED,
    q: "someone",
  }).slice(1);
  // On screen: the accounts view; on its way: the section clicked.
  const sent: ChosenCase = {
    key: PICKED,
    sent: true,
    behind: [accounts, reports],
  };
  // The section's read lands, naming the case before: kept.
  assert.equal(
    chosenAfterRead(sent, CASE, { read: true, moved: true, address: reports }),
    sent,
  );
  // A refresh of the address on screen when it was picked (the poll, or a
  // decision's) lands without moving it: kept.
  assert.equal(
    chosenAfterRead(sent, CASE, {
      read: true,
      moved: false,
      address: accounts,
    }),
    sent,
  );
  // Its own read lets go of it.
  assert.equal(
    chosenAfterRead(sent, PICKED, { read: true, moved: true, address: picked }),
    null,
  );
  // An address nobody here had sent (the back button, a link) still takes
  // its place, read or not.
  assert.equal(
    chosenAfterRead(sent, CASE, { read: false, moved: true, address: before }),
    null,
  );
  assert.equal(
    chosenAfterRead(sent, CASE, { read: true, moved: true, address: before }),
    null,
  );
  // Without a record of what it was sent over, as before.
  const bare: ChosenCase = { key: PICKED, sent: true };
  assert.equal(
    chosenAfterRead(bare, CASE, { read: true, moved: true, address: reports }),
    null,
  );
  // A step still waiting is kept whatever lands, as before.
  const waiting: ChosenCase = { key: PICKED, sent: false };
  assert.equal(
    chosenAfterRead(waiting, CASE, {
      read: true,
      moved: true,
      address: before,
    }),
    waiting,
  );
});

test("an address on screen is no longer on its way, nor any sent before it", () => {
  assert.deepEqual(stillOnTheirWay(["a", "b", "c"], "b"), ["c"]);
  assert.deepEqual(stillOnTheirWay(["a", "b", "c"], "c"), []);
  // Sent twice: the first of them is the one that landed.
  assert.deepEqual(stillOnTheirWay(["a", "b", "a"], "a"), ["b", "a"]);
  // Somebody else's address (the back button) leaves the list as it was.
  const sending = ["a", "b"];
  assert.equal(stillOnTheirWay(sending, "z"), sending);
  assert.deepEqual(stillOnTheirWay([], "a"), []);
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
