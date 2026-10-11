import { mock } from "node:test";

/**
 * Runs `DELETE /api/v1/account/data` (clearing one kind of data) against a
 * Better Auth and a database that only record what they are asked, and prints
 * each answer beside the statements behind it. Run in a child process by
 * `tests/unit/server/api/clear-data-mfa.test.mts`: module mocks have to be in
 * place before the route is imported, and its `server-only` imports need the
 * react-server condition.
 *
 * Only the edges are replaced: Better Auth (an account without a password,
 * signed in a minute ago, so the presence check itself asks for nothing), the
 * pool a key is resolved through, the transaction and the media queue. The
 * route, `apiRoute`, the request identity, the session reader, the two-factor
 * gate and the presence check are the real ones, so a refusal here is the
 * refusal a request gets.
 */

const PROFILE = "00000000-0000-4000-8000-0000000000cc";

type Call = { profileId: string | null; mfaVerified: boolean; sql: string };

let session = { twoFactor: false, verified: false, legacy: false };
let sessionReads = 0;
let calls: Call[] = [];

mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: {
        getSession: async () => {
          sessionReads += 1;
          return {
            user: {
              id: PROFILE,
              email: "clear-data@uloggd-e2e.test",
              twoFactorEnabled: session.twoFactor,
              legacyMfaReenrollment: session.legacy,
            },
            session: {
              id: "session",
              createdAt: new Date(Date.now() - 60_000),
              mfaVerified: session.verified,
            },
          };
        },
        // Signs in with Google and nothing else: no password to ask for.
        listUserAccounts: async () => [{ providerId: "google" }],
      },
    }),
  },
});
mock.module("@/server/db/pool", {
  namedExports: {
    // Only a key is resolved straight on the pool. Every key is known here,
    // and holds no scope: the route asks for none.
    apiPool: () => ({
      query: async () => ({
        rows: [{ key_id: "key", profile_id: PROFILE, scopes: [] }],
      }),
    }),
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
      mfaVerified = false,
    ) =>
      run({
        query: async (sql: string) => {
          calls.push({
            profileId,
            mfaVerified,
            sql: sql.replace(/\s+/g, " ").trim(),
          });
          return { rows: [{ removed: "3" }] };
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

const route = await import("@/app/api/v1/account/data/route");

async function clear(state: typeof session, credential: { key?: string } = {}) {
  session = state;
  sessionReads = 0;
  calls = [];
  const headers: Record<string, string> = {
    "content-type": "application/json",
    origin: "https://uloggd.com",
    "x-forwarded-host": "uloggd.com",
  };
  if (credential.key) headers.authorization = `Bearer ${credential.key}`;
  else headers.cookie = "uloggd.session_token=token";
  const response = await route.DELETE(
    new Request("https://uloggd.com/api/v1/account/data?category=views", {
      method: "DELETE",
      headers,
      body: "{}",
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    calls,
    sessionReads,
  };
}

const answers = {
  // Two-factor on, the code not typed yet: an OAuth sign-in by somebody who
  // holds the provider account and not the authenticator.
  owed: await clear({ twoFactor: true, verified: false, legacy: false }),
  // An account still asked to enrol again owes it in the same way.
  legacy: await clear({ twoFactor: false, verified: false, legacy: true }),
  verified: await clear({ twoFactor: true, verified: true, legacy: false }),
  // No second factor on the account: nothing is owed, and nothing changes.
  plain: await clear({ twoFactor: false, verified: false, legacy: false }),
  key: await clear(
    { twoFactor: true, verified: false, legacy: false },
    { key: "uloggd_live_probe" },
  ),
};

console.log(JSON.stringify({ profile: PROFILE, answers }));
