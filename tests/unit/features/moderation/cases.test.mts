import assert from "node:assert/strict";
import test from "node:test";
import { commentFirstLine } from "@/features/comments/comment-text";
import { caseKeyFor, parseCaseKey } from "@/features/moderation/case-key";
import {
  authorStanding,
  caseBelongsToQueue,
  caseOutcomes,
  caseRefusal,
  caseStatusLabel,
  caseTitle,
  decidedCases,
  historyRuns,
  isOverdue,
  priorityLabel,
  priorityLevel,
  priorityPhrase,
  reasonSummary,
  removalForCase,
  reporterOftenDismissed,
  reporterRecord,
  reportsToDecide,
  shortAge,
  shortDuration,
  spoilerForCase,
} from "@/features/moderation/cases";
import {
  DEFAULT_QUEUE_STATE,
  heldDecisions,
  withDecision,
  type QueueDecision,
} from "@/features/moderation/queue-filters";
import { moderationActionCountLabel } from "@/features/moderation/moderation";
import type {
  CaseHistoryLine,
  CaseReport,
  ModerationCase,
  ModerationParty,
} from "@/features/moderation/types";

/**
 * A case is every report about the same thing. These hold how the console
 * names cases, grades and ages them, which reports a decision about one is
 * made of, and how this session's decisions are drawn over the server's read
 * until a read taken after them lands: the same rules the report cards had,
 * moved to the case.
 */

const ID = "4c2d8f1a-9b7e-4d3c-8a2b-1f0e9d8c7b6a";
const KEY = `REVIEW:${ID}`;
const ME = "0f9c2a54-7d0b-4c49-9a43-2d1f1c1f6b6a";
const SOMEONE = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const THIRD_ID = "9b8a7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d";
const R1 = "00000000-0000-4000-8000-0000000000a1";
const R2 = "00000000-0000-4000-8000-0000000000a2";
const R3 = "00000000-0000-4000-8000-0000000000a3";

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
const THIRD = party(THIRD_ID, "terceira");

function item(patch: Partial<ModerationCase> = {}): ModerationCase {
  return {
    case_key: KEY,
    content_type: "REVIEW",
    content_id: ID,
    target_profile_id: "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
    status: "OPEN",
    open_count: 2,
    report_count: 2,
    reporter_count: 2,
    reasons: [{ reason: "HARASSMENT", count: 2 }],
    critical: false,
    priority: 53,
    priority_level: "high",
    first_reported_at: "2026-10-01T00:00:00.000Z",
    last_reported_at: "2026-10-01T02:00:00.000Z",
    claimed_by: null,
    claimed_by_me: false,
    report_ids: [R1, R2],
    report_statuses: ["OPEN", "OPEN"],
    decided_at: null,
    target: {
      kind: "REVIEW",
      id: ID,
      exists: true,
      game_slug: "super-mario-bros",
      game_name: "Super Mario Bros.",
    },
    author: party("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d", "diego"),
    author_open_cases: 0,
    author_upheld_90d: 0,
    ...patch,
  };
}

function decide(
  status: QueueDecision["status"],
  earlier: ReadonlyMap<string, QueueDecision> = new Map(),
  key = KEY,
) {
  return withDecision(earlier, key, {
    status,
    note: null,
    at: "2026-10-02T00:00:00.000Z",
  });
}

/** A read started after every decision (made at 2026-10-02) has landed. */
const settled = (decisions: Map<string, QueueDecision>) =>
  heldDecisions(decisions, "2026-10-02T00:00:05.000Z");
const OPEN_TAB = DEFAULT_QUEUE_STATE;
const MINE_TAB = { ...DEFAULT_QUEUE_STATE, mine: true };

// --- keys -------------------------------------------------------------------

test("a case is named by its content, or by the account", () => {
  assert.equal(parseCaseKey(`review:${ID.toUpperCase()}`)?.key, KEY);
  assert.equal(parseCaseKey(`PROFILE:${ID}`)?.kind, "PROFILE");
  assert.equal(parseCaseKey(`REPORT:${ID}`)?.kind, "REPORT");
  for (const bad of ["", `GAME:${ID}`, "REVIEW:123", `REVIEW ${ID}`, null])
    assert.equal(parseCaseKey(bad), null, String(bad));
  // The database's own rule (private.moderation_case_key).
  const report = {
    id: R1,
    content_type: null,
    content_id: null,
    target_profile_id: ID,
  };
  assert.equal(caseKeyFor(report), `PROFILE:${ID}`);
  assert.equal(
    caseKeyFor({
      ...report,
      content_type: "PROFILE_COMMENT",
      content_id: SOMEONE,
    }),
    `PROFILE_COMMENT:${SOMEONE}`,
  );
  // About an account since deleted: a case of its own.
  assert.equal(
    caseKeyFor({ ...report, target_profile_id: null }),
    `REPORT:${R1}`,
  );
});

// --- priority, reasons, age ----------------------------------------------------

test("only the four levels exist, and each is said in three languages", () => {
  assert.equal(priorityLevel("critical"), "critical");
  assert.equal(priorityLevel("urgent"), "normal");
  assert.equal(priorityLevel(null), "normal");
  for (const level of ["critical", "high", "normal", "low"] as const)
    for (const lang of ["pt-BR", "en", "es"] as const) {
      assert.ok(priorityLabel(level, lang).length > 2, `${level} ${lang}`);
      assert.ok(priorityPhrase(level, lang).length > 6);
    }
  assert.equal(priorityPhrase("high", "pt-BR"), "Prioridade alta");
  assert.equal(priorityPhrase("critical", "en"), "Critical priority");
});

test("the worst reason leads, and the others are counted", () => {
  const summary = reasonSummary(
    [
      { reason: "VIOLENCE", count: 1 },
      { reason: "SPAM", count: 3 },
      { reason: "OTHER", count: 1 },
    ],
    "pt-BR",
  );
  assert.equal(summary.label, "Violência");
  assert.equal(summary.more, 2);
  assert.equal(reasonSummary([], "en").more, 0);
});

test("ages fit a column, and a day without a decision is overdue", () => {
  const now = Date.parse("2026-10-12T12:00:00.000Z");
  const at = (ms: number) => new Date(now - ms).toISOString();
  assert.equal(shortAge(at(5_000), now, "pt-BR"), "agora");
  assert.equal(shortAge(at(12 * 60_000), now, "en"), "12 min");
  assert.equal(shortAge(at(3 * 3_600_000), now, "es"), "3 h");
  assert.equal(shortAge(at(4 * 86_400_000), now, "pt-BR"), "4 d");
  assert.equal(shortAge(at(21 * 86_400_000), now, "pt-BR"), "3 sem");
  assert.equal(shortAge(at(21 * 86_400_000), now, "en"), "3 wk");
  assert.equal(shortDuration(200 * 86_400, "pt-BR"), "6 meses");
  assert.equal(isOverdue(at(23 * 3_600_000), now), false);
  assert.equal(isOverdue(at(25 * 3_600_000), now), true);
});

test("a case is titled by the thing it is about", () => {
  assert.equal(caseTitle(item(), "pt-BR"), "Avaliação de Super Mario Bros.");
  assert.equal(caseTitle(item(), "en"), "Review of Super Mario Bros.");
  // A slug alone still reads as a name.
  assert.equal(
    caseTitle(
      item({
        target: { kind: "REVIEW", id: ID, exists: true, game_slug: "hades-ii" },
      }),
      "es",
    ),
    "Reseña de Hades II",
  );
  // A comment is Markdown: its words, never its markers, and a spoiler an
  // ellipsis. The console's read works them out on the server
  // (`excerpt_words`, from `commentFirstLine`), and the title quotes them.
  const said = (excerpt: string) =>
    caseTitle(
      item({
        content_type: "CONTENT_COMMENT",
        target: {
          kind: "CONTENT_COMMENT",
          id: ID,
          exists: true,
          excerpt,
          excerpt_words: commentFirstLine(excerpt),
        },
      }),
      "pt-BR",
    );
  assert.equal(said("primeira linha\nsegunda"), "“primeira linha”");
  assert.equal(said("**primeira** `linha`\nsegunda"), "“primeira linha”");
  assert.equal(said("o fim é ||o pai||"), "“o fim é …”");
  assert.equal(said("um **negrito\nem duas linhas**"), "“um …”");
  // The words, never the Markdown: without them the case is "Comentário".
  assert.equal(
    caseTitle(
      item({
        content_type: "PROFILE_COMMENT",
        target: {
          kind: "PROFILE_COMMENT",
          id: ID,
          exists: true,
          excerpt: "**primeira** linha",
        },
      }),
      "pt-BR",
    ),
    "Comentário",
  );
  const profile = item({
    content_type: "PROFILE",
    target: {
      kind: "PROFILE",
      id: ID,
      exists: true,
      username: "ana",
      title: null,
    },
  });
  assert.equal(caseTitle(profile, "en"), "@ana");
  // An account since deleted names nobody.
  assert.equal(
    caseTitle(
      {
        ...profile,
        target: { kind: "PROFILE", id: null, exists: false },
        author: null,
      },
      "pt-BR",
    ),
    "Conta excluída",
  );
});

test("a case says who has it, or how it ended", () => {
  assert.equal(caseStatusLabel(item(), "pt-BR"), "Aberto");
  assert.equal(
    caseStatusLabel(item({ claimed_by: OTHER }), "pt-BR"),
    "Em análise",
  );
  assert.equal(
    caseStatusLabel(item({ claimed_by: READER, claimed_by_me: true }), "en"),
    "Yours to review",
  );
  assert.equal(
    caseStatusLabel(item({ status: "DISMISSED" }), "es"),
    "Descartado",
  );
});

// --- who ------------------------------------------------------------------------

test("a reporter's word is weighed by their record, never dropped", () => {
  assert.equal(
    reporterRecord({ filed: 12, resolved: 9, dismissed: 2 }, "pt-BR"),
    "12 denúncias · 9 procedentes · 2 descartadas",
  );
  assert.equal(
    reporterRecord({ filed: 1, resolved: 0, dismissed: 1 }, "en"),
    "1 report · 0 upheld · 1 dismissed",
  );
  assert.equal(reporterRecord(null, "es"), null);
  assert.equal(
    reporterOftenDismissed({ filed: 4, resolved: 1, dismissed: 3 }),
    true,
  );
  // Two dismissed is not a pattern.
  assert.equal(
    reporterOftenDismissed({ filed: 2, resolved: 0, dismissed: 2 }),
    false,
  );
  assert.equal(
    reporterOftenDismissed({ filed: 20, resolved: 15, dismissed: 5 }),
    false,
  );
});

test("the author's standing counts suspensions, not the unbans that ended them", () => {
  const standing = authorStanding({
    profile_id: ID,
    username: "diego",
    display_name: null,
    avatar_url: null,
    role: "USER",
    verified: false,
    created_at: "2026-01-01T00:00:00.000Z",
    account_age_days: 284,
    suspended: true,
    banned_at: "2026-10-01T00:00:00.000Z",
    banned_until: "2026-10-20T00:00:00.000Z",
    ban_reason: "spam",
    warning_count: 2,
    ban_count: 1,
    unban_count: 1,
    removal_count: 3,
    upheld_90d: 4,
    reports_received: 9,
    open_reports_against: 2,
  });
  assert.equal(standing?.suspensions, 1);
  assert.equal(standing?.warnings, 2);
  assert.equal(standing?.suspendedUntil, "2026-10-20T00:00:00.000Z");
  assert.equal(standing?.upheld90d, 4);
  assert.equal(authorStanding(null), null);
});

// --- what a decision touches ---------------------------------------------------------

test("a decision names every open report of the case, each as it was seen", () => {
  // From the row: `report_statuses` beside `report_ids`.
  const row = item({
    report_statuses: ["OPEN", "REVIEWING"],
    claimed_by: OTHER,
  });
  assert.deepEqual(reportsToDecide(row, null, "RESOLVED", ME), [
    { report: R1, expected: "OPEN" },
    { report: R2, expected: "REVIEWING" },
  ]);
  // From the open case, where who took each report is known: taking skips
  // what the reader holds, releasing hands back only that.
  const report = (
    id: string,
    status: string,
    reviewer: ModerationParty = null,
  ): CaseReport => ({
    id,
    reason: "SPAM",
    details: null,
    status,
    created_at: "2026-10-01T00:00:00.000Z",
    updated_at: null,
    moderator_note: null,
    reviewed_at: null,
    reviewer,
    decider: null,
    decided_at: null,
    reporter: null,
    reporter_stats: null,
  });
  const reports = [
    report(R1, "REVIEWING", READER),
    report(R2, "OPEN"),
    report(R3, "DISMISSED"),
  ];
  assert.deepEqual(reportsToDecide(row, reports, "REVIEWING", ME), [
    { report: R2, expected: "OPEN" },
  ]);
  assert.deepEqual(reportsToDecide(row, reports, "OPEN", ME), [
    { report: R1, expected: "REVIEWING" },
  ]);
  assert.deepEqual(
    reportsToDecide(row, reports, "DISMISSED", ME).map((one) => one.report),
    [R1, R2],
  );
});

test("a bulk answer is gathered per case", () => {
  const owners = new Map([
    [R1, "A"],
    [R2, "A"],
    [R3, "B"],
  ]);
  const outcomes = caseOutcomes(owners, [
    { report: R1, ok: true, current: null, gone: false, refused: false },
    {
      report: R2,
      ok: false,
      current: "DISMISSED",
      gone: false,
      refused: false,
    },
    { report: R3, ok: false, current: null, gone: true, refused: false },
  ]);
  assert.deepEqual(outcomes.get("A"), {
    done: [R1],
    total: 2,
    conflicts: ["DISMISSED"],
    gone: 0,
    refused: 0,
  });
  assert.equal(outcomes.get("B")?.gone, 1);
  assert.equal(outcomes.get("B")?.done.length, 0);
});

test("a release of a report somebody took over is said as a conflict", () => {
  // "Devolver à fila" on a report another moderator took over meanwhile:
  // the database refuses it with 55006 and the status it is in, which the
  // route answers as a report not moved, with that status.
  const owners = new Map([[R1, "A"]]);
  const takenOver = caseOutcomes(owners, [
    {
      report: R1,
      ok: false,
      current: "REVIEWING",
      gone: false,
      refused: false,
    },
  ]).get("A");
  assert.deepEqual(takenOver?.conflicts, ["REVIEWING"]);
  assert.equal(caseRefusal(takenOver), "conflict");
  // The others, for comparison: out of reach, gone, and gone beside a
  // conflict (somebody moved what is left).
  assert.equal(
    caseRefusal(
      caseOutcomes(owners, [
        { report: R1, ok: false, current: null, gone: false, refused: true },
      ]).get("A"),
    ),
    "out_of_reach",
  );
  assert.equal(
    caseRefusal(
      caseOutcomes(owners, [
        { report: R1, ok: false, current: null, gone: true, refused: false },
      ]).get("A"),
    ),
    "gone",
  );
  const two = new Map([
    [R1, "A"],
    [R2, "A"],
  ]);
  assert.equal(
    caseRefusal(
      caseOutcomes(two, [
        { report: R1, ok: false, current: null, gone: true, refused: false },
        {
          report: R2,
          ok: false,
          current: "REVIEWING",
          gone: false,
          refused: false,
        },
      ]).get("A"),
    ),
    "conflict",
  );
});

// --- the case's history ----------------------------------------------------------------

function line(
  id: number,
  action: string,
  at: string,
  patch: Partial<CaseHistoryLine> = {},
): CaseHistoryLine {
  return {
    id: `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`,
    moderator_id: ME,
    moderator_username: "eu",
    moderator_display_name: "Eu",
    moderator_avatar_url: null,
    moderator_deleted: false,
    target_profile_id: SOMEONE,
    target_username: "alguem",
    target_display_name: null,
    target_avatar_url: null,
    report_id: null,
    action,
    reason: null,
    metadata: null,
    created_at: at,
    content: null,
    count: 1,
    report_ids: [],
    ...patch,
  };
}

test("the history's folded lines keep their count, and a decision in parts adds up", () => {
  const t = "2026-10-02T12:00:00.000Z";
  const runs = (lines: CaseHistoryLine[]) =>
    historyRuns(lines).map((run) => `${run.line.action}x${run.count}`);
  // The database folds what one decision wrote in one instant: a warning
  // over 130 reports reads as the warning and one line of 130, in its order
  // (the action first). Nothing turns 130 back into one, or counts it twice.
  assert.deepEqual(
    runs([
      line(1, "USER_WARNED", t),
      line(2, "REPORT_RESOLVED", t, { count: 130 }),
      line(3, "REPORT_REVIEWING", "2026-10-02T11:50:00.000Z", { count: 40 }),
    ]),
    ["USER_WARNEDx1", "REPORT_RESOLVEDx130", "REPORT_REVIEWINGx40"],
  );
  // A bulk decision goes in calls of 100, each its own instant: the parts
  // are one line, their counts added.
  assert.deepEqual(
    runs([
      line(1, "REPORT_RESOLVED", "2026-10-02T12:00:01.200Z", { count: 30 }),
      line(2, "REPORT_RESOLVED", t, { count: 100 }),
    ]),
    ["REPORT_RESOLVEDx130"],
  );
  // Somebody else's, another note, another move or another moment is a
  // line of its own.
  assert.deepEqual(
    runs([
      line(1, "REPORT_RESOLVED", t, { count: 2 }),
      line(2, "REPORT_RESOLVED", t, { moderator_id: OTHER.id }),
      line(3, "REPORT_RESOLVED", t, { reason: "outra nota" }),
      line(4, "REPORT_DISMISSED", t),
      line(5, "REPORT_DISMISSED", "2026-10-02T11:58:00.000Z"),
    ]),
    [
      "REPORT_RESOLVEDx2",
      "REPORT_RESOLVEDx1",
      "REPORT_RESOLVEDx1",
      "REPORT_DISMISSEDx1",
      "REPORT_DISMISSEDx1",
    ],
  );
  // Two sanctions are two lines however close: only moves on reports join,
  // and the database's order stands.
  assert.deepEqual(
    runs([
      line(1, "USER_WARNED", t),
      line(2, "USER_WARNED", t),
      line(3, "REPORT_RESOLVED", t, { count: 3 }),
    ]),
    ["USER_WARNEDx1", "USER_WARNEDx1", "REPORT_RESOLVEDx3"],
  );
  // A line with no count (or a broken one) stands for itself.
  assert.deepEqual(runs([line(1, "REPORT_RESOLVED", t, { count: 0 })]), [
    "REPORT_RESOLVEDx1",
  ]);
  assert.deepEqual(historyRuns([]), []);
});

test("a run of lines is counted in three languages", () => {
  assert.equal(
    moderationActionCountLabel("REPORT_RESOLVED", 130, "pt-BR"),
    "Resolveu 130 denúncias",
  );
  assert.equal(
    moderationActionCountLabel("REPORT_DISMISSED", 2, "en"),
    "Dismissed 2 reports",
  );
  assert.equal(
    moderationActionCountLabel("REPORT_RELEASED", 1500, "es"),
    "Devolvió 1500 denuncias a la cola",
  );
  // One is the line as it always read.
  assert.equal(
    moderationActionCountLabel("REPORT_RESOLVED", 1, "pt-BR"),
    "Resolveu uma denúncia",
  );
  for (const action of [
    "REPORT_RESOLVED",
    "REPORT_DISMISSED",
    "REPORT_REVIEWING",
    "REPORT_RELEASED",
    "REPORT_REOPENED",
  ])
    for (const lang of ["pt-BR", "en", "es"] as const)
      assert.match(
        moderationActionCountLabel(action, 7, lang),
        /\b7\b/,
        `${action} ${lang}`,
      );
});

test("the spoiler mark is offered only where a spoiler was reported", () => {
  const spoiler = item({ reasons: [{ reason: "SPOILER", count: 1 }] });
  assert.equal(spoilerForCase(spoiler, [R1])?.kind, "SPOILER");
  // A violent screenshot or a self-harm entry is no spoiler question.
  for (const reason of ["VIOLENCE", "SELF_HARM", "HARASSMENT"])
    assert.equal(
      spoilerForCase(item({ reasons: [{ reason, count: 1 }] }), [R1]),
      null,
      reason,
    );
  // Already marked, or a list (which has no mark), or gone.
  assert.equal(
    spoilerForCase(
      { ...spoiler, target: { ...spoiler.target, contains_spoilers: true } },
      [R1],
    ),
    null,
  );
  assert.equal(
    spoilerForCase({ ...spoiler, content_type: "LIST" }, [R1]),
    null,
  );
  assert.equal(
    spoilerForCase(
      { ...spoiler, target: { ...spoiler.target, exists: false } },
      [R1],
    ),
    null,
  );
});

test("a comment its author marked still offers staff's own mark", () => {
  for (const kind of ["CONTENT_COMMENT", "PROFILE_COMMENT"]) {
    const comment = (marks: { contains: boolean; staff?: boolean }) =>
      spoilerForCase(
        item({
          content_type: kind,
          reasons: [{ reason: "SPOILER", count: 1 }],
          target: {
            kind,
            id: ID,
            exists: true,
            deleted: false,
            contains_spoilers: marks.contains,
            ...(marks.staff === undefined
              ? {}
              : { staff_spoilers: marks.staff }),
          },
        }),
        [R1],
      );
    // Covered by its author's mark alone, which the author can lift: staff's
    // mark is still there to give.
    assert.deepEqual(comment({ contains: true, staff: false }), {
      kind: "SPOILER",
      target: kind,
      reports: [R1],
      contentId: ID,
    });
    assert.equal(comment({ contains: false, staff: false })?.kind, "SPOILER");
    // Staff's mark already holds.
    assert.equal(comment({ contains: true, staff: true }), null, kind);
    // A target read without the separate mark falls back on the flag.
    assert.equal(comment({ contains: true }), null, kind);
  }
  // Every other kind has one mark, and its flag is it.
  const review = item({ reasons: [{ reason: "SPOILER", count: 1 }] });
  assert.equal(
    spoilerForCase(
      {
        ...review,
        target: {
          ...review.target,
          contains_spoilers: true,
          staff_spoilers: false,
        },
      },
      [R1],
    ),
    null,
  );
});

test("a removal takes down the case's content and names its reports", () => {
  assert.deepEqual(removalForCase(item(), [R1, R2]), {
    kind: "POST",
    post: "REVIEW",
    reports: [R1, R2],
    postId: ID,
  });
  assert.equal(
    removalForCase(item({ content_type: "PROFILE_COMMENT" }), [R1])?.kind,
    "COMMENT",
  );
  // An account is not content: it is warned or suspended instead.
  assert.equal(removalForCase(item({ content_type: "PROFILE" }), [R1]), null);
  assert.equal(
    removalForCase(
      item({ target: { kind: "REVIEW", id: ID, exists: true, deleted: true } }),
      [R1],
    ),
    null,
  );
});

// --- this session's decisions, drawn over the read ------------------------------------

test("a decision is drawn over the read until the server says it", () => {
  const read = [item()];
  const [taken] = decidedCases(read, decide("REVIEWING"), READER);
  assert.equal(taken.claimed_by_me, true);
  assert.equal(taken.claimed_by?.username, "eu");
  // Still open, so it stays in "Abertos", and it is now in "Meus".
  assert.equal(caseBelongsToQueue(OPEN_TAB, taken), true);
  assert.equal(caseBelongsToQueue(MINE_TAB, taken), true);
  const [closed] = decidedCases(read, decide("RESOLVED"), READER);
  assert.equal(closed.status, "RESOLVED");
  assert.equal(closed.open_count, 0);
  assert.equal(caseBelongsToQueue(OPEN_TAB, closed), false);
  assert.equal(
    caseBelongsToQueue({ ...OPEN_TAB, status: "RESOLVED" }, closed),
    true,
  );
});

test("two decisions inside one refresh: the first read does not bring the second back", () => {
  // Resolve one case, then dismiss the next before the first refresh lands:
  // the first read was taken before the second decision committed.
  const B = `PROFILE:${SOMEONE}`;
  // The read on screen started before either decision committed.
  const held = heldDecisions(
    decide("DISMISSED", decide("RESOLVED"), B),
    "2026-10-01T23:59:00.000Z",
  );
  const first = [item({ status: "RESOLVED" }), item({ case_key: B })];
  const [a, b] = decidedCases(first, held, READER);
  assert.equal(a.status, "RESOLVED");
  assert.equal(b.status, "DISMISSED");
  // On "Abertos" neither comes back.
  assert.deepEqual(
    decidedCases(first, held, READER).filter((one) =>
      caseBelongsToQueue(OPEN_TAB, one),
    ),
    [],
  );
});

test("a read that already says a decision is drawn as the server says it", () => {
  // Another moderator had taken it and the reader resolved it: the server's
  // row carries who had it, which the decision cannot know.
  const read = [item({ status: "RESOLVED", claimed_by: OTHER })];
  const [row] = decidedCases(read, decide("RESOLVED"), READER);
  assert.equal(row, read[0]);
  // A take is said only by a read with the reader holding the case: taking
  // over from another moderator is still drawn over their review.
  const theirs = [item({ status: "REVIEWING", claimed_by: OTHER })];
  const [taken] = decidedCases(theirs, decide("REVIEWING"), READER);
  assert.equal(taken.claimed_by?.id, ME);
});

test("a take-over by somebody else is not drawn as the reader's", () => {
  // The reader took it, then a third moderator took it over: the case is
  // still under review, as it was when the reader decided, so the take used
  // to keep naming the reader and offered "Devolver à fila" on their case.
  const later = [item({ status: "REVIEWING", claimed_by: THIRD })];
  const [row] = decidedCases(later, settled(decide("REVIEWING")), READER);
  assert.equal(row.claimed_by?.username, "terceira");
  assert.equal(row.claimed_by_me, false);
  assert.equal(caseBelongsToQueue(MINE_TAB, row), false);
});

test("a case released by somebody else is back with nobody", () => {
  const [row] = decidedCases([item()], settled(decide("REVIEWING")), READER);
  assert.equal(row.claimed_by, null);
  assert.equal(caseBelongsToQueue(OPEN_TAB, row), true);
  assert.equal(
    caseBelongsToQueue({ ...OPEN_TAB, status: "REVIEWING" }, row),
    false,
  );
});

test("a decision the database did nothing with does not outlive the next read", () => {
  // A removal of something already down left the case open on the server.
  const decisions = decide("RESOLVED");
  assert.equal(decidedCases([item()], decisions, READER)[0].status, "RESOLVED");
  assert.equal(
    decidedCases([item()], settled(decisions), READER)[0].status,
    "OPEN",
  );
});

test("the refresh after a refused decision shows the case as it is", () => {
  // The reader released it (drawn with nobody), somebody else took it, and
  // the reader's take came back refused: the refresh draws the other's take.
  const mine = [
    item({ status: "REVIEWING", claimed_by: READER, claimed_by_me: true }),
  ];
  assert.equal(decidedCases(mine, decide("OPEN"), READER)[0].claimed_by, null);
  const refreshed = [item({ status: "REVIEWING", claimed_by: OTHER })];
  const [row] = decidedCases(refreshed, settled(decide("OPEN")), READER);
  assert.equal(row.claimed_by?.id, SOMEONE);
});

test("each tab holds the cases that belong to it", () => {
  const open = item();
  const taken = item({ status: "REVIEWING", claimed_by: OTHER });
  const mine = item({
    status: "REVIEWING",
    claimed_by: READER,
    claimed_by_me: true,
  });
  const resolved = item({ status: "RESOLVED" });
  const reviewing = { ...OPEN_TAB, status: "REVIEWING" as const };
  assert.deepEqual(
    [open, taken, mine, resolved].map((one) =>
      caseBelongsToQueue(reviewing, one),
    ),
    [false, true, true, false],
  );
  assert.deepEqual(
    [open, taken, mine, resolved].map((one) =>
      caseBelongsToQueue(MINE_TAB, one),
    ),
    [false, false, true, false],
  );
  assert.equal(
    caseBelongsToQueue({ ...OPEN_TAB, status: "ALL" }, resolved),
    true,
  );
});
