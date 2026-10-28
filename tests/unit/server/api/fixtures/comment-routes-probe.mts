import { mock } from "node:test";

/**
 * Runs the comment routes (`GET /api/v1/comments/{id}`, the list, `POST`,
 * `PATCH`) and the notifications' `comment_path` and `comment_gif` against
 * a database that only records what it is asked and answers what each
 * scenario gives it, and prints each answer beside the statements behind
 * it. Run in a child
 * process by `tests/unit/server/api/comment-routes.test.mts`: module mocks
 * have to be in place before a route is imported, and the routes'
 * `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the rate counter, the
 * transaction, the media queue and the catalogue. `apiRoute`, the body
 * readers, the comment readers, the slicer and the handlers are the real
 * ones, so a refusal here is the refusal a request gets. What the database
 * itself does with these statements is tests/db and the request-level spec
 * (tests/e2e/api-v1.spec.ts).
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const POST = "00000000-0000-4000-8000-0000000000a1";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C = {
  root: id(0xc1),
  focal: id(0xc2),
  child: id(0xc3),
  early: id(0xc4),
  gone: id(0xc5),
  other: id(0xc6),
  orphan: id(0xc7),
  hidden: id(0xcf),
} as const;
const W = { root: id(0xd1), focal: id(0xd2), reply: id(0xd3) } as const;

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
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async (ids: number[]) =>
      ids.includes(900_001)
        ? [
            {
              id: 900_001,
              name: "E2E Game 01",
              coverUrl: "https://images.test/cover-900001.jpg",
            },
          ]
        : [],
  },
});

const one = await import("@/app/api/v1/comments/[id]/route");
const collection = await import("@/app/api/v1/comments/route");
const notifications = await import("@/app/api/v1/notifications/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    who?: Who;
    responder?: Responder;
  } = {},
) {
  who = init.who ?? "session";
  calls = [];
  respond = init.responder ?? (() => []);
  const headers: Record<string, string> = {
    origin: "https://uloggd.com",
    host: "uloggd.com",
  };
  if (typeof who === "object") headers.authorization = `Bearer ${who.key}`;
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    }),
  );
  const text = await response.text();
  return {
    status: response.status,
    body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
    calls,
  };
}

const GIF = {
  provider: "klipy",
  slug: "victory-dance",
  title: "Victory dance",
  width: 220,
  height: 124,
  mp4: "https://static.klipy.com/ii/abc/victory.mp4",
  webp: "https://static1.klipy.com/ii/abc/victory.webp",
  poster: "https://static2.klipy.com/ii/abc/victory.jpg",
};

/** A thread row as the readers answer it; the count as the driver reads a bigint. */
function row(
  rowId: string,
  parent: string | null,
  minute: number,
  extra: Record<string, unknown> = {},
) {
  return {
    id: rowId,
    public_id: `Pub${rowId.slice(-2)}xyzAB`,
    parent_id: parent,
    author_id: OWNER,
    body: `Words of ${rowId.slice(-2)}.`,
    deleted_at: null,
    created_at: `2026-10-25T14:${String(minute).padStart(2, "0")}:00.000Z`,
    updated_at: `2026-10-25T14:${String(minute).padStart(2, "0")}:00.000Z`,
    like_count: "2",
    liked_by_viewer: false,
    username: "ana",
    display_name: "Ana",
    avatar_url: null,
    verified: false,
    contains_spoilers: false,
    removed_by_staff: false,
    author_spoilers: false,
    staff_spoilers: false,
    gif: null,
    ...extra,
  };
}

/**
 * A post's thread as `get_content_comments` gives it, oldest first: the
 * focal reply under a root, two replies to it (the second written first,
 * listed after), a removed reply under one of them, another root, and a
 * reply whose parent the reader may not see.
 */
const POST_THREAD = [
  row(C.root, null, 0),
  row(C.focal, C.root, 1),
  row(C.child, C.focal, 3, { gif: GIF, body: "" }),
  row(C.early, C.focal, 2),
  row(C.gone, C.child, 4, {
    body: "",
    deleted_at: "2026-10-25T15:00:00.000Z",
  }),
  row(C.other, null, 5),
  row(C.orphan, C.hidden, 6),
];

const author = {
  author_id: OWNER,
  username: "ana",
  display_name: "Ana",
  avatar_url: null,
  verified: true,
  comment_scope: "FOLLOWERS",
  viewer_follows_author: true,
};

/** The item row each kind's target statement answers. */
function item(extra: Record<string, unknown>) {
  return {
    id: POST,
    public_id: "Item2Pub3k",
    igdb_id: null,
    own_title: null,
    contains_spoilers: false,
    sensitive: false,
    comments_scope: "EVERYONE",
    thumbnail_url: null,
    variant: null,
    ...author,
    ...extra,
  };
}

/** A post comment found by the locator, its item, and its thread. */
function onPost(kind: string, target: Record<string, unknown> | null) {
  return (sql: string): unknown[] => {
    if (sql.startsWith("select id, kind, item_id from"))
      return [{ id: C.focal, kind, item_id: POST }];
    if (sql.startsWith("with item as")) return target ? [target] : [];
    if (sql.includes("from public.get_content_comments(")) return POST_THREAD;
    return [];
  };
}

const answers: Record<string, unknown> = {};

// The single read, by uuid, on a review with no title of its own.
answers.byUuid = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost("review", item({ igdb_id: 900_001 })),
});
// By public id, on a wall: the thread is walked up and down as the caller.
answers.byPublicId = await run(one.GET, "/api/v1/comments/Wa22Comm3n", {
  responder: (sql) => {
    if (sql.startsWith("select id, kind, item_id from"))
      return [{ id: W.focal, kind: "profile", item_id: OWNER }];
    if (sql.includes("from public.profiles author where author.id = $1"))
      return [
        {
          ...item({}),
          id: OWNER,
          public_id: null,
          comments_scope: null,
          thumbnail_url: "https://media.test/ana.webp",
          comment_scope: "EVERYONE",
        },
      ];
    if (sql.startsWith("with recursive up as"))
      return [
        { ...row(W.root, null, 0), like_count: 1 },
        { ...row(W.focal, W.root, 1), like_count: 0 },
        { ...row(W.reply, W.focal, 2), like_count: 0 },
      ];
    return [];
  },
});
answers.notAnId = await run(one.GET, "/api/v1/comments/not!an!id");
// Ten characters, but a 0 is never in a public id.
answers.zeroInPublicId = await run(one.GET, "/api/v1/comments/0000000000");
answers.missing = await run(one.GET, `/api/v1/comments/${C.focal}`);
answers.hiddenItem = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost("review", null),
});
answers.withoutScope = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  who: { key: "reviews.read" },
  responder: onPost("review", item({ igdb_id: 900_001 })),
});
answers.withScope = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  who: { key: "comments.read" },
  responder: onPost("review", item({ igdb_id: 900_001 })),
});
answers.anonymous = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  who: "none",
  responder: onPost("review", item({ igdb_id: 900_001 })),
});
answers.clip = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost(
    "screenshot",
    item({
      igdb_id: 900_001,
      own_title: "**The** first boss",
      sensitive: true,
      thumbnail_url: "https://media.test/clip.webp",
      variant: "clip",
    }),
  ),
});
answers.spoilerShot = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost(
    "screenshot",
    item({
      igdb_id: 900_001,
      own_title: "The ending",
      contains_spoilers: true,
      variant: "shot",
    }),
  ),
});
answers.tierlist = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost(
    "list",
    item({ own_title: "Best of 2026", variant: "tierlist" }),
  ),
});
answers.award = await run(one.GET, `/api/v1/comments/${C.focal}`, {
  responder: onPost(
    "award",
    item({ own_title: "My awards", comments_scope: null }),
  ),
});

// The list keeps its rows, now with the GIF.
answers.listReview = await run(
  collection.GET,
  `/api/v1/comments?on=review&id=${POST}`,
  { responder: () => [row(C.root, null, 0)] },
);
answers.listProfile = await run(
  collection.GET,
  "/api/v1/comments?on=profile&id=ana",
  {
    responder: (sql) =>
      sql.startsWith("select id from public.profiles")
        ? [{ id: OWNER }]
        : [row(W.root, null, 0)],
  },
);

// Replying with a GIF, and what is refused before anything is written.
const created: Responder = (sql) =>
  sql.startsWith("select id from public.profiles")
    ? [{ id: OWNER }]
    : sql.includes("create_")
      ? [{ id: C.focal, body: "", gif: GIF }]
      : [];
const post = (body: unknown) =>
  run(collection.POST, "/api/v1/comments", {
    method: "POST",
    body,
    responder: created,
  });
answers.postGifOnly = await post({ on: "review", id: POST, gif: GIF });
answers.postGifBlank = await post({
  on: "review",
  id: POST,
  body: "  \n\t ",
  gif: GIF,
});
answers.postWords = await post({ on: "review", id: POST, body: "Hi." });
answers.postWall = await post({
  on: "profile",
  id: "ana",
  body: "On the wall.",
  gif: GIF,
});
answers.postNothing = await post({ on: "review", id: POST, body: "  " });
answers.postForeignHost = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, mp4: "https://evil.test/victory.mp4" },
});
answers.postHttp = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, webp: "http://static.klipy.com/ii/abc/victory.webp" },
});
answers.postExtraKey = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, id: 42 },
});
answers.postMissingKey = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, poster: undefined },
});
answers.postTwo = await post({ on: "review", id: POST, gif: [GIF, GIF] });
// What the shape allows and jsonb cannot keep, and a control character.
answers.postNulTitle = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, title: "Victory\u0000dance" },
});
answers.postHalfPair = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, title: "Victory \ud83d" },
});
answers.postNulAddress = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, poster: "https://static2.klipy.com/ii/abc/\u0000.jpg" },
});
answers.postControlAddress = await post({
  on: "review",
  id: POST,
  gif: { ...GIF, mp4: "https://static.klipy.com/ii/abc/\u0001.mp4" },
});

// The ceilings, raised by the create functions as the driver reports them:
// a post comment's through the shared limiter (53400, the wait in the hint),
// a wall's two by their own words at P0001 with no hint.
const refusing =
  (error: Record<string, string>): Responder =>
  (sql) => {
    if (sql.includes("create_"))
      throw Object.assign(new Error(error.message), error);
    return sql.startsWith("select id from public.profiles")
      ? [{ id: OWNER }]
      : [];
  };
const refused = (on: string, error: Record<string, string>) =>
  run(collection.POST, "/api/v1/comments", {
    method: "POST",
    body: { on, id: on === "profile" ? "ana" : POST, body: "Again." },
    responder: refusing(error),
  });
answers.postLimited = await refused("review", {
  code: "53400",
  message: "rate limit: comment in 42s",
  hint: "42",
});
answers.wallLimited = await refused("profile", {
  code: "P0001",
  message: "comment rate limit",
});
answers.wallLimitedByKey = await run(collection.POST, "/api/v1/comments", {
  method: "POST",
  who: { key: "comments.write" },
  body: { on: "profile", id: "ana", body: "Again." },
  responder: refusing({ code: "P0001", message: "comment rate limit" }),
});
answers.wallDaily = await refused("profile", {
  code: "P0001",
  message: "daily comment limit",
});
// Any other words at P0001 were not planned for: no limit, and not repeated.
answers.wallUnplanned = await refused("profile", {
  code: "P0001",
  message: "comment rate limit exceeded somewhere else",
});

// Rewriting: the GIF kept, removed, replaced.
const updated: Responder = (sql) =>
  sql.startsWith("select 'content' as kind")
    ? [{ kind: "content" }]
    : sql.includes("update_content_comment(")
      ? [{ id: C.focal }]
      : [];
const patch = (body: unknown) =>
  run(one.PATCH, `/api/v1/comments/${C.focal}`, {
    method: "PATCH",
    body,
    responder: updated,
  });
answers.patchKeep = await patch({ body: "New words." });
answers.patchRemove = await patch({ body: "New words.", gif: null });
answers.patchReplace = await patch({ body: " ", gif: GIF });
answers.patchNoBody = await patch({ gif: null });
answers.patchBadGif = await patch({ body: "x", gif: { ...GIF, width: 0 } });
answers.patchByPublicId = await run(one.PATCH, "/api/v1/comments/Wa22Comm3n", {
  method: "PATCH",
  body: { body: "x" },
  responder: updated,
});

// The notifications' comment page, beside the item page they kept.
const note = (extra: Record<string, unknown>) => ({
  id: `n-${Object.values(extra).join("-")}`,
  target_title: null,
  comment_gif: false,
  ...extra,
});
answers.notifications = await run(notifications.GET, "/api/v1/notifications", {
  responder: (sql) =>
    sql.startsWith("select notification.id")
      ? [
          note({
            kind: "post_comment",
            post_parent_kind: "review",
            post_parent_public_id: "Rev2Pub3kA",
            post_comment_public_id: "Com2Pub3kA",
          }),
          // A like on a comment that is a GIF alone: no words, a GIF.
          note({
            kind: "post_comment_like",
            post_parent_kind: "list",
            post_parent_public_id: "Lst2Pub3kA",
            post_comment_public_id: "Com2Pub3kB",
            target_title: "",
            comment_gif: true,
          }),
          note({
            kind: "post_comment",
            post_parent_kind: "award",
            post_parent_public_id: "Awd2Pub3kA",
            post_comment_public_id: "Com2Pub3kC",
          }),
          note({
            kind: "screenshot_comment",
            post_parent_kind: "screenshot",
            post_parent_public_id: "Vid2Pub3kA",
            post_comment_public_id: "Com2Pub3kD",
            screenshot_media_kind: "video",
          }),
          note({
            kind: "screenshot_comment_like",
            post_parent_kind: "screenshot",
            post_parent_public_id: "Pic2Pub3kA",
            post_comment_public_id: "Com2Pub3kE",
            screenshot_media_kind: "image",
          }),
          // A wall comment with words and a GIF.
          note({
            kind: "profile_comment",
            wall_owner: "ana",
            wall_public_id: "Wal2Pub3kA",
            target_title: "Look at this",
            comment_gif: true,
          }),
          note({
            kind: "profile_comment_like",
            wall_owner: "ana",
            wall_public_id: "Wal2Pub3kB",
          }),
          note({ kind: "review_like", review_public_id: "Rev2Pub3kB" }),
          // The post is gone, or hidden from the reader: nowhere to go.
          note({
            kind: "post_comment",
            post_parent_kind: "review",
            post_parent_public_id: null,
            post_comment_public_id: "Com2Pub3kF",
          }),
          // No public id for the comment: no page of its own to name.
          note({
            kind: "profile_comment",
            wall_owner: "ana",
            wall_public_id: null,
          }),
        ]
      : [],
});

console.log(JSON.stringify({ ids: { C, W, POST, OWNER }, gif: GIF, answers }));
