import { mock } from "node:test";

/**
 * Runs `GET /api/people/suggest` against a database that only records what it
 * is asked, and prints each answer beside the statements behind it. Run in a
 * child process by `tests/unit/features/search/people-suggest-route.test.mts`,
 * as `api-route-probe.mts` is: module mocks have to be in place before the
 * route is imported, and `server-only` needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the rate counter, the
 * transaction and the media queue. `apiRoute`, the reader and its SQL are the
 * real ones; what that SQL does with real rows is `tests/db/people-suggest`.
 */

// The pictures' public origin is the default one, whatever the shell has.
delete process.env.NEXT_PUBLIC_MEDIA_BASE_URL;

const VIEWER = "00000000-0000-4000-8000-000000000001";
const PERSON = "00000000-0000-4000-8000-000000000002";
const PICTURE = "00000000-0000-4000-8000-000000000003";

type Call = { sql: string; values: unknown[]; as: string | null };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    // "Bearer key:<scopes>" is a key; `x-probe-identity: none` is nobody;
    // `x-probe-identity: owed` is a session that still owes its second
    // factor; anything else is a signed-in session.
    identifyRequest: async (request: Request) => {
      const asked = request.headers.get("x-probe-identity");
      if (asked === "none") return null;
      const token = /^Bearer key:(.*)$/.exec(
        request.headers.get("authorization") ?? "",
      )?.[1];
      if (token !== undefined)
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: token ? token.split(",") : [],
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: asked !== "owed",
        passkeyVerified: false,
        secondFactorOwed: asked === "owed",
      };
    },
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values, as: profileId });
          return { rows: respond(clean, values) };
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

const suggest = await import("@/app/api/people/suggest/route");

async function run(
  query: string,
  init: { key?: string; identity?: "none" | "owed"; rows?: unknown[] } = {},
) {
  calls = [];
  respond = () => init.rows ?? [];
  const headers: Record<string, string> = {};
  if (init.key !== undefined) headers.authorization = `Bearer key:${init.key}`;
  if (init.identity) headers["x-probe-identity"] = init.identity;
  const response = await suggest.GET(
    new Request(`https://uloggd.com/api/people/suggest${query}`, { headers }),
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    body: (await response.json()) as Record<string, unknown>,
    calls,
  };
}

/** Two people as the reader's statement returns them, in its order. */
const ROWS = [
  {
    id: PERSON,
    username: "ana",
    display_name: "Ana",
    avatar_url: `avatars/${PERSON}/${PICTURE}.webp`,
    verified: true,
  },
  {
    id: VIEWER,
    username: "anabel",
    display_name: null,
    avatar_url: null,
    verified: null,
  },
];

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};
answers.found = await run("?q=ana", { rows: ROWS });
answers.upper = await run("?q=%20AnA%20");
answers.wildcards = await run(`?q=${encodeURIComponent("a_b%c\\")}`);
answers.fullWidth = await run(`?q=${encodeURIComponent("ａｎａ")}`);
answers.missing = await run("");
answers.empty = await run("?q=");
answers.blank = await run("?q=%20%20");
answers.longest = await run(`?q=${"a".repeat(80)}`);
answers.tooLong = await run(`?q=${"a".repeat(81)}`);
answers.anonymous = await run("?q=ana", { identity: "none" });
answers.key = await run("?q=ana", { key: "profile.read" });
answers.owed = await run("?q=ana", { identity: "owed" });

console.log(
  JSON.stringify({ viewer: VIEWER, person: PERSON, picture: PICTURE, answers }),
);
