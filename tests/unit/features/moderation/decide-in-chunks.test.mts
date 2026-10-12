import assert from "node:assert/strict";
import test from "node:test";
import {
  decideInChunks,
  inChunks,
  type ModerationAnswer,
} from "@/features/moderation/components/moderation-request";
import { MODERATION_BULK_LIMIT } from "@/features/moderation/moderation";

/**
 * A case reported by more people than one call may carry. Every attempt to
 * decide, sanction or clear such a case came back refused (400), which is
 * the case moderators most need to close: decisions now go in parts of at
 * most `MODERATION_BULK_LIMIT`, and a part that fails is said for what it is.
 */

const targets = (n: number) =>
  Array.from({ length: n }, (_, index) => ({
    report: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    expected: index % 2 ? "REVIEWING" : "OPEN",
  }));

/** A route that answers every report it is sent, and records each call. */
function route(failOn: number | null = null, error = "busy") {
  const calls: Record<string, unknown>[] = [];
  const send = async (
    body: Record<string, unknown>,
  ): Promise<ModerationAnswer> => {
    calls.push(body);
    if (calls.length === failOn)
      return { ok: false, data: null, error, current: null };
    const reports = body.reports as { report: string }[];
    return {
      ok: true,
      data: reports.map((one) => ({
        report: one.report,
        ok: true,
        current: null,
        gone: false,
        refused: false,
      })),
      error: null,
      current: null,
    };
  };
  return { calls, send };
}

test("a list is cut into parts of at most the limit, in order", () => {
  assert.deepEqual(
    inChunks(
      Array.from({ length: 250 }, (_, i) => i),
      100,
    ).map((part) => part.length),
    [100, 100, 50],
  );
  assert.deepEqual(inChunks([1, 2, 3], 100), [[1, 2, 3]]);
  assert.deepEqual(inChunks([], 100), []);
  const exact = inChunks(
    Array.from({ length: 100 }, (_, i) => i),
    100,
  );
  assert.equal(exact.length, 1);
  assert.equal(MODERATION_BULK_LIMIT, 100);
});

test("a case of 250 reports is decided in three calls, none over the limit", async () => {
  const { calls, send } = route();
  const many = targets(250);
  const answer = await decideInChunks(
    many,
    "RESOLVED",
    "brigada",
    MODERATION_BULK_LIMIT,
    send,
  );
  assert.equal(answer.ok, true);
  assert.equal(answer.unsent, 0);
  assert.equal(answer.error, null);
  assert.deepEqual(
    calls.map((call) => (call.reports as unknown[]).length),
    [100, 100, 50],
  );
  // Every call is the same move with the same note, each report with the
  // status it was seen in, in the order they were given.
  for (const call of calls) {
    assert.equal(call.do, "decide");
    assert.equal(call.status, "RESOLVED");
    assert.equal(call.note, "brigada");
  }
  assert.deepEqual(
    calls.flatMap((call) => call.reports as unknown[]),
    many,
  );
  // Every answer comes back, so one undo reopens all of them.
  assert.deepEqual(
    (answer.outcomes as { report: string }[]).map((one) => one.report),
    many.map((one) => one.report),
  );
});

test("a part that fails stops the rest, and says what was decided", async () => {
  const { calls, send } = route(2, "network");
  const answer = await decideInChunks(
    targets(250),
    "DISMISSED",
    null,
    100,
    send,
  );
  assert.equal(answer.ok, false);
  assert.equal(answer.error, "network");
  // The first part stands; the second failed and the third was never sent.
  assert.equal(answer.outcomes.length, 100);
  assert.equal(answer.unsent, 150);
  assert.equal(calls.length, 2);
});

test("a first part that fails decided nothing", async () => {
  const { calls, send } = route(1, "refused");
  const answer = await decideInChunks(
    targets(30),
    "REVIEWING",
    null,
    100,
    send,
  );
  assert.equal(answer.ok, false);
  assert.equal(answer.error, "refused");
  assert.deepEqual(answer.outcomes, []);
  assert.equal(answer.unsent, 30);
  assert.equal(calls.length, 1);
});
