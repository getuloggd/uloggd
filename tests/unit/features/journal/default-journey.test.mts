import assert from "node:assert/strict";
import test from "node:test";
import { defaultJourneyId } from "@/features/journal/default-journey";

const runs = [{ id: "first" }, { id: "second" }, { id: "third" }];
const session = (
  journeyId: string,
  createdAt: string,
  marksFinish = false,
) => ({
  journeyId,
  createdAt,
  marksFinish,
});

/**
 * "Jogando agora" and the diary opened on the oldest run, so a replay's
 * sessions landed in the first playthrough unless the player switched first.
 */
test("a run still going wins over an older finished one", () => {
  assert.equal(
    defaultJourneyId(runs.slice(0, 2), [
      session("first", "2026-01-10T20:00:00Z", true),
      session("second", "2026-03-02T21:00:00Z"),
    ]),
    "second",
  );
});

test("among runs still going, the one written to last", () => {
  assert.equal(
    defaultJourneyId(runs, [
      session("first", "2026-05-01T10:00:00Z"),
      session("second", "2026-02-01T10:00:00Z"),
      // The server and the browser spell instants differently; both count.
      session("third", "2026-01-01T10:00:00+00:00"),
      session("second", "2026-06-01T10:00:00.000Z"),
    ]),
    "second",
  );
});

test("a run created and not yet played is where the next session goes", () => {
  assert.equal(
    defaultJourneyId(runs, [
      session("first", "2026-05-01T10:00:00Z"),
      session("second", "2026-06-01T10:00:00Z"),
    ]),
    "third",
  );
});

test("when every run is finished, the most recent one", () => {
  assert.equal(
    defaultJourneyId(runs.slice(0, 2), [
      session("first", "2026-05-01T10:00:00Z", true),
      session("second", "2026-02-01T10:00:00Z", true),
    ]),
    "first",
  );
});

/**
 * The run list now carries the status its player set. "Em andamento" is
 * somebody saying which run they are on, so it beats every guess made from
 * their sessions.
 */
test("a run marked as being played wins over every inferred one", () => {
  const marked = [
    { id: "first", status: "PLAYING" },
    { id: "second", status: null },
    { id: "third" },
  ];
  // The newest run has no sessions, and the second is the one written to
  // last and not finished: either would win without the mark.
  assert.equal(
    defaultJourneyId(marked, [
      session("first", "2026-01-10T20:00:00Z"),
      session("second", "2026-03-02T21:00:00Z"),
    ]),
    "first",
  );
});

test("among several marked runs, the one written to last, else the newest", () => {
  const marked = [
    { id: "first", status: "PLAYING" },
    { id: "second", status: "PLAYING" },
    { id: "third", status: "COMPLETED" },
  ];
  assert.equal(
    defaultJourneyId(marked, [
      session("first", "2026-06-01T10:00:00Z"),
      session("second", "2026-02-01T10:00:00Z"),
      session("third", "2026-07-01T10:00:00Z"),
    ]),
    "first",
  );
  assert.equal(defaultJourneyId(marked, []), "second");
});

test("a status other than PLAYING leaves the inferred order alone", () => {
  assert.equal(
    defaultJourneyId(
      [
        { id: "first", status: "ON_HOLD" },
        { id: "second", status: "PLANNED" },
      ],
      [
        session("first", "2026-05-01T10:00:00Z"),
        session("second", "2026-02-01T10:00:00Z", true),
      ],
    ),
    "first",
  );
});

test("sessions outside any run choose nothing, and no runs is no run", () => {
  assert.equal(
    defaultJourneyId(
      [{ id: "only" }],
      [
        {
          journeyId: null,
          createdAt: "2026-05-01T10:00:00Z",
          marksFinish: false,
        },
      ],
    ),
    "only",
  );
  assert.equal(defaultJourneyId([], []), null);
});

test("the game page hands each run's status to the diary, so PLAYING can win", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(
    "src/app/[lang]/(platform)/game/[slug]/page.tsx",
    "utf8",
  );
  const options = page.slice(page.indexOf("const ownJourneyOptions"));
  assert.match(
    options.slice(0, options.indexOf("}));")),
    /status: journey\.status \?\? null,/,
  );
  const calendar = await readFile(
    "src/features/journal/components/journey-calendar.tsx",
    "utf8",
  );
  const option = calendar.slice(calendar.indexOf("export type JourneyOption"));
  assert.match(
    option.slice(0, option.indexOf("};")),
    /status\?: string \| null;/,
  );
});
