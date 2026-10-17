import { mock } from "node:test";
import { betterAuth } from "better-auth/minimal";
import { memoryAdapter } from "better-auth/adapters/memory";
import { multiSession, testUtils, twoFactor } from "better-auth/plugins";
import { MAX_DEVICE_ACCOUNTS } from "@/integrations/better-auth/cookies";
import {
  MULTI_SESSION_HTTP_PATHS,
  deviceAccounts,
} from "@/integrations/better-auth/device-accounts";
import { DEVICE_ACCOUNT_PROFILE_SQL } from "@/server/auth/device-account-query";

/**
 * The site's routes under /api/account/accounts, run for real in a child
 * process (see `tests/unit/server/auth/device-accounts-routes.test.mts`).
 * Only the edges are replaced: Better Auth is an in-memory instance with the
 * production plugins, and the connection pool answers the profile query
 * from the identity the transaction opened with, as RLS would, and the
 * switch allowance from a switch below. Everything between (the routes, the
 * service, asOwner, the transaction SQL) is the real code. Prints what each
 * request answered and what the pool was asked.
 */

const SITE = "http://localhost:3100";
const PUSH_ENDPOINT = "https://push.example/browser-endpoint";

const auth = betterAuth({
  baseURL: SITE,
  basePath: "/api/auth",
  secret: "device-accounts-probe-secret-0123456789",
  trustedOrigins: [SITE],
  logger: { disabled: true },
  // As production: profile ids are UUIDs, which the transaction checks.
  advanced: { database: { generateId: "uuid" } },
  database: memoryAdapter({
    user: [],
    session: [],
    account: [],
    verification: [],
    twoFactor: [],
  }),
  emailAndPassword: { enabled: true },
  rateLimit: { enabled: false },
  disabledPaths: [...MULTI_SESSION_HTTP_PATHS],
  session: {
    cookieCache: { enabled: false },
    additionalFields: {
      mfaVerified: { type: "boolean", input: false, defaultValue: false },
      passkeyVerified: { type: "boolean", input: false, defaultValue: false },
    },
  },
  plugins: [
    twoFactor({ issuer: "uloggd", allowPasswordless: true }),
    multiSession({ maximumSessions: MAX_DEVICE_ACCOUNTS }),
    deviceAccounts(),
    testUtils(),
  ],
});

mock.module("@/server/auth/auth", {
  namedExports: { getAuth: () => auth },
});

type Profile = {
  username: string;
  display_name: string;
  avatar_url: string | null;
  verified: boolean;
  suspended: boolean;
};
const profiles = new Map<string, Profile>();
const statements: string[] = [];
const switches = { allowed: true };
/** This browser's push registration, removed as the account it belongs to. */
const pushDeletes: { role: string; profileId: string; values: unknown[] }[] =
  [];

mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      connect: async () => {
        let role = "";
        let profileId = "";
        return {
          query: async (sql: string, values: unknown[] = []) => {
            statements.push(sql);
            if (sql.includes("push_subscriptions")) {
              pushDeletes.push({ role, profileId, values });
              return { rows: [], rowCount: 1 };
            }
            if (sql.startsWith("begin;")) {
              role = /set local role (\w+)/.exec(sql)?.[1] ?? "";
              profileId =
                /set_config\('uloggd\.profile_id', '([^']*)'/.exec(sql)?.[1] ??
                "";
              return { rows: [] };
            }
            if (sql === DEVICE_ACCOUNT_PROFILE_SQL) {
              // private.current_profile_id(): the transaction's own account.
              const profile =
                role === "uloggd_authenticated"
                  ? profiles.get(profileId)
                  : undefined;
              return {
                rows: profile ? [{ id: profileId, ...profile }] : [],
              };
            }
            if (sql.includes("claim_api_rate_limit"))
              return {
                rows: [
                  {
                    allowed: switches.allowed,
                    reset_at: new Date(Date.now() + 90_000).toISOString(),
                  },
                ],
              };
            return { rows: [] };
          },
          release: () => {},
        };
      },
    }),
  },
});

const { GET: list } = await import("@/app/api/account/accounts/route");
const { POST: switchTo } =
  await import("@/app/api/account/accounts/switch/route");
const { POST: leave } = await import("@/app/api/account/accounts/leave/route");

/** Every cookie the answers set, kept like a browser keeps them. */
function apply(setCookies: string[], previous: string) {
  const jar = new Map(
    previous
      .split(/;\s*/)
      .filter(Boolean)
      .map((pair) => [pair.slice(0, pair.indexOf("=")), pair] as const),
  );
  for (const line of setCookies) {
    const pair = line.split(";")[0];
    const name = pair.slice(0, pair.indexOf("="));
    // An empty value is an expiry; a signed value may itself end in "=".
    if (/max-age=0/i.test(line) || pair === `${name}=`) jar.delete(name);
    else jar.set(name, pair);
  }
  return [...jar.values()].join("; ");
}

type Answer = {
  status: number;
  cacheControl: string | null;
  retryAfter: string | null;
  setCookies: string[];
  text: string;
  body: Record<string, unknown> | null;
  jar: string;
};

async function ask(
  handler: (request: Request) => Promise<Response>,
  path: string,
  jar: string,
  options: {
    body?: Record<string, unknown>;
    headers?: Record<string, string>;
  } = {},
): Promise<Answer> {
  const response = await handler(
    new Request(`${SITE}/api/account/accounts${path}`, {
      method: options.body ? "POST" : "GET",
      headers: {
        host: "localhost:3100",
        cookie: jar,
        ...(options.body
          ? { origin: SITE, "content-type": "application/json" }
          : { "sec-fetch-site": "same-origin" }),
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    }),
  );
  const text = await response.text();
  const setCookies = response.headers.getSetCookie();
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    retryAfter: response.headers.get("retry-after"),
    setCookies,
    text,
    body: text ? JSON.parse(text) : null,
    jar: apply(setCookies, jar),
  };
}

const context = await auth.$context;
async function person(name: string, overrides: Record<string, unknown> = {}) {
  const user = await context.test.saveUser(
    context.test.createUser({ ...overrides }),
  );
  profiles.set(user.id, {
    username: name,
    display_name: name.toUpperCase(),
    avatar_url: null,
    verified: false,
    suspended: name === "banned",
  });
  return user;
}
const a = await person("alpha");
const b = await person("bravo", { twoFactorEnabled: true });
const banned = await person("banned");
const stranger = await person("stranger");

/** A browser that signs in to each account in turn. */
async function browser(...users: { id: string }[]) {
  let jar = "";
  for (const user of users) {
    const login = await context.test.login({
      userId: user.id,
      session: { mfaVerified: true, passkeyVerified: true },
    });
    // The new session's cookie replaces the active one; reading the list
    // writes its device cookie, as the site does when the menu opens.
    jar = apply([login.headers.get("cookie")!], jar);
    jar = (await ask(list, "", jar)).jar;
  }
  return jar;
}

/** Every session token the store has held, for the answers to be checked against. */
const tokens = new Set<string>();
async function noteTokens() {
  for (const row of (await context.adapter.findMany({
    model: "session",
  })) as { token: string }[])
    tokens.add(row.token);
}

const results: Record<string, Answer> = {};
let mine = await browser(a, banned, b);
const theirs = await browser(stranger);
await noteTokens();

statements.length = 0;
results.list = await ask(list, "", mine);
const listStatements = [...statements];
mine = results.list.jar;
const handles = Object.fromEntries(
  (results.list.body!.accounts as { id: string; handle: string }[]).map(
    (entry) => [entry.id, entry.handle],
  ),
);
const theirHandle = (
  (await ask(list, "", theirs)).body!.accounts as { handle: string }[]
)[0].handle;

results.crossSite = await ask(list, "", mine, {
  headers: { "sec-fetch-site": "cross-site" },
});
results.crossOrigin = await ask(switchTo, "/switch", mine, {
  body: { handle: handles[a.id] },
  headers: { origin: "https://elsewhere.example" },
});
results.keyed = await ask(list, "", mine, {
  headers: { authorization: "Bearer ulg_live_fixture" },
});
results.invalid = await ask(leave, "/leave", mine, {
  body: { then: "later" },
});
results.foreign = await ask(switchTo, "/switch", mine, {
  body: { handle: theirHandle },
});

results.toA = await ask(switchTo, "/switch", mine, {
  body: { handle: handles[a.id] },
});
mine = results.toA.jar;
results.toB = await ask(switchTo, "/switch", mine, {
  body: { handle: handles[b.id] },
});
mine = results.toB.jar;

switches.allowed = false;
results.limited = await ask(switchTo, "/switch", mine, {
  body: { handle: handles[a.id] },
});
switches.allowed = true;

// A tab still showing A, while B is the active account now.
results.stale = await ask(leave, "/leave", mine, {
  body: { then: "next", push_endpoint: PUSH_ENDPOINT },
  headers: { "x-uloggd-viewer": a.id },
});
const pushAfterStale = pushDeletes.length;
// Not an endpoint a push service hands out: nothing happens.
results.badPush = await ask(leave, "/leave", mine, {
  body: { then: "next", push_endpoint: "http://push.example/browser" },
  headers: { "x-uloggd-viewer": b.id },
});
const pushAfterBad = pushDeletes.length;
// "Sair" for good: this browser's push endpoint goes along.
results.leaveNext = await ask(leave, "/leave", mine, {
  body: { then: "next", push_endpoint: PUSH_ENDPOINT },
  headers: { "x-uloggd-viewer": b.id },
});
mine = results.leaveNext.jar;
results.after = await ask(list, "", mine);
// Leaving without it ("Entrar de novo" signs the same account back in) keeps
// the account's notifications here.
const pushBeforeKeep = pushDeletes.length;
results.leaveKeep = await ask(leave, "/leave", mine, {
  body: { handle: handles[banned.id], then: "next" },
});
const pushAfterKeep = pushDeletes.length;

await noteTokens();

console.log(
  JSON.stringify({
    results,
    listStatements,
    ids: { a: a.id, b: b.id, banned: banned.id, stranger: stranger.id },
    handles,
    tokens: [...tokens],
    profileSql: DEVICE_ACCOUNT_PROFILE_SQL,
    push: {
      endpoint: PUSH_ENDPOINT,
      deletes: pushDeletes,
      afterStale: pushAfterStale,
      afterBad: pushAfterBad,
      keptOnLeave: pushAfterKeep - pushBeforeKeep,
    },
  }),
);
