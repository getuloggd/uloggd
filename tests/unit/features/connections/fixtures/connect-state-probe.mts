import { mock } from "node:test";

/**
 * Runs the Steam and Twitch connect and callback routes, for
 * `tests/unit/features/connections/connect-state.test.mts`, with whoever is
 * signed in changing between the two halves the way "Mudar de conta" can
 * change it. A child process because the module mocks must be in place
 * before the routes are imported, and the integrations are `server-only`.
 *
 * Only the edges are replaced: the session, the providers (Steam's signature
 * check, Twitch's code exchange) and the write that stores the connection.
 * The routes, the state cookie and the redirects are the real ones. Prints
 * where each request was sent and what reached the providers and the write.
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
let signedIn = A;
const reached: string[] = [];

mock.module("@/server/auth/session", {
  namedExports: {
    getAuthSession: async () => ({ user: { id: signedIn }, session: {} }),
  },
});
mock.module("@/features/auth/mfa-challenge", {
  namedExports: { mfaChallengeRequired: () => false },
});
mock.module("@/integrations/steam/steam-openid", {
  namedExports: {
    STEAM_STATE_COOKIE: "steam_openid_nonce",
    steamAuthorizeUrl: (nonce: string) =>
      `https://steamcommunity.com/openid/login?nonce=${nonce}`,
    verifySteamCallback: async (_params: URLSearchParams, nonce: string) => {
      reached.push(`steam-verify:${nonce}`);
      return "76561198000000000";
    },
  },
});
mock.module("@/integrations/steam/steam", {
  namedExports: { getSteamPlayer: async () => null },
});
mock.module("@/integrations/twitch/twitch-oauth", {
  namedExports: {
    TWITCH_AUTHORIZE: "https://id.twitch.tv/oauth2/authorize",
    TWITCH_STATE_COOKIE: "twitch_oauth_state",
    twitchConfigured: () => true,
    twitchRedirectUri: () => "https://uloggd.com/api/twitch/callback",
    exchangeTwitchCode: async (code: string) => {
      reached.push(`twitch-exchange:${code}`);
      return { login: "canal", id: "123" };
    },
  },
});
mock.module("@/features/connections/server/connect-provider", {
  namedExports: {
    connectSteam: async (user: { id: string }) => {
      reached.push(`steam-connect:${user.id}`);
      return { error: null };
    },
    connectTwitch: async (user: { id: string }) => {
      reached.push(`twitch-connect:${user.id}`);
      return { error: null };
    },
  },
});

process.env.BETTER_AUTH_URL = "https://uloggd.com";
process.env.TWITCH_CLIENT_ID ??= "client";

const { NextRequest } = await import("next/server");
const steamConnect = await import("@/app/api/steam/connect/route");
const steamBack = await import("@/app/api/steam/callback/route");
const twitchConnect = await import("@/app/api/twitch/connect/route");
const twitchBack = await import("@/app/api/twitch/callback/route");

const SITE = "https://squarecloud.app:80";
type Answer = {
  location: string | null;
  cookies: string[];
  reached: string[];
};
const answers: Record<string, Answer> = {};

async function ask(
  name: string,
  handler: (request: InstanceType<typeof NextRequest>) => Promise<Response>,
  path: string,
  options: { as: string; cookie?: string },
) {
  signedIn = options.as;
  reached.length = 0;
  const response = await handler(
    new NextRequest(`${SITE}${path}`, {
      headers: options.cookie ? { cookie: options.cookie } : {},
    }),
  );
  answers[name] = {
    location: response.headers.get("location"),
    cookies: response.headers.getSetCookie(),
    reached: [...reached],
  };
  return answers[name];
}

/** The `name=value` a Set-Cookie line sets, for sending back. */
const pairOf = (lines: string[], name: string) =>
  lines.find((line) => line.startsWith(`${name}=`))?.split(";")[0] ?? "";

const steamStart = await ask(
  "steamStart",
  steamConnect.GET,
  "/api/steam/connect?lang=en",
  { as: A },
);
const steamCookie = pairOf(steamStart.cookies, "steam_openid_nonce");
const steamNonce = new URL(steamStart.location!).searchParams.get("nonce")!;
const steamQuery = "/api/steam/callback?openid.mode=id_res";
await ask("steamSame", steamBack.GET, steamQuery, {
  as: A,
  cookie: steamCookie,
});
await ask("steamSwitched", steamBack.GET, steamQuery, {
  as: B,
  cookie: steamCookie,
});
await ask("steamLegacy", steamBack.GET, steamQuery, {
  as: A,
  cookie: `steam_openid_nonce=${steamNonce}:en`,
});

const twitchStart = await ask(
  "twitchStart",
  twitchConnect.GET,
  "/api/twitch/connect?lang=es",
  { as: A },
);
const twitchCookie = pairOf(twitchStart.cookies, "twitch_oauth_state");
const twitchState = new URL(twitchStart.location!).searchParams.get("state")!;
const twitchQuery = `/api/twitch/callback?code=the-code&state=${twitchState}`;
await ask("twitchSame", twitchBack.GET, twitchQuery, {
  as: A,
  cookie: twitchCookie,
});
await ask("twitchSwitched", twitchBack.GET, twitchQuery, {
  as: B,
  cookie: twitchCookie,
});
await ask("twitchLegacy", twitchBack.GET, twitchQuery, {
  as: A,
  cookie: `twitch_oauth_state=${twitchState}:es`,
});

console.log(
  JSON.stringify({
    answers,
    a: A,
    steam: { cookie: steamCookie, nonce: steamNonce },
    twitch: { cookie: twitchCookie, state: twitchState },
  }),
);
