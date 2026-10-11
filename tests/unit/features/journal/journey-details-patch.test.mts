import assert from "node:assert/strict";
import test from "node:test";
import {
  finishedBeforeStarted,
  journeyDetailsBody,
  journeyDetailsChanged,
  type JourneyDetailsFields,
} from "@/features/journal/journey-details-patch";

const empty: JourneyDetailsFields = {
  status: "",
  startedOn: "",
  finishedOn: "",
  difficulty: "",
  progress: "",
  replay: false,
  mastered: false,
};
const filled: JourneyDetailsFields = {
  status: "COMPLETED",
  startedOn: "2026-01-02",
  finishedOn: "2026-02-03",
  difficulty: "Hard",
  progress: "Credits",
  replay: true,
  mastered: false,
};

/**
 * Emptying a box on the run dialog did nothing: an empty field was left out
 * of the PATCH like an untouched one, and the database kept what it had.
 */
test("a box that held something and is now empty is sent to be cleared", () => {
  const body = journeyDetailsBody(filled, {
    ...filled,
    status: "",
    finishedOn: "",
    progress: "   ",
  });
  assert.deepEqual(body.clear, ["status", "finished_on", "progress"]);
  assert.equal("status" in body, false);
  assert.equal("finished_on" in body, false);
  assert.equal("progress" in body, false);
  assert.equal(body.started_on, "2026-01-02");
  assert.equal(body.difficulty, "Hard");
});

test("a field is never both set and cleared, which the database refuses", () => {
  const body = journeyDetailsBody(filled, {
    ...empty,
    startedOn: "2026-03-01",
  });
  const cleared = new Set(body.clear as string[]);
  for (const key of Object.keys(body))
    assert.equal(cleared.has(key), false, `${key} is set and cleared`);
  assert.equal(body.started_on, "2026-03-01");
});

test("nothing is cleared that was never there", () => {
  const body = journeyDetailsBody(empty, { ...empty, difficulty: "Normal" });
  assert.equal("clear" in body, false);
  assert.deepEqual(body, {
    difficulty: "Normal",
    replay: false,
    mastered: false,
  });
});

test("text is trimmed before it is sent", () => {
  const body = journeyDetailsBody(empty, { ...empty, progress: "  Cap. 7 " });
  assert.equal(body.progress, "Cap. 7");
});

test("a finish before the start is caught before it is sent", () => {
  assert.equal(
    finishedBeforeStarted({
      startedOn: "2026-05-02",
      finishedOn: "2026-05-01",
    }),
    true,
  );
  assert.equal(
    finishedBeforeStarted({
      startedOn: "2026-05-02",
      finishedOn: "2026-05-02",
    }),
    false,
  );
  assert.equal(
    finishedBeforeStarted({ startedOn: "", finishedOn: "2026-05-01" }),
    false,
  );
});

test("an untouched form is not unsaved, whatever spaces it carries", () => {
  assert.equal(journeyDetailsChanged(filled, { ...filled }), false);
  assert.equal(
    journeyDetailsChanged(filled, { ...filled, difficulty: "Hard " }),
    false,
  );
  assert.equal(
    journeyDetailsChanged(filled, { ...filled, mastered: true }),
    true,
  );
  assert.equal(journeyDetailsChanged(filled, { ...filled, status: "" }), true);
});

test("the run route passes what the dialog empties on to the database", async () => {
  const { readFile } = await import("node:fs/promises");
  const route = await readFile(
    new URL(
      "../../../../src/app/api/v1/journal/journeys/[id]/route.ts",
      import.meta.url,
    ),
    "utf8",
  );
  // Without this the route dropped `clear` as an unknown field, and emptying
  // a box in the dialog saved nothing.
  assert.match(route, /clear_fields => \$11::text\[\]/);
  const clearable = route.match(/const CLEARABLE = \[([\s\S]*?)\] as const;/);
  assert.ok(clearable);
  const names = [...clearable[1].matchAll(/"([a-z_]+)"/g)].map(
    ([, name]) => name,
  );
  // Every name the dialog can send is one the route takes.
  for (const field of [
    "status",
    "started_on",
    "finished_on",
    "difficulty",
    "progress",
  ])
    assert.ok(names.includes(field), `${field} is not accepted by the route`);
  const cleared = journeyDetailsBody(
    { ...empty, status: "PLAYING", startedOn: "2026-01-02" },
    empty,
  );
  for (const field of (cleared as { clear?: string[] }).clear ?? [])
    assert.ok(names.includes(field));
});
