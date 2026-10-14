import { mock } from "node:test";

/**
 * Runs the redirecting route handlers against a request whose URL is the
 * internal listener Square Cloud hands the process, and prints where each one
 * sends the browser. Run in a child process by `public-redirects.test.mts`,
 * because module mocks have to be in place before the routes are imported.
 *
 * `namedExports` rather than `exports`: CI runs Node 22, which has only the
 * former.
 */
const scenario = process.argv[2] as
  "signed-out" | "signed-in" | "new-account" | "owes-mfa" | "bootstrap-fails";
const session =
  scenario === "signed-out"
    ? null
    : { user: { id: "00000000-0000-4000-8000-000000000001" }, session: {} };

mock.module("@/server/auth/session", {
  namedExports: {
    sessionFromHeaders: async () => session,
    getAuthSession: async () => session,
  },
});
mock.module("@/server/api/api-server", {
  namedExports: {
    serverApi: {
      post: async () => {
        // What the database answers a session it refuses: the account API
        // throws, as it did in production for a session owing its code.
        if (scenario === "bootstrap-fails" || scenario === "owes-mfa")
          throw Object.assign(new Error("The rules refuse this."), {
            code: "forbidden",
            status: 403,
          });
        return {
          data: { username: scenario === "new-account" ? null : "someone" },
        };
      },
    },
  },
});
mock.module("@/server/auth/auth", {
  namedExports: {
    getAuth: () => ({
      api: { signOut: async () => new Response(null, { status: 200 }) },
    }),
  },
});
mock.module("@/features/auth/mfa-challenge", {
  namedExports: { mfaChallengeRequired: () => scenario === "owes-mfa" },
});

process.env.BETTER_AUTH_URL = "https://uloggd.com";
process.env.TWITCH_CLIENT_ID ??= "client";
process.env.TWITCH_CLIENT_SECRET ??= "secret";
process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";

const { NextRequest } = await import("next/server");
const internal = "https://squarecloud.app:80";
const lang = { params: Promise.resolve({ lang: "pt-BR" }) } as never;
const bad = { params: Promise.resolve({ lang: "xx" }) } as never;

const callback = await import("@/app/[lang]/(platform)/auth/callback/route");
const signout = await import("@/app/[lang]/(platform)/auth/signout/route");
const steamConnect = await import("@/app/api/steam/connect/route");
const steamBack = await import("@/app/api/steam/callback/route");
const twitchConnect = await import("@/app/api/twitch/connect/route");
const twitchBack = await import("@/app/api/twitch/callback/route");

const at = (
  path: string,
  init?: ConstructorParameters<typeof NextRequest>[1],
) => new NextRequest(`${internal}${path}`, init);

const answers: Record<string, string | null> = {};
const record = async (name: string, response: Promise<Response> | Response) =>
  (answers[name] = (await response).headers.get("location"));

await record(
  "callback",
  callback.GET(at("/pt-BR/auth/callback?next=/pt-BR/lists"), lang),
);
await record("callback-locale", callback.GET(at("/xx/auth/callback"), bad));
await record(
  "signout",
  signout.POST(
    at("/pt-BR/auth/signout", {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    }),
    lang,
  ),
);
await record(
  "steam-connect",
  steamConnect.GET(at("/api/steam/connect?lang=pt-BR")),
);
await record(
  "steam-callback",
  steamBack.GET(at("/api/steam/callback?openid.mode=cancel")),
);
await record(
  "twitch-connect",
  twitchConnect.GET(at("/api/twitch/connect?lang=pt-BR")),
);
await record(
  "twitch-callback",
  twitchBack.GET(at("/api/twitch/callback?error=access_denied")),
);
console.log(JSON.stringify(answers));
