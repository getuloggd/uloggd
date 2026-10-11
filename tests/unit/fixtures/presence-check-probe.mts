import { mock } from "node:test";

/**
 * Runs `POST /api/account/presence` (checking the password before settings
 * spends a code) against a Better Auth and a pool that only record what they
 * are asked, and prints each answer beside what reached them. Run in a child
 * process by `tests/unit/server/api/presence-check.test.mts`: module mocks
 * have to be in place before the route is imported, and its `server-only`
 * imports need the react-server condition.
 *
 * Only the edges are replaced. The route, the session reader, the two-factor
 * gate, the presence check, its try counter and the transaction helper are
 * the real ones, so an answer here is the answer a request gets.
 */

const PROFILE = "00000000-0000-4000-8000-0000000000dd";
const RIGHT = "the-right-password-1";

type Call = { client: number; sql: string; values: unknown[] };

let account = {
  password: true,
  twoFactor: false,
  verified: false,
  minutesAgo: 240,
};
let allowed = true;
let clients = 0;
let calls: Call[] = [];
// Every Better Auth method the request reached, in order. A method the mock
// does not define is recorded too, and fails: nothing that writes may run.
let reached: string[] = [];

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

const known: Record<string, (input: { body?: unknown }) => Promise<unknown>> = {
  getSession: async () => ({
    user: {
      id: PROFILE,
      email: "presence-check@uloggd-e2e.test",
      twoFactorEnabled: account.twoFactor,
    },
    session: {
      id: "session",
      createdAt: new Date(Date.now() - account.minutesAgo * 60_000),
      mfaVerified: account.verified,
    },
  }),
  listUserAccounts: async () => [
    { providerId: account.password ? "credential" : "google" },
  ],
  // Better Auth answers a wrong password with an APIError whose statusCode
  // is 400, which the presence check reads as a wrong guess.
  verifyPassword: async ({ body }) => {
    if ((body as { password?: unknown }).password === RIGHT)
      return { status: true };
    throw Object.assign(new Error("Invalid password"), { statusCode: 400 });
  },
};

mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: new Proxy(known, {
        get: (target, name) => {
          const method = String(name);
          return async (input: { body?: unknown }) => {
            reached.push(method);
            if (method in target) return target[method](input);
            throw new Error(`${method} is not expected here`);
          };
        },
      }),
    }),
  },
});

const route = await import("@/app/api/account/presence/route");

async function post(
  body: unknown,
  setup: Partial<typeof account> & { allowed?: boolean; origin?: string } = {},
) {
  const { allowed: allowance = true, origin, ...rest } = setup;
  account = {
    password: true,
    twoFactor: false,
    verified: false,
    minutesAgo: 240,
    ...rest,
  };
  allowed = allowance;
  calls = [];
  reached = [];
  const response = await route.POST(
    new Request("https://uloggd.com/api/account/presence", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "uloggd.session_token=token",
        origin: origin ?? "https://uloggd.com",
        "x-forwarded-host": "uloggd.com",
      },
      body: JSON.stringify(body),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    calls,
    reached,
  };
}

const answers = {
  right: await post({ password: RIGHT }),
  wrong: await post({ password: "not-the-password" }),
  exhausted: await post({ password: RIGHT }, { allowed: false }),
  missing: await post({}),
  // Signed in with the password only, two-factor on: refused before the
  // password is looked at, and before a try is spent.
  owed: await post({ password: RIGHT }, { twoFactor: true, verified: false }),
  // A recovery code sent to an account without a password, past the
  // window: the route reads no code, so none is checked or spent.
  code: await post(
    { code: "AbC12-x9Yz0" },
    { password: false, twoFactor: true, verified: true },
  ),
  elsewhere: await post(
    { password: RIGHT },
    { origin: "https://elsewhere.example" },
  ),
};

console.log(JSON.stringify({ profile: PROFILE, answers }));
