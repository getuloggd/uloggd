import { mock } from "node:test";

/**
 * Runs `provePresence` against a pool that only records what it is asked, and
 * prints each outcome beside the statements behind it. Run in a child process
 * by `tests/unit/server/api/presence-attempts.test.mts`: module mocks have to
 * be in place before the module is imported, and its `server-only` marker
 * needs the react-server condition.
 *
 * Only the edges are replaced: Better Auth (whose session belongs to an
 * account with a password) and the pool. The decision, the transaction helper
 * and the statements are the real ones.
 */

const PROFILE = "00000000-0000-4000-8000-0000000000aa";

type Call = { client: number; sql: string; values: unknown[] };

let calls: Call[] = [];
let checked: string[] = [];
let allowed = true;
let clients = 0;

function recorder(client: number) {
  return async (sql: string, values: unknown[] = []) => {
    const clean = sql.replace(/\s+/g, " ").trim();
    calls.push({ client, sql: clean, values });
    return {
      rows: clean.includes("claim_api_rate_limit")
        ? [
            {
              allowed,
              reset_at: new Date(Date.now() + 120_000).toISOString(),
            },
          ]
        : [],
    };
  };
}

mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      // A statement straight on the pool would be a connection of its own,
      // outside any transaction: client 0 says so.
      query: recorder(0),
      connect: async () => {
        const client = ++clients;
        return { query: recorder(client), release: () => {} };
      },
    }),
  },
});
mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: {
        getSession: async () => ({
          user: { id: PROFILE, twoFactorEnabled: false },
          session: { createdAt: new Date(0) },
        }),
        listUserAccounts: async () => [{ providerId: "credential" }],
        verifyPassword: async () => {
          checked.push("password");
          return { status: true };
        },
        verifyTOTP: async () => {
          checked.push("totp");
          return {};
        },
        verifyBackupCode: async () => {
          checked.push("backup");
          return {};
        },
      },
    }),
  },
});

const { provePresence } = await import("@/server/api/presence");

async function run(allowance: boolean) {
  calls = [];
  checked = [];
  allowed = allowance;
  const refusal = await provePresence(new Headers(), {
    password: "present-and-correct-1",
    code: null,
  });
  return { refusal, calls, checked };
}

const answers = { spent: await run(true), exhausted: await run(false) };
console.log(JSON.stringify({ profile: PROFILE, answers }));
