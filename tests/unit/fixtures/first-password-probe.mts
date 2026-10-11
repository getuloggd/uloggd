import { mock } from "node:test";

/**
 * Runs `/api/account/password` (setting a first password) against a Better
 * Auth that only records what it is asked, and prints each answer beside
 * whether the password was set. Run in a child process by
 * `tests/unit/server/api/first-password.test.mts`: module mocks have to be in
 * place before the route is imported, and its `server-only` imports need the
 * react-server condition.
 *
 * Only Better Auth is replaced. The route, the session reader in
 * `server/auth/session.ts` and the recent sign-in rule are the real ones.
 */

const PROFILE = "00000000-0000-4000-8000-0000000000bb";

let signedInAt = new Date();
let twoFactor = { enabled: false, verified: false };
let set: unknown[] = [];

mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: {
        getSession: async () => ({
          user: {
            id: PROFILE,
            email: "first-password@uloggd-e2e.test",
            twoFactorEnabled: twoFactor.enabled,
          },
          session: {
            id: "session",
            createdAt: signedInAt,
            mfaVerified: twoFactor.verified,
          },
        }),
        setPassword: async ({ body }: { body: unknown }) => {
          set.push(body);
          return { status: true };
        },
      },
    }),
  },
});

const route = await import("@/app/api/account/password/route");

async function post(minutesAgo: number) {
  signedInAt = new Date(Date.now() - minutesAgo * 60_000);
  set = [];
  const response = await route.POST(
    new Request("https://uloggd.com/api/account/password", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "uloggd.session_token=token",
        origin: "https://uloggd.com",
        "x-forwarded-host": "uloggd.com",
      },
      body: JSON.stringify({ newPassword: "first-password-1" }),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as Record<string, unknown>,
    set: set.length,
  };
}

const answers = {
  fresh: await post(1),
  old: await post(16),
  // Two-factor still owed comes first: that refusal is about this session,
  // not about how old it is.
  owed: await (async () => {
    twoFactor = { enabled: true, verified: false };
    const answer = await post(16);
    twoFactor = { enabled: false, verified: false };
    return answer;
  })(),
};

console.log(JSON.stringify(answers));
