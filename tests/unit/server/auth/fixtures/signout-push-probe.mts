import { mock } from "node:test";

/**
 * Runs POST /[lang]/auth/signout, for
 * `tests/unit/server/auth/signout-push.test.mts`, with and without this
 * browser's push endpoint in the body. A child process because the module
 * mocks must be in place before the route is imported, and it is
 * `server-only` underneath.
 *
 * Replaced: Better Auth (two accounts in the browser, a sign-out that
 * succeeds), the one-account leave, and the connection pool, which records
 * each statement with the identity its transaction opened with. The route,
 * the endpoint check and the per-account delete are the real ones.
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
const ENDPOINT = "https://push.example/browser-endpoint";
const reached: string[] = [];
const deletes: { role: string; profileId: string; values: unknown[] }[] = [];

mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: {
        listDeviceAccounts: async () => {
          reached.push("list");
          return {
            accounts: [{ userId: A }, { userId: B }],
            active: "handle-a",
            pending: false,
          };
        },
        signOut: async () => {
          reached.push("signOut");
          // Expired as Better Auth's `expireCookie` expires them.
          return new Response(null, {
            status: 200,
            headers: [
              [
                "set-cookie",
                "uloggd.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
              ],
              [
                "set-cookie",
                "uloggd.session_token_multi-abc=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax",
              ],
            ],
          });
        },
      },
    }),
  },
});
mock.module("@/server/auth/device-accounts", {
  namedExports: {
    leaveDeviceAccount: async () => {
      reached.push("leave");
      return {
        ok: true,
        answer: { left: { handle: "handle-a", id: A }, active: null },
        cookies: [],
      };
    },
  },
});
mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      connect: async () => {
        let role = "";
        let profileId = "";
        return {
          query: async (sql: string, values: unknown[] = []) => {
            if (sql.startsWith("begin;")) {
              role = /set local role (\w+)/.exec(sql)?.[1] ?? "";
              profileId =
                /set_config\('uloggd\.profile_id', '([^']*)'/.exec(sql)?.[1] ??
                "";
            } else if (sql.includes("push_subscriptions"))
              deletes.push({ role, profileId, values });
            return { rows: [], rowCount: 1 };
          },
          release: () => {},
        };
      },
    }),
  },
});

process.env.BETTER_AUTH_URL = "https://uloggd.com";

const { NextRequest } = await import("next/server");
const { POST } = await import("@/app/[lang]/(platform)/auth/signout/route");

const lang = { params: Promise.resolve({ lang: "en" }) } as never;
const answers: Record<string, unknown> = {};

async function ask(
  name: string,
  path: string,
  body?: URLSearchParams | string,
  type?: string,
) {
  reached.length = 0;
  deletes.length = 0;
  const response = await POST(
    new NextRequest(`https://uloggd.com${path}`, {
      method: "POST",
      headers: {
        origin: "https://uloggd.com",
        host: "uloggd.com",
        "sec-fetch-site": "same-origin",
        ...(type ? { "content-type": type } : {}),
      },
      body,
    }),
    lang,
  );
  answers[name] = {
    status: response.status,
    location: response.headers.get("location"),
    setCookies: response.headers.getSetCookie(),
    reached: [...reached],
    deletes: [...deletes],
  };
}

await ask(
  "everyWithPush",
  "/en/auth/signout",
  new URLSearchParams({ push_endpoint: ENDPOINT }),
);
await ask("everyWithout", "/en/auth/signout");
await ask(
  "everyInsecure",
  "/en/auth/signout",
  new URLSearchParams({ push_endpoint: "http://push.example/x" }),
);
await ask(
  "everyJson",
  "/en/auth/signout",
  JSON.stringify({ push_endpoint: ENDPOINT }),
  "application/json",
);
await ask(
  "currentWithPush",
  "/en/auth/signout?scope=current",
  new URLSearchParams({ push_endpoint: ENDPOINT }),
);
await ask(
  "currentForm",
  "/en/auth/signout?scope=current",
  new URLSearchParams(),
);

console.log(JSON.stringify({ answers, a: A, b: B, endpoint: ENDPOINT }));
