import { mock } from "node:test";

/**
 * Runs the rule that a session is not dated before its game came out: the
 * helper on its own, and the four /api/v1 routes that date a session, against
 * a database that only records what it is asked and a catalogue that knows
 * three games. Prints each answer beside the statements and the catalogue
 * lookups behind it. Run in a child process by
 * `tests/unit/server/api/session-release-routes.test.mts`:
 * module mocks have to be in place before a route is imported, and the
 * routes' `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking (a signed-in session), the rate
 * counter, the transaction, the media queue and the catalogue. `apiRoute`,
 * the body readers, the error mapping, the helper and the handlers are the
 * real ones, so a refusal here is the refusal a request gets.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const ENTRY = "00000000-0000-4000-8000-0000000000e1";

/** E2E Game 61 came out on 2025-06-15 UTC, so 2025-06-14 is its first day. */
const JUNE_15 = Date.UTC(2025, 5, 15) / 1000;
const now = new Date();
/**
 * E2E Game 60 comes out a year from today: never out yet. At noon UTC, so
 * the catalogue knows it as a day: midnight on a month's last day is how
 * IGDB writes a date known only to the month (`releaseFloor`), and on the
 * 31st this read as the 1st and failed.
 */
const NEXT_YEAR =
  Date.UTC(now.getUTCFullYear() + 1, now.getUTCMonth(), now.getUTCDate(), 12) /
  1000;
const CATALOGUE = [
  { id: 900_061, slug: "e2e-game-61", releaseTimestamp: JUNE_15 },
  { id: 900_060, slug: "e2e-game-60", releaseTimestamp: NEXT_YEAR },
  // Known to the catalogue, without a release date.
  { id: 900_021, slug: "e2e-game-21", releaseTimestamp: null },
].map((game) => ({ ...game, name: game.slug, coverUrl: "/logo.jpg" }));

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let lookups: number[][] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => ({
      kind: "session",
      profileId: VIEWER,
      sessionId: "session",
      mfaVerified: true,
    }),
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      _profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values });
          return { rows: respond(clean, values) };
        },
      }),
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async () => {},
  },
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async (ids: number[]) => {
      lookups.push(ids);
      return CATALOGUE.filter((game) => ids.includes(game.id));
    },
  },
});

const { refuseSessionBeforeRelease } =
  await import("@/features/journal/server/api/session-release");
const entries = await import("@/app/api/v1/journal/entries/route");
const entry = await import("@/app/api/v1/journal/entries/[id]/route");
const days = await import("@/app/api/v1/journal/days/route");
const sessions = await import("@/app/api/v1/journal/sessions/route");

/** What the helper did: what it threw, and how often it asked. */
async function helper(
  days: Parameters<typeof refuseSessionBeforeRelease>[1],
  known: { id: number; releaseTimestamp: number | null }[] = CATALOGUE,
  gameId = 900_061,
) {
  let asked = 0;
  try {
    await refuseSessionBeforeRelease(gameId, days, async (ids) => {
      asked += 1;
      return known.filter((game) => ids.includes(game.id));
    });
    return { threw: null, asked };
  } catch (error) {
    const failure = error as {
      name: string;
      code: string;
      detail: string;
      extra?: Record<string, unknown>;
    };
    return {
      threw: {
        name: failure.constructor.name,
        code: failure.code,
        detail: failure.detail,
        extra: failure.extra ?? null,
      },
      asked,
    };
  }
}

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  method: string,
  body: unknown,
  responder: Responder = () => [],
) {
  calls = [];
  lookups = [];
  respond = responder;
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    calls,
    lookups,
  };
}

/**
 * A session of E2E Game 61 as the table holds it, read through RLS: the
 * caller's own, or somebody else's public one, which the select reads too and
 * update_diary_entry then refuses as not found.
 */
const storedEntry =
  (
    stored: { played_on: string; ended_on: string | null },
    owned = true,
  ): Responder =>
  (sql) => {
    if (sql.startsWith("select id, igdb_id, played_on"))
      return [
        {
          id: ENTRY,
          igdb_id: 900_061,
          ...stored,
          started_at: null,
          minutes: 30,
          note: null,
          contains_spoilers: false,
          visibility: "PUBLIC",
          marks_start: false,
          marks_finish: false,
        },
      ];
    if (sql.includes("public.update_diary_entry(")) {
      if (!owned)
        throw Object.assign(new Error("entry not found"), { code: "P0002" });
      return [{}];
    }
    if (sql.startsWith("select id, public_id"))
      return [{ id: ENTRY, igdb_id: 900_061, ...stored }];
    return [];
  };
const saved: Responder = (sql) =>
  sql.includes("save_diary_entry(") ? [{ id: ENTRY }] : [];

const answers: Record<string, unknown> = {};

// The helper, with a lookup of its own.
answers.helperRefused = await helper({
  played_on: "2025-06-13",
  ended_on: null,
});
answers.helperGraceDay = await helper({ played_on: "2025-06-14" });
answers.helperReleaseDay = await helper({ played_on: "2025-06-15" });
answers.helperEndOnly = await helper({
  played_on: null,
  ended_on: "2025-06-01",
});
answers.helperDays = await helper({ days: ["2025-06-20", "2025-06-10"] });
answers.helperNoRelease = await helper({ played_on: "1975-03-01" }, [
  { id: 900_061, releaseTimestamp: null },
]);
answers.helperUnknownGame = await helper({ played_on: "1975-03-01" }, []);
// A lookup answering some other game says nothing about this one.
answers.helperOtherGame = await helper(
  { played_on: "1975-03-01" },
  CATALOGUE,
  900_999,
);
answers.helperNothing = await helper({ played_on: null, ended_on: null });
answers.helperNoDays = await helper({ days: [] });

// POST /journal/entries.
const post = (fields: Record<string, unknown>) =>
  run(
    entries.POST,
    "/api/v1/journal/entries",
    "POST",
    { igdb_id: 900_061, game_slug: "e2e-game-61", ...fields },
    saved,
  );
answers.postBefore = await post({ played_on: "2025-06-13" });
answers.postGrace = await post({ played_on: "2025-06-14" });
answers.postEndBefore = await post({
  played_on: "2025-06-20",
  ended_on: "2025-06-10",
});
// No played_on is today, which is before a game a year away.
answers.postTodayUnreleased = await post({
  igdb_id: 900_060,
  game_slug: "e2e-game-60",
});
answers.postNoRelease = await post({
  igdb_id: 900_021,
  game_slug: "e2e-game-21",
  played_on: "1975-03-01",
});

// PATCH /journal/entries/{id}.
const patch = (fields: Record<string, unknown>, responder: Responder) =>
  run(
    entry.PATCH,
    `/api/v1/journal/entries/${ENTRY}`,
    "PATCH",
    fields,
    responder,
  );
const released = { played_on: "2025-06-14", ended_on: null };
const old = { played_on: "2025-06-01", ended_on: null };
answers.patchToBefore = await patch(
  { played_on: "2025-06-01", sensitive: true },
  storedEntry(released),
);
answers.patchEndToBefore = await patch(
  { ended_on: "2025-06-10" },
  storedEntry({ played_on: "2025-06-01", ended_on: "2025-06-03" }),
);
answers.patchMinutesOnly = await patch({ minutes: 45 }, storedEntry(released));
// What the website's editor sends: every field, the dates as they were.
answers.patchOldSameDates = await patch(
  { played_on: "2025-06-01", ended_on: null, note: "still here" },
  storedEntry(old),
);
// An end on the start's day is stored as no end, so it changes nothing.
answers.patchOldEndOnStart = await patch(
  { played_on: "2025-06-01", ended_on: "2025-06-01", minutes: 10 },
  storedEntry(old),
);
answers.patchOldMovedLater = await patch(
  { played_on: "2025-06-20" },
  storedEntry(old),
);
answers.patchStranger = await patch(
  { played_on: "2025-06-01" },
  storedEntry(released, false),
);

// PUT /journal/days.
answers.daysBefore = await run(
  days.PUT,
  "/api/v1/journal/days",
  "PUT",
  {
    igdb_id: 900_061,
    game_slug: "e2e-game-61",
    days: ["2025-06-20", "2025-06-10"],
  },
  () => [{ added: 2 }],
);
answers.daysGrace = await run(
  days.PUT,
  "/api/v1/journal/days",
  "PUT",
  { igdb_id: 900_061, game_slug: "e2e-game-61", days: ["2025-06-14"] },
  () => [{ added: 1 }],
);

// POST /journal/sessions, the play timer.
const opened: Responder = (sql) =>
  sql.includes("open_play_session(")
    ? [{ id: ENTRY, igdb_id: 900_061, journey_id: null }]
    : [];
answers.timerUnreleased = await run(
  sessions.POST,
  "/api/v1/journal/sessions",
  "POST",
  { igdb_id: 900_060, game_slug: "e2e-game-60" },
  opened,
);
answers.timerReleased = await run(
  sessions.POST,
  "/api/v1/journal/sessions",
  "POST",
  { igdb_id: 900_061, game_slug: "e2e-game-61" },
  opened,
);

console.log(
  JSON.stringify({
    nextYear: new Date(NEXT_YEAR * 1000).toISOString().slice(0, 10),
    answers,
  }),
);
