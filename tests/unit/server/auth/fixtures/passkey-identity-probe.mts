import { mock } from "node:test";

/**
 * Follows the passkey flag from Better Auth's session to the transaction a
 * request opens, and prints what each step saw. Run in a child process by
 * `tests/unit/server/auth/passkey-identity.test.mts`: module mocks have to be
 * in place before the modules are imported, and their `server-only` markers
 * need the react-server condition.
 *
 * Only the edges are replaced: Better Auth's `getSession` (one session per
 * cookie value), the key lookup, the connection pool and the request headers
 * a page reads. `sessionFromHeaders`, `getAuthUser`, `identifyRequest`,
 * `asOwner`, `withRequestDatabase` and `identityTransactionSql` are the
 * real ones.
 */

const PROFILE = "00000000-0000-4000-8000-0000000000aa";

const sessions: Record<
  string,
  {
    mfaVerified: boolean;
    passkeyVerified?: boolean;
    twoFactorEnabled?: boolean;
    legacyMfaReenrollment?: boolean;
  }
> = {
  passkey: { mfaVerified: true, passkeyVerified: true },
  password: { mfaVerified: true, passkeyVerified: false },
  // A session row written by the previous build, before the column existed.
  older: { mfaVerified: true },
  // A switch into the account, or a passkey sign-in before its code.
  owing: { mfaVerified: false },
  // No second factor at all: nothing is owed.
  plain: { mfaVerified: false, twoFactorEnabled: false },
  // Only marked for re-enrolment: no code it could give.
  reenrolling: {
    mfaVerified: false,
    twoFactorEnabled: false,
    legacyMfaReenrollment: true,
  },
};

mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const token = /uloggd\.session_token=([^;\s]+)/.exec(
            headers.get("cookie") ?? "",
          )?.[1];
          const found = token ? sessions[token] : undefined;
          if (!found) return null;
          const {
            twoFactorEnabled = true,
            legacyMfaReenrollment = false,
            ...session
          } = found;
          return {
            user: {
              id: PROFILE,
              email: "fixture@uloggd.invalid",
              twoFactorEnabled,
              legacyMfaReenrollment,
              legacyPasskeyReenrollment: false,
            },
            session: {
              id: `session-${token}`,
              createdAt: new Date(),
              ...session,
            },
          };
        },
      },
    }),
  },
});
// What a page or a route handler reads its request from.
let pageHeaders = new Headers();
mock.module("next/headers", {
  namedExports: { headers: async () => pageHeaders },
});
mock.module("@/server/api/api-server", {
  namedExports: {
    serverApi: {},
    settleServer: async () => ({ data: null }),
  },
});

const statements: string[] = [];
mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      query: async () => ({
        rows: [
          { key_id: "key", profile_id: PROFILE, scopes: ["profile.read"] },
        ],
      }),
      connect: async () => ({
        query: async (sql: string) => {
          statements.push(sql);
          return { rows: [] };
        },
        release: () => {},
      }),
    }),
  },
});

const { identifyRequest } = await import("@/server/auth/api-identity");
const { getAuthUser, getAuthSession } = await import("@/server/auth/session");
const { asOwner } = await import("@/server/api/owner");
const { ownedDatabase, backendOwnedDatabase } =
  await import("@/server/db/owned-database");

const site = "http://localhost:3100";
const asked = (headers: Record<string, string>) =>
  new Request(`${site}/api/v1/me`, {
    headers: { host: "localhost:3100", origin: site, ...headers },
  });

const identities: Record<string, unknown> = {};
for (const token of Object.keys(sessions))
  identities[token] = await identifyRequest(
    asked({ cookie: `uloggd.session_token=${token}` }),
  );
identities.key = await identifyRequest(
  asked({ authorization: "Bearer ulg_live_fixture" }),
);

// Who a page or a route handler acts as, and the session it can still see.
const pages: Record<string, { user: string | null; session: string | null }> =
  {};
for (const token of Object.keys(sessions)) {
  pageHeaders = new Headers({ cookie: `uloggd.session_token=${token}` });
  pages[token] = {
    user: (await getAuthUser())?.id ?? null,
    session: (await getAuthSession())?.user.id ?? null,
  };
}

const opened: Record<string, string> = {};
const open = async (name: string, call: () => Promise<unknown>) => {
  statements.length = 0;
  await call();
  opened[name] = statements[0];
};
await open("passkey", () => asOwner(PROFILE, async () => null, true, true));
await open("mfa only", () => asOwner(PROFILE, async () => null, true));
await open("anonymous", () => asOwner(null, async () => null));
// The moderation route hands its AuthUser to ownedDatabase as it is.
const staff = {
  id: PROFILE,
  email: null,
  sessionId: "session-passkey",
  mfaVerified: true,
  passkeyVerified: true,
};
await open("owned passkey", () => ownedDatabase(staff, async () => null));
await open("owned without flag", () =>
  ownedDatabase({ id: PROFILE, mfaVerified: true }, async () => null),
);
await open("backend passkey", () =>
  backendOwnedDatabase(staff, async () => null),
);

console.log(JSON.stringify({ identities, opened, pages }));
