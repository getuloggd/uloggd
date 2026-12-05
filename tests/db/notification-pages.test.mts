import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, subjects, withRollback } from "./harness.mts";
import {
  INBOX_QUERY,
  inboxCursor,
} from "@/features/notifications/server/inbox-page";

/**
 * The notification panel reads its inbox a page at a time as the reader
 * scrolls, each page starting at the `next_cursor` of the one before. The
 * times are written to the microsecond and sent to the browser to the
 * millisecond, so a cursor built from `created_at` alone skipped every
 * notification written in the same millisecond as the last one shown, and
 * two written at the very same time could not be told apart. Paging one row
 * at a time through four of them shows each once, in order.
 */
test(
  "the inbox pages by cursor without skipping notifications that share a millisecond",
  { skip: hasDatabase ? false : "DIRECT_URL is not set" },
  async () => {
    await withRollback(async (tx) => {
      const { ordinary, other } = await subjects(tx);
      assert.notEqual(ordinary.id, other.id, "need two distinct accounts");
      const times = [
        "2001-02-03 04:05:06.123456+00",
        "2001-02-03 04:05:06.123456+00",
        "2001-02-03 04:05:06.123456+00",
        "2001-02-03 04:05:06.123100+00",
      ];
      const inserted: string[] = [];
      for (const at of times) {
        const [row] = await tx.query<{ id: string }>(
          `insert into public.notifications
             (recipient_id, actor_id, kind, target_id, created_at)
           values ($1, $2, 'review_like', gen_random_uuid(), $3)
           returning id`,
          [ordinary.id, other.id, at],
        );
        inserted.push(row.id);
      }

      const seen: string[] = [];
      let before = inboxCursor("2001-02-03T04:05:07Z");
      for (let step = 0; step < 10 && before; step += 1) {
        const [row] = await tx.query<{
          id: string;
          created_at: Date;
          cursor: string;
        }>(INBOX_QUERY, [ordinary.id, 1, before.at, before.id]);
        if (
          !row ||
          row.created_at.getTime() < Date.parse("2001-02-03T04:05:06Z")
        )
          break;
        seen.push(row.id);
        before = inboxCursor(row.cursor);
        assert.ok(before, `the cursor ${row.cursor} must be readable again`);
      }

      assert.equal(seen.length, 4, "every notification is on some page");
      assert.equal(new Set(seen).size, 4, "and none is on two");
      assert.deepEqual([...seen].sort(), [...inserted].sort());
      // The one a third of a millisecond older comes last.
      assert.equal(seen[3], inserted[3]);
    });
  },
);

test("an inbox cursor is a time with an optional id, nothing else", () => {
  assert.deepEqual(inboxCursor(null), { at: null, id: null });
  assert.deepEqual(inboxCursor("2026-12-05T18:00:00.123456+00:00"), {
    at: "2026-12-05T18:00:00.123456+00:00",
    id: null,
  });
  assert.equal(inboxCursor("yesterday"), null);
  assert.equal(inboxCursor("2026-12-05T18:00:00Z~not-a-uuid"), null);
  assert.equal(
    inboxCursor(
      "2026-12-05T18:00:00Z~00000000-0000-0000-0000-000000000001~extra",
    ),
    null,
  );
});
