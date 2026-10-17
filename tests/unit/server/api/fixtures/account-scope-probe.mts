import { mock } from "node:test";

/**
 * Runs `apiRoute` (src/server/api/route.ts) for
 * `tests/unit/server/api/account-scope.test.mts`: the stale-tab guard on
 * writes and the per-credential browser cache. A child process because the
 * module mocks must be in place before the module is imported, and it is
 * `server-only`.
 *
 * Only the edges are replaced: who is asking, the key's rate counter, the
 * transaction and the media queue. Who is asking is read from the request,
 * so each case says it: `authorization: Bearer key` is A's key, `x-probe:
 * anonymous` is nobody, `x-probe: owes` is A's session still owing its
 * second factor, and anything else is A's session. `apiRoute` itself is the
 * real one. Prints each answer, whether the handler ran, the identity it was
 * given and the account its transaction ran as.
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";
let ran = false;
let given: string | null = null;
let actedAs: string | null = null;

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async (request: Request) => {
      if (request.headers.get("authorization"))
        return { kind: "key", keyId: "key", profileId: A, scopes: [] };
      if (request.headers.get("x-probe") === "anonymous") return null;
      const owes = request.headers.get("x-probe") === "owes";
      return {
        kind: "session",
        profileId: A,
        sessionId: "session",
        mfaVerified: !owes,
        passkeyVerified: false,
        secondFactorOwed: owes,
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
    ) => {
      actedAs = profileId;
      return run({ query: async () => ({ rows: [] }) });
    },
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: { scheduleMediaCleanup: () => {} },
});

const { apiRoute } = await import("@/server/api/route");

const handle = async ({
  identity,
  db,
}: {
  identity: { profileId: string } | null;
  db: (run: (client: unknown) => Promise<unknown>) => Promise<unknown>;
}) => {
  ran = true;
  given = identity?.profileId ?? null;
  await db(async () => null);
  return { data: { ok: true } };
};
const owned = apiRoute({ bucket: "write", handle });
const open = apiRoute({ public: true, bucket: "read", handle });
const shared = apiRoute({
  public: true,
  bucket: "read",
  browserCache: () => 60,
  handle,
});

type Handler = (request: Request) => Promise<Response>;
const answers: Record<string, unknown> = {};

async function ask(
  name: string,
  handler: Handler,
  method: string,
  headers: Record<string, string> = {},
) {
  ran = false;
  given = null;
  actedAs = null;
  const response = await handler(
    new Request("https://uloggd.com/api/v1/probe", {
      method,
      headers,
      body: method === "GET" || method === "HEAD" ? undefined : "{}",
    }),
  );
  answers[name] = {
    status: response.status,
    body: await response.json().catch(() => null),
    ran,
    given,
    actedAs,
    cacheControl: response.headers.get("cache-control"),
    vary: response.headers.get("vary"),
  };
}

const viewer = (id: string) => ({ "x-uloggd-viewer": id });

// The stale-tab guard.
await ask("writeAsShown", owned, "POST", viewer(A));
await ask("writeStale", owned, "POST", viewer(B));
await ask("patchStale", owned, "PATCH", viewer(B));
await ask("deleteStale", owned, "DELETE", viewer(B));
await ask("writeUnnamed", owned, "POST");
await ask("readStale", owned, "GET", viewer(B));
await ask("keyStale", owned, "POST", {
  ...viewer(B),
  authorization: "Bearer key",
});
await ask("anonymousStale", open, "POST", {
  ...viewer(B),
  "x-probe": "anonymous",
});

// The browser cache.
await ask("anonymousRead", open, "GET", { "x-probe": "anonymous" });
await ask("signedInShared", shared, "GET");
await ask("signedInRead", open, "GET");
await ask("anonymousWrite", open, "POST", { "x-probe": "anonymous" });

// A session owing its second factor.
const owes = { "x-probe": "owes" };
await ask("owesRead", owned, "GET", owes);
await ask("owesWrite", owned, "POST", { ...owes, ...viewer(A) });
await ask("owesUnnamed", owned, "DELETE", owes);
await ask("owesStale", owned, "POST", { ...owes, ...viewer(B) });
await ask("owesPublicRead", open, "GET", owes);
await ask("owesPublicWrite", open, "POST", owes);
await ask("owesShared", shared, "GET", owes);
await ask("signedInOwned", owned, "GET");

console.log(JSON.stringify({ answers }));
