import { mock } from "node:test";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";

/**
 * Runs the console's own route (`/api/moderation`) against a database that
 * only records what it is asked, and prints each answer beside the statements
 * behind it. Run in a child process by `moderation-route.test.mts`: module
 * mocks have to be in place before the route is imported, and its
 * `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the transaction, and the
 * readers the route's GET uses (which pull in the catalogue). The schema, the
 * bulk loop, the removal outcome and the refusal mapping are the real ones.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const FIRST = "00000000-0000-4000-8000-0000000000a1";
const GONE = "00000000-0000-4000-8000-0000000000a2";
const THIRD = "00000000-0000-4000-8000-0000000000a3";
const COMMENT = "00000000-0000-4000-8000-0000000000c1";

type Call = { sql: string; params: unknown[] };
type Responder = (sql: string, params: unknown[]) => unknown[];

const dialect = new PgDialect();
let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/session", {
  namedExports: {
    getAuthUser: async () => ({
      id: VIEWER,
      email: "staff@uloggd-e2e.test",
      sessionId: "session",
      mfaVerified: true,
    }),
  },
});
mock.module("@/server/db/owned-database", {
  namedExports: {
    ownedDatabase: async (
      _owner: unknown,
      run: (db: unknown) => Promise<unknown>,
    ) =>
      run({
        execute: async (query: SQL) => {
          const { sql, params } = dialect.sqlToQuery(query);
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, params });
          return { rows: respond(clean, params) };
        },
      }),
  },
});
mock.module("@/features/moderation/server/console-read", {
  namedExports: {
    readModerationStates: async () => [],
    readOpenReportCount: async () => 0,
  },
});

const route = await import("@/app/api/moderation/route");

async function post(body: unknown, responder: Responder = () => []) {
  calls = [];
  respond = responder;
  const response = await route.POST(
    new Request("https://uloggd.com/api/moderation", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://uloggd.com",
        "x-forwarded-host": "uloggd.com",
      },
      body: JSON.stringify(body),
    }) as Parameters<typeof route.POST>[0],
  );
  return {
    status: response.status,
    retryAfter: response.headers.get("retry-after"),
    body: (await response.json()) as Record<string, unknown>,
    calls,
  };
}

const failWith = (code: string, hint?: string) => {
  // Drizzle keeps the driver's error as `cause`, which is where the route
  // reads the code from in production.
  throw Object.assign(new Error("query failed"), {
    cause: Object.assign(new Error(code), { code, hint }),
  });
};

const answers: Record<string, Awaited<ReturnType<typeof post>>> = {};

// A bulk decision where the second report was deleted (its reporter's
// account went) between the selection and the click, and the third was
// decided by somebody else.
answers.bulkWithGone = await post(
  {
    do: "reports",
    reports: [
      { report: FIRST, expected: "OPEN" },
      { report: GONE, expected: "OPEN" },
      { report: THIRD, expected: "OPEN" },
    ],
    status: "RESOLVED",
    note: null,
  },
  (sql, params) => {
    if (!sql.includes("moderate_report")) return [];
    if (params[0] === GONE) failWith("P0002");
    if (params[0] === THIRD) failWith("55006", "DISMISSED");
    return [{ moderate_report: {} }];
  },
);

// A selection made before a role changed: the second report is about the
// moderator, the third about staff. The first still lands, and each refusal
// is about its own report.
answers.bulkOutOfReach = await post(
  {
    do: "reports",
    reports: [
      { report: FIRST, expected: "OPEN" },
      { report: GONE, expected: "OPEN" },
      { report: THIRD, expected: "OPEN" },
    ],
    status: "DISMISSED",
  },
  (sql, params) => {
    if (!sql.includes("moderate_report")) return [];
    if (params[0] === GONE) failWith("22023");
    if (params[0] === THIRD) failWith("42501");
    return [{ moderate_report: {} }];
  },
);
// Refused on every report, as for somebody who is not staff: the request
// itself is refused.
answers.bulkAllRefused = await post(
  {
    do: "reports",
    reports: [
      { report: FIRST, expected: "OPEN" },
      { report: THIRD, expected: "OPEN" },
    ],
    status: "RESOLVED",
  },
  () => failWith("42501"),
);

// Anything else part way through is still the whole request failing.
answers.bulkDown = await post(
  {
    do: "reports",
    reports: [
      { report: FIRST, expected: "OPEN" },
      { report: THIRD, expected: "OPEN" },
    ],
    status: "DISMISSED",
  },
  (_sql, params) => {
    if (params[0] === THIRD) failWith("08006");
    return [];
  },
);

// Reopening (an undo) into a unique index: a conflict, not a 500.
answers.reopenDuplicate = await post(
  { do: "report", report: FIRST, status: "REVIEWING", expected: "RESOLVED" },
  () => failWith("23505"),
);
answers.stale = await post(
  { do: "report", report: FIRST, status: "DISMISSED", expected: "OPEN" },
  () => failWith("55006", "RESOLVED"),
);

// A removal that did something, with its report resolved.
answers.removed = await post(
  {
    do: "comment",
    comment: COMMENT,
    table: "CONTENT_COMMENT",
    report: FIRST,
    reason: "ofensivo",
  },
  (sql) => {
    if (sql.includes("moderate_content_comment")) return [{ value: true }];
    if (sql.startsWith("select status::text as status from public.reports"))
      return [{ status: "RESOLVED" }];
    return [];
  },
);
// A spoiler mark on what already carried it: nothing changed, and the report
// is wherever the database left it.
answers.alreadyMarked = await post(
  {
    do: "spoiler",
    kind: "REVIEW",
    content: COMMENT,
    report: FIRST,
  },
  (sql) => {
    if (sql.includes("moderate_spoiler")) return [{ value: false }];
    if (sql.startsWith("select status::text as status from public.reports"))
      return [{ status: "OPEN" }];
    return [];
  },
);
// From an account, with no report: nothing to read back.
answers.removedFromAccount = await post(
  { do: "screenshot", screenshot: COMMENT, report: null },
  (sql) => (sql.includes("moderate_screenshot") ? [{ value: true }] : []),
);

// Two writes on the same rows, rolled back by the database: a deadlock on a
// decision, a lock that waited too long on a removal, and a deadlock part way
// through a bulk decision, after the first report landed.
answers.deadlock = await post(
  { do: "report", report: FIRST, status: "DISMISSED", expected: "OPEN" },
  () => failWith("40P01"),
);
answers.lockTimeout = await post(
  {
    do: "comment",
    comment: COMMENT,
    table: "CONTENT_COMMENT",
    report: FIRST,
    reason: "ofensivo",
  },
  (sql) => (sql.includes("moderate_content_comment") ? failWith("55P03") : []),
);
answers.bulkDeadlock = await post(
  {
    do: "reports",
    reports: [
      { report: FIRST, expected: "OPEN" },
      { report: THIRD, expected: "OPEN" },
    ],
    status: "RESOLVED",
  },
  (sql, params) => {
    if (!sql.includes("moderate_report")) return [];
    if (params[0] === THIRD) failWith("40P01");
    return [{ moderate_report: {} }];
  },
);

console.log(JSON.stringify({ ids: { FIRST, GONE, THIRD }, answers }));
