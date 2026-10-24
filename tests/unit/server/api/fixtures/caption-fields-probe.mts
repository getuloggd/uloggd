import { mock } from "node:test";

/**
 * Sends the caption fields of phase 3 (docs/architecture/rich-text.md,
 * section 7) through the /api/v1 routes that write them, at their limit and
 * past it, and reads the plain words the API answers beside a rich field,
 * against a database that only records what it is asked. Prints each answer
 * beside the statements behind it. Run in a child process by
 * `tests/unit/server/api/caption-fields.test.mts`: module mocks have to be in
 * place before a route is imported, and the routes' `server-only` marker
 * needs the react-server condition.
 *
 * Only the edges are replaced: who is asking (a signed-in session), the rate
 * counter, the transaction, the media queue and the catalogue. `apiRoute`,
 * the body readers, the error mapping and the handlers are the real ones, so
 * a refusal here is the refusal a request gets.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const LIST = "00000000-0000-4000-8000-0000000000b1";
const ITEM = "00000000-0000-4000-8000-0000000000b2";
const SHOT = "00000000-0000-4000-8000-0000000000b3";
const REVIEW = "00000000-0000-4000-8000-0000000000b4";

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async () => ({
      kind: "session",
      profileId: VIEWER,
      sessionId: "session",
      mfaVerified: true,
    }),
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
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async () => [],
    getGamesForRows: async () => [],
  },
});

const lists = await import("@/app/api/v1/lists/route");
const list = await import("@/app/api/v1/lists/[id]/route");
const item = await import("@/app/api/v1/lists/[id]/items/[item_id]/route");
const reviews = await import("@/app/api/v1/reviews/route");
const shot = await import("@/app/api/v1/screenshots/[id]/route");
const gallery =
  await import("@/app/api/v1/profiles/[username]/screenshots/route");
const activity = await import("@/app/api/v1/activity/route");
const people = await import("@/app/api/v1/search/people/route");
const connections =
  await import("@/app/api/v1/profiles/[username]/connections/route");
const discovery = await import("@/app/api/v1/discovery/people/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  method: string,
  body: unknown,
  responder: Responder,
) {
  calls = [];
  respond = responder;
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method,
      headers: {
        origin: "https://uloggd.com",
        host: "uloggd.com",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
    calls,
  };
}

const emoji = "\u{1F3AE}";
/** Texts at a limit in code points (each emoji is one, two UTF-16 units), with
 * whitespace around that is not counted, and one code point past it. */
const at = (max: number) => `\n  ${emoji.repeat(max)}  \n`;
const past = (max: number) => "a".repeat(max + 1);
const answers: Record<string, unknown> = {};

// A list: made, then changed.
const made: Responder = (sql) =>
  sql.includes("public.create_game_list(") ? [{ id: LIST }] : [];
answers.listPostAt = await run(
  lists.POST,
  "/api/v1/lists",
  "POST",
  { name: "Uma lista", description: at(500) },
  made,
);
answers.listPostPast = await run(
  lists.POST,
  "/api/v1/lists",
  "POST",
  { name: "Uma lista", description: past(500) },
  made,
);
const stored: Responder = (sql) =>
  sql.startsWith("select id, name, description, visibility, ranked")
    ? [
        {
          id: LIST,
          name: "Uma lista",
          description: "Antes",
          visibility: "PUBLIC",
          ranked: false,
        },
      ]
    : sql.startsWith("select l.id, l.public_id")
      ? [{ id: LIST }]
      : [];
for (const [name, description] of [
  ["listPatchAt", at(500)],
  ["listPatchPast", past(500)],
  ["listPatchEmpty", "  \n "],
] as const)
  answers[name] = await run(
    list.PATCH,
    `/api/v1/lists/${LIST}`,
    "PATCH",
    { description },
    stored,
  );
// A list's new name, which update_game_list counts the same way: 1 to 100.
for (const [key, name] of [
  ["listNameAt", at(100)],
  ["listNamePast", past(100)],
] as const)
  answers[key] = await run(
    list.PATCH,
    `/api/v1/lists/${LIST}`,
    "PATCH",
    { name },
    stored,
  );

// A list item's note.
const located: Responder = (sql) =>
  sql.startsWith("select id, 0 as igdb_id from public.game_lists")
    ? [{ id: LIST, igdb_id: 0 }]
    : sql.startsWith("select id, igdb_id from public.game_list_items")
      ? [{ id: ITEM, igdb_id: 900_012 }]
      : sql.startsWith("select id, igdb_id, game_slug, position, note")
        ? [{ id: ITEM }]
        : [];
for (const [name, note] of [
  ["itemAt", at(300)],
  ["itemPast", past(300)],
] as const)
  answers[name] = await run(
    item.PATCH,
    `/api/v1/lists/${LIST}/items/${ITEM}`,
    "PATCH",
    { note },
    located,
  );

// A review aspect's note.
const reviewed: Responder = (sql) =>
  sql.includes("public.create_review(") ? [{ id: REVIEW }] : [];
for (const [name, note] of [
  ["aspectAt", at(240)],
  ["aspectPast", past(240)],
  ["aspectBlank", "   "],
] as const)
  answers[name] = await run(
    reviews.POST,
    "/api/v1/reviews",
    "POST",
    {
      igdb_id: 900_037,
      game_slug: "e2e-game-37",
      rating: 80,
      rating_mode: "score_100",
      aspects: [{ label: "História", rating: 80, note }],
    },
    reviewed,
  );

// A shot's description: changed, past the limit, emptied, null, left out.
const updated: Responder = (sql) =>
  sql.startsWith("update public.screenshots")
    ? [{ id: SHOT, public_id: "Pic9Rq7Ab3", media_kind: "image" }]
    : [];
for (const [name, body] of [
  ["shotAt", { description: at(2200) }],
  ["shotPast", { description: past(2200) }],
  ["shotEmpty", { description: "  " }],
  ["shotNull", { description: null, contains_spoilers: false }],
  ["shotLeftOut", { visibility: "FOLLOWERS" }],
] as const)
  answers[name] = await run(
    shot.PATCH,
    `/api/v1/screenshots/${SHOT}`,
    "PATCH",
    body,
    updated,
  );

// The plain words beside a rich field.
const BIO = "**Ana** joga _RPG_ com @bia";
const DESCRIPTION = "**O chefe** final, `de novo`";
const shotRow = (id: string, description: string | null) => ({
  id,
  public_id: `Pic${id.slice(-7)}`,
  profile_id: OWNER,
  igdb_id: 900_001,
  game_slug: "e2e-game-1",
  image_url: `screenshots/${OWNER}/${id}.avif`,
  thumbnail_url: null,
  thumbnail_width: null,
  thumbnail_height: null,
  description,
  contains_spoilers: false,
  sensitive: false,
  width: 1920,
  height: 1080,
  created_at: "2026-10-19T20:00:00.000Z",
  media_kind: "image",
});
answers.gallery = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots",
  "GET",
  undefined,
  (sql) =>
    sql.includes("resolve_username_alias")
      ? [{ id: OWNER, username: "someone" }]
      : sql.startsWith("select id,public_id,igdb_id")
        ? [
            shotRow("00000000-0000-4000-8000-0000000000c1", DESCRIPTION),
            shotRow("00000000-0000-4000-8000-0000000000c2", null),
            shotRow("00000000-0000-4000-8000-0000000000c3", "```\ncode\n```"),
          ]
        : sql.startsWith("select count(*) filter")
          ? [
              {
                total: 3,
                safe_count: 3,
                spoiler_count: 0,
                shot_count: 3,
                clip_count: 0,
              },
            ]
          : sql.startsWith("select count(*)::int as count")
            ? [{ count: 3 }]
            : [],
);
answers.shotRead = await run(
  shot.GET,
  "/api/v1/screenshots/Pic9Rq7Ab3",
  "GET",
  undefined,
  (sql) =>
    sql.startsWith("select item.id")
      ? [
          {
            ...shotRow(SHOT, DESCRIPTION),
            profiles: {
              username: "someone",
              display_name: null,
              avatar_url: null,
              verified: false,
              content_comment_scope: "EVERYONE",
            },
          },
        ]
      : sql.startsWith("select (select to_jsonb(l)")
        ? [{ standing: null, like: { like_count: 0, liked_by_viewer: false } }]
        : [],
);
answers.feed = await run(
  activity.GET,
  "/api/v1/activity?kinds=screenshot",
  "GET",
  undefined,
  (sql) =>
    sql.startsWith("select item.id")
      ? [
          {
            ...shotRow(SHOT, DESCRIPTION),
            visibility: "PUBLIC",
            comments_scope: "EVERYONE",
            updated_at: "2026-10-19T20:00:00.000Z",
            video_url: null,
            duration_ms: null,
            profiles: {
              username: "someone",
              display_name: null,
              avatar_url: null,
              verified: false,
            },
          },
        ]
      : sql.startsWith("with preference as")
        ? [
            {
              custom_cover_scope: null,
              covers: [],
              images: [],
              likes: [],
              comments: [],
            },
          ]
        : [],
);
const person = (bio: string | null) => ({
  id: OWNER,
  username: "ana",
  display_name: "Ana",
  avatar_url: null,
  bio,
  verified: false,
  viewer_follows: false,
  follows_viewer: false,
});
answers.people = await run(
  people.GET,
  "/api/v1/search/people?q=ana",
  "GET",
  undefined,
  () => [
    {
      data: [person(BIO), { ...person(null), id: SHOT, username: "bia" }],
      total: 2,
      levels: [],
      shared: [],
    },
  ],
);
answers.connections = await run(
  connections.GET,
  "/api/v1/profiles/someone/connections?tab=followers",
  "GET",
  undefined,
  (sql) =>
    sql.startsWith("select id from public.profiles")
      ? [{ id: OWNER }]
      : sql.startsWith("select follow.created_at")
        ? [{ ...person(BIO), created_at: "2026-10-19T20:00:00.000Z" }]
        : [],
);
answers.discovery = await run(
  discovery.GET,
  "/api/v1/discovery/people",
  "GET",
  undefined,
  () => [
    {
      friends: [],
      ranked: [{ profile_id: OWNER, shared_games: 3, follows_viewer: false }],
      profiles: [person(BIO)],
      levels: [],
    },
  ],
);

console.log(
  JSON.stringify({
    texts: {
      at500: at(500),
      at300: at(300),
      at240: at(240),
      at2200: at(2200),
    },
    answers,
  }),
);
