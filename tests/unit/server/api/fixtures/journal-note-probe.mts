import { mock } from "node:test";

/**
 * Sends a journal note at the limit and past it through the three /api/v1
 * routes that write one, against a database that only records what it is
 * asked. Prints each answer beside the statements behind it. Run in a child
 * process by `tests/unit/server/api/journal-note-limit.test.mts`: module mocks
 * have to be in place before a route is imported, and the routes'
 * `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking (a signed-in session), the rate
 * counter, the transaction, the media queue and the catalogue. `apiRoute`,
 * the body readers, the error mapping and the handlers are the real ones, so
 * a refusal here is the refusal a request gets.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const ENTRY = "00000000-0000-4000-8000-0000000000e1";

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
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
// A game without a release date, so the release rule refuses nothing here.
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async () => [],
  },
});

const entries = await import("@/app/api/v1/journal/entries/route");
const entry = await import("@/app/api/v1/journal/entries/[id]/route");
const session = await import("@/app/api/v1/journal/sessions/[id]/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  method: string,
  body: unknown,
  responder: Responder,
) {
  calls = [];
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
  };
}

const saved: Responder = (sql) =>
  sql.includes("save_diary_entry(") ? [{ id: ENTRY }] : [];
const stored: Responder = (sql) => {
  if (sql.startsWith("select id, igdb_id, played_on"))
    return [
      {
        id: ENTRY,
        igdb_id: 900_021,
        played_on: "2026-01-01",
        ended_on: null,
        started_at: null,
        minutes: 30,
        note: null,
        contains_spoilers: false,
        visibility: "PUBLIC",
        marks_start: false,
        marks_finish: false,
      },
    ];
  if (sql.includes("public.update_diary_entry(")) return [{}];
  if (sql.startsWith("select id, public_id")) return [{ id: ENTRY }];
  return [];
};
const closed: Responder = (sql) =>
  sql.includes("close_play_session(") ? [{ id: ENTRY }] : [];

/**
 * The notes sent: exactly at the limit, one past it, and one that is past it
 * only in UTF-16 units (500 emoji and a letter, 501 code points), which is
 * how a textarea's maxLength counts it too.
 */
const NOTES = {
  atLimit: "a".repeat(1000),
  pastLimit: "a".repeat(1001),
  pastInUnits: `${"\u{1F600}".repeat(500)}a`,
};

const answers: Record<string, unknown> = {};
for (const [name, note] of Object.entries(NOTES)) {
  answers[`post.${name}`] = await run(
    entries.POST,
    "/api/v1/journal/entries",
    "POST",
    { igdb_id: 900_021, game_slug: "e2e-game-21", note },
    saved,
  );
  answers[`patch.${name}`] = await run(
    entry.PATCH,
    `/api/v1/journal/entries/${ENTRY}`,
    "PATCH",
    { note },
    stored,
  );
  answers[`close.${name}`] = await run(
    session.PATCH,
    `/api/v1/journal/sessions/${ENTRY}`,
    "PATCH",
    { note },
    closed,
  );
}

console.log(JSON.stringify({ notes: NOTES, answers }));
