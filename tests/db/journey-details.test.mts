import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * A run's details can be emptied again.
 *
 * `update_journey_details` coalesces every detail so that saving one leaves
 * the rest alone, which meant null could not also mean "clear it": once a
 * status, a date, a difficulty or a progress note was set, emptying the box
 * did nothing. `clear_fields` says which details to empty.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

type Run = {
  status: string | null;
  started_on: string | null;
  finished_on: string | null;
  difficulty: string | null;
  progress: string | null;
  replay: boolean | null;
  mastered: boolean | null;
  library_entry_id: string | null;
};

async function run(tx: Tx, id: string) {
  const [row] = await tx.query<Run>(
    `select status, started_on::text, finished_on::text, difficulty, progress,
            replay, mastered, library_entry_id
       from public.journeys where id = $1`,
    [id],
  );
  return row;
}

async function seed(tx: Tx) {
  const me = await makeProfile(tx, { username: "runclearer" });
  await tx.become("authenticated", me);
  const [journey] = await tx.query<{ id: string }>(
    `select id from public.create_journey(game_id => 8801, game_slug => 'run-game', journey_title => 'Run')`,
  );
  const [copy] = await tx.query<{ id: string }>(
    `select id from public.save_library_entry(
       game_id => 8801, game_slug => 'run-game', platform => 6,
       platform_label => 'PC', entry_ownership => 'OWNED')`,
  );
  await tx.query(
    `select public.update_journey_details(
       target_journey => $1, journey_status => 'COMPLETED', started => '2026-01-02',
       finished => '2026-02-03', copy => $2, is_replay => true, is_mastered => false,
       journey_difficulty => 'Hard', journey_progress => '100%')`,
    [journey.id, copy.id],
  );
  return { me, journey: journey.id, copy: copy.id };
}

test(
  "each detail of a run can be cleared, and the rest stay",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const { journey, copy } = await seed(tx);
      assert.deepEqual(await run(tx, journey), {
        status: "COMPLETED",
        started_on: "2026-01-02",
        finished_on: "2026-02-03",
        difficulty: "Hard",
        progress: "100%",
        replay: true,
        mastered: false,
        library_entry_id: copy,
      });

      await tx.query(
        `select public.update_journey_details(target_journey => $1,
         clear_fields => array['status', 'finished_on', 'difficulty'])`,
        [journey],
      );
      assert.deepEqual(await run(tx, journey), {
        status: null,
        started_on: "2026-01-02",
        finished_on: null,
        difficulty: null,
        progress: "100%",
        replay: true,
        mastered: false,
        library_entry_id: copy,
      });

      // Clearing one detail while setting another, in one save.
      await tx.query(
        `select public.update_journey_details(target_journey => $1, journey_status => 'PLAYING',
         clear_fields => array['started_on', 'progress', 'replay', 'mastered', 'library_entry_id'])`,
        [journey],
      );
      assert.deepEqual(await run(tx, journey), {
        status: "PLAYING",
        started_on: null,
        finished_on: null,
        difficulty: null,
        progress: null,
        replay: null,
        mastered: null,
        library_entry_id: null,
      });
    });
  },
);

test("an unclear or contradictory clear is refused", { skip }, async () => {
  await withRollback(async (tx) => {
    const { me, journey } = await seed(tx);
    const attempt = (args: string) =>
      tx.attempt(
        `select public.update_journey_details(target_journey => $1, ${args})`,
        [journey],
      );

    assert.equal(await attempt(`clear_fields => array['title']`), "22023");
    assert.equal(await attempt(`clear_fields => array[null]::text[]`), "22023");
    assert.equal(
      await attempt(
        `journey_status => 'DROPPED', clear_fields => array['status']`,
      ),
      "22023",
      "setting and clearing the same detail was guessed at",
    );
    assert.equal(
      await attempt(`finished => '2025-12-31'`),
      "22023",
      "a run finished before it started",
    );

    // Somebody else's run stays theirs.
    await tx.query("reset role");
    const stranger = await makeProfile(tx, { username: "runstranger" });
    await tx.become("authenticated", stranger);
    assert.equal(await attempt(`clear_fields => array['status']`), "42501");
    await tx.become("authenticated", me);
    assert.equal((await run(tx, journey)).status, "COMPLETED");
  });
});
