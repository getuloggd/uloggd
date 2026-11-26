import { mock } from "node:test";

/**
 * Runs `POST /api/v1/lists/{id}/duplicate` and the credit on
 * `GET /api/v1/lists/{id}` against a database that only records what it is
 * asked and answers what each scenario gives it, and prints each answer
 * beside the statements behind it. Run in a child process by
 * `tests/unit/server/api/list-duplicate.test.mts`, for the reasons
 * `list-shapes-probe.mts` gives: module mocks before the routes are
 * imported, and the react-server condition for `server-only`.
 *
 * Only the edges are replaced (who is asking, the rate counter, the
 * transaction, the media queue); `apiRoute`, the body readers, the refusal
 * reading and the handlers are the real ones. What the database does with
 * the statements is tests/db/duplicate-list.test.mts; the request over the
 * wire is tests/e2e/api-v1.spec.ts.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SOURCE = id(0xa1);
const COPY = id(0xa2);

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];
type Who = "session" | "none" | { key: string };

let who: Who = "session";
let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => {
      if (who === "none") return null;
      if (typeof who === "object")
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: who.key.split(","),
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: true,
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
      _profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values });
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

const duplicate = await import("@/app/api/v1/lists/[id]/duplicate/route");
const list = await import("@/app/api/v1/lists/[id]/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    raw?: string;
    as?: Who;
    responder?: Responder;
  } = {},
) {
  calls = [];
  who = init.as ?? "session";
  respond = init.responder ?? (() => []);
  const body =
    init.raw ??
    (init.body === undefined ? undefined : JSON.stringify(init.body));
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body,
    }),
  );
  return {
    status: response.status,
    body: (await response.json().catch(() => null)) as Record<
      string,
      unknown
    > | null,
    calls,
  };
}

/** A database refusal, as the driver raises it. */
const refuse = (code: string, message: string, hint?: string) => {
  throw Object.assign(new Error(message), { code, hint });
};

/** The copy, as duplicate_game_list returns it and the route selects it. */
const copy = (name: string) => ({
  id: COPY,
  public_id: "Copy12345",
  name,
  description: "The description",
  visibility: "PRIVATE",
  ranked: false,
  kind: "TIERLIST",
  tier_shape: "PYRAMID",
  comments_scope: "EVERYONE",
  created_at: "2026-11-26T00:00:00Z",
  draft: true,
});

/** Finds the source, then copies it, or refuses as the database would. */
const copying =
  (refusal?: [string, string, string?]): Responder =>
  (sql, values) => {
    if (sql.startsWith("select id from public.game_lists"))
      return [{ id: SOURCE }];
    if (sql.includes("public.duplicate_game_list(")) {
      if (refusal) refuse(...refusal);
      return [copy((values[1] as string | null) ?? "Original")];
    }
    return [];
  };

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};
const post = (
  ref: string,
  init: { body?: unknown; raw?: string; as?: Who; responder?: Responder } = {},
) =>
  run(duplicate.POST, `/api/v1/lists/${ref}/duplicate`, {
    method: "POST",
    responder: copying(),
    ...init,
  });

answers.named = await post(SOURCE, { body: { name: "  Top 15 (copy)  " } });
answers.byPublicId = await post("Top15abcd", { body: { name: "Top 15" } });
answers.noBody = await post(SOURCE);
answers.blankName = await post(SOURCE, { body: { name: "   " } });
// 97 letters and a two-unit emoji, then the suffix: 105 code points.
answers.longName = await post(SOURCE, {
  body: { name: `${"a".repeat(97)}\u{1F3AE} (copy)` },
});
answers.nameNotText = await post(SOURCE, { body: { name: 5 } });
answers.nameTooLong = await post(SOURCE, {
  body: { name: "a".repeat(1001) },
});
answers.notJson = await post(SOURCE, { raw: "[1]" });
answers.badId = await post("not%20a%20list");
answers.missing = await post(SOURCE, { responder: () => [] });
answers.unreadable = await post(SOURCE, {
  responder: copying(["P0002", "list not found"]),
});
answers.rateLimited = await post(SOURCE, {
  responder: copying(["53400", "rate limited", "1800"]),
});
answers.suspended = await post(SOURCE, {
  responder: copying(["42501", "account suspended"]),
});
answers.visitor = await post(SOURCE, { as: "none" });
answers.readKey = await post(SOURCE, { as: { key: "lists.read" } });
answers.writeOnlyKey = await post(SOURCE, { as: { key: "lists.write" } });
answers.writeKey = await post(SOURCE, {
  as: { key: "lists.read,lists.write" },
  body: { name: "Mine now" },
});

// The credit on a copy, as the list read answers it.
const ORIGIN = {
  public_id: "Orig12345",
  name: "Original",
  owner: { username: "owner", display_name: "The Owner" },
};
const detail =
  (credit: unknown): Responder =>
  (sql) => {
    if (sql.startsWith("select l.id,l.public_id,l.profile_id"))
      return [
        {
          id: COPY,
          public_id: "Copy12345",
          profile_id: VIEWER,
          name: "Original (copy)",
          description: null,
          visibility: "PRIVATE",
          ranked: false,
          kind: "COLLECTION",
          tier_shape: "ROWS",
          comments_scope: "EVERYONE",
          draft: true,
          created_at: "2026-11-26T00:00:00Z",
          updated_at: "2026-11-26T00:00:00Z",
          folders: [],
          profiles: { username: "viewer" },
          duplicated_from: credit,
        },
      ];
    if (sql.startsWith("select case when $4='TIERLIST'"))
      return [{ live_ids: [], covers: [], viewer_states: [] }];
    return [];
  };
answers.detailCredited = await run(list.GET, `/api/v1/lists/${COPY}`, {
  responder: detail(ORIGIN),
});
answers.detailUncredited = await run(list.GET, `/api/v1/lists/${COPY}`, {
  as: "none",
  responder: detail(null),
});

console.log(
  JSON.stringify({ ids: { SOURCE, COPY, OWNER }, origin: ORIGIN, answers }),
);
