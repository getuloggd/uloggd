import { mock } from "node:test";

/**
 * Runs POST /api/moderation, a site route outside v1 that reads the session
 * itself, for `tests/unit/server/api/stale-viewer-route.test.mts`: a staff
 * decision sent from a tab still showing another account. A child process
 * because the module mocks must be in place before the route is imported,
 * and it is `server-only` underneath.
 *
 * Replaced: who is signed in (A, always), the moderation action (records
 * that it ran and as whom) and the console's reads. The route and its
 * stale-tab check are the real ones. Prints each answer and whether the
 * action ran.
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
let ranAs: string | null = null;

const user = {
  id: A,
  email: null,
  sessionId: "session",
  mfaVerified: true,
  passkeyVerified: false,
};
mock.module("@/server/auth/session", {
  namedExports: {
    getAuthUser: async () => user,
    getAuthSession: async () => ({ user }),
    sessionFromHeaders: async () => ({ user }),
    getNavigationAccount: async () => null,
  },
});
mock.module("@/features/moderation/server/moderation-actions", {
  namedExports: {
    moderationRequestSchema: {
      safeParse: (value: unknown) => ({ success: true, data: value }),
    },
    runModerationAction: async (actor: { id: string }) => {
      ranAs = actor.id;
      return null;
    },
    databaseRefusal: () => ({ code: null, hint: null }),
    arcadeReasonOf: () => null,
  },
});
mock.module("@/features/moderation/server/console-read", {
  namedExports: {
    readCaseDetail: async () => null,
    readModerationStates: async () => [],
    readOpenReportCount: async () => 0,
  },
});

const { POST } = await import("@/app/api/moderation/route");

const answers: Record<string, unknown> = {};
async function ask(name: string, headers: Record<string, string>) {
  ranAs = null;
  const response = await POST(
    new Request("https://uloggd.com/api/moderation", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ do: "decide", reports: [], status: "RESOLVED" }),
    }) as never,
  );
  answers[name] = {
    status: response.status,
    body: await response.json().catch(() => null),
    ranAs,
  };
}

await ask("stale", { "x-uloggd-viewer": B });
await ask("asShown", { "x-uloggd-viewer": A });
await ask("unnamed", {});

console.log(JSON.stringify({ answers }));
