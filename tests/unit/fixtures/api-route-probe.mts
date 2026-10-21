import { mock } from "node:test";

/**
 * Runs /api/v1 route handlers against a database that only records what it is
 * asked, and prints each answer beside the statements behind it. Run in a
 * child process by `tests/unit/server/api/route-answers.test.mts`: module mocks
 * have to be in place before a route is imported, and the routes' `server-only`
 * marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking (a session, or a key holding the
 * scopes named in its token), the rate counter, the transaction, the media
 * queue and the catalogue. `apiRoute`, the body readers, the error mapping and
 * the handlers themselves are the real ones, so a refusal here is the refusal
 * a request gets.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const CONTENT = "00000000-0000-4000-8000-000000000003";
const VIDEO = "00000000-0000-4000-8000-000000000004";

type Call = { sql: string; values: unknown[] };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
let respond: Responder = () => [];

mock.module("@/server/auth/api-identity", {
  namedExports: {
    // "Bearer key:social.read,social.write" is a key holding those scopes;
    // no header is the signed-in session, which holds every scope, and
    // `x-probe-identity: none` is nobody at all.
    identifyRequest: async (request: Request) => {
      if (request.headers.get("x-probe-identity") === "none") return null;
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
/** The catalogue names two of a gallery's three games; the third it forgot. */
const CATALOGUE = [
  { id: 900_001, name: "Zeta Saga", slug: "zeta-saga" },
  { id: 900_002, name: "Alpha Quest", slug: "alpha-quest" },
];
// The filters the catalogue search was handed, so a case can say whether the
// viewer's shelves reached it.
let searched: Record<string, unknown> | null = null;
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async () => [],
    searchCatalogGames: async (filters: Record<string, unknown>) => {
      searched = filters;
      return {
        games: [
          {
            id: 900_001,
            slug: "e2e-game-1",
            name: "E2E Game 1",
            summary: null,
            coverUrl: null,
            heroUrl: null,
            releaseYear: 2020,
            type: 0,
            genres: [],
            platforms: [],
            developers: [],
            publishers: [],
            steamAppId: null,
          },
        ],
        page: filters.page,
        total: 1,
        totalPages: 1,
        hasMore: false,
      };
    },
    getGamesForRows: async (rows: { igdb_id: number }[]) =>
      CATALOGUE.filter((game) =>
        rows.some((row) => Number(row.igdb_id) === game.id),
      ),
  },
});
mock.module("@/integrations/spawnd/spawnd", {
  namedExports: { spawndAvailability: async () => new Set<number>() },
});

const followRequests =
  await import("@/app/api/v1/social/follow-requests/route");
const reports = await import("@/app/api/v1/reports/route");
const comments = await import("@/app/api/v1/comments/route");
const comment = await import("@/app/api/v1/comments/[id]/route");
const gallery =
  await import("@/app/api/v1/profiles/[username]/screenshots/route");
const people = await import("@/app/api/v1/search/people/route");
const accountState = await import("@/app/api/v1/account/state/route");
const summary = await import("@/app/api/v1/profiles/[username]/summary/route");
const profileLists =
  await import("@/app/api/v1/profiles/[username]/lists/route");
const library = await import("@/app/api/v1/library/route");
const libraryEntry = await import("@/app/api/v1/library/[igdb_id]/route");
const games = await import("@/app/api/v1/games/route");
const listSearch = await import("@/app/api/v1/search/lists/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    key?: string;
    anonymous?: boolean;
    responder?: Responder;
  } = {},
) {
  calls = [];
  searched = null;
  respond = init.responder ?? (() => []);
  const headers: Record<string, string> = {};
  if (init.key !== undefined) headers.authorization = `Bearer key:${init.key}`;
  if (init.anonymous) headers["x-probe-identity"] = "none";
  if (init.body !== undefined) headers["content-type"] = "application/json";
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers,
      body:
        init.body === undefined
          ? undefined
          : typeof init.body === "string"
            ? init.body
            : JSON.stringify(init.body),
    }),
  );
  return {
    status: response.status,
    cacheControl: response.headers.get("cache-control"),
    body: (await response.json()) as Record<string, unknown>,
    calls,
    searched,
  };
}

const failWith =
  (code: string, message = "") =>
  () => {
    throw Object.assign(new Error(message), { code });
  };

/** Who the report is about, nothing open yet, and the row it makes. */
const reportResponder =
  (insert: Responder = () => [{ id: "report-1" }]): Responder =>
  (sql, values) => {
    if (sql.startsWith("select id from public.profiles"))
      return [{ id: OWNER }];
    if (sql.startsWith("select 1 from public.reports")) return [];
    if (sql.startsWith("insert into public.reports"))
      return insert(sql, values);
    return [];
  };

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};
const bulk = "/api/v1/social/follow-requests";
const answered = (count: number) => () => [{ answered: count }];

answers.acceptBare = await run(followRequests.PUT, bulk, { method: "PUT" });
answers.acceptFalse = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: false },
});
answers.acceptText = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: "true" },
});
answers.acceptInQuery = await run(followRequests.PUT, `${bulk}?all=true`, {
  method: "PUT",
});
answers.accept = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: true },
  responder: answered(3),
});
answers.acceptWithKey = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: true },
  key: "social.write",
  responder: answered(1),
});
answers.acceptReadKey = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: true },
  key: "social.read",
});
answers.acceptSecondFactor = await run(followRequests.PUT, bulk, {
  method: "PUT",
  body: { all: true },
  responder: failWith("42501", "second factor required"),
});
answers.declineBare = await run(followRequests.DELETE, bulk, {
  method: "DELETE",
});
answers.declineOne = await run(followRequests.DELETE, `${bulk}?all=1`, {
  method: "DELETE",
});
answers.decline = await run(followRequests.DELETE, `${bulk}?all=true`, {
  method: "DELETE",
  responder: answered(2),
});
answers.declineNone = await run(followRequests.DELETE, `${bulk}?all=true`, {
  method: "DELETE",
  responder: answered(0),
});
answers.queue = await run(followRequests.GET, bulk, {
  responder: () => [],
});

const report = (fields: Record<string, unknown>) => ({
  on: "PROFILE",
  username: "someone",
  ...fields,
});
answers.otherBare = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: report({ reason: "OTHER" }),
  responder: reportResponder(),
});
answers.otherPadded = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  // Nine characters between the spaces.
  body: report({ reason: "OTHER", details: "   too short   " }),
  responder: reportResponder(),
});
answers.otherEnough = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  // Exactly ten.
  body: report({ reason: "OTHER", details: "ten chars!" }),
  responder: reportResponder(),
});
answers.spamBare = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: report({ reason: "SPAM" }),
  responder: reportResponder(),
});
answers.reportRace = await run(reports.POST, "/api/v1/reports", {
  method: "POST",
  body: report({
    on: "REVIEW",
    id: CONTENT,
    reason: "SPOILER",
  }),
  responder: (sql, values) =>
    sql.startsWith("select 1 from public.reviews")
      ? [{ "?column?": 1 }]
      : reportResponder(failWith("23505"))(sql, values),
});

answers.commentsOnReview = await run(
  comments.GET,
  `/api/v1/comments?on=review&id=${CONTENT}`,
  {
    responder: () => [
      {
        id: "c1",
        body: "",
        deleted_at: "2026-10-01T00:00:00Z",
        contains_spoilers: true,
        removed_by_staff: true,
      },
    ],
  },
);
answers.commentsOnProfile = await run(
  comments.GET,
  "/api/v1/comments?on=profile&id=someone",
  {
    responder: (sql) =>
      sql.startsWith("select id from public.profiles") ? [{ id: OWNER }] : [],
  },
);

/** A reply as the write functions return it, with the trigger's flag set. */
const writtenReply = (sql: string, values: unknown[]) =>
  sql.startsWith("select id from public.profiles")
    ? [{ id: OWNER }]
    : sql.startsWith("select 'content' as kind")
      ? [{ kind: "content" }]
      : [
          {
            id: "c2",
            body: "words",
            contains_spoilers: values.includes(true),
            author_spoilers: values.includes(true),
            staff_spoilers: false,
          },
        ];
const newReply = (fields: Record<string, unknown>) =>
  run(comments.POST, "/api/v1/comments", {
    method: "POST",
    body: { on: "review", id: CONTENT, body: "words", ...fields },
    responder: writtenReply,
  });
answers.replyMarked = await newReply({ contains_spoilers: true });
answers.replyPlain = await newReply({});
answers.replyMarkedText = await newReply({ contains_spoilers: "true" });
answers.replyOnWallMarked = await newReply({
  on: "profile",
  id: "someone",
  contains_spoilers: true,
});
const rewrite = (fields: Record<string, unknown>) =>
  run(comment.PATCH, `/api/v1/comments/${CONTENT}`, {
    method: "PATCH",
    body: { body: "words", ...fields },
    responder: writtenReply,
  });
answers.rewriteKeeps = await rewrite({});
answers.rewriteNull = await rewrite({ contains_spoilers: null });
answers.rewriteClears = await rewrite({ contains_spoilers: false });
answers.rewriteMarkedNumber = await rewrite({ contains_spoilers: 1 });

/** A shot's eight media columns, as the table holds them: an image, no video. */
const SHOT_COLUMNS = {
  media_kind: "image",
  video_url: null,
  video_container: null,
  video_codec: null,
  audio_codec: null,
  duration_ms: null,
  frame_rate: null,
  video_bytes: null,
};

/**
 * A gallery whose three games the database lists by slug, one of them a game
 * the catalogue no longer knows, and a shot and a clip on the page.
 */
const galleryResponder =
  (owner: string): Responder =>
  (sql) => {
    if (sql.includes("resolve_username_alias"))
      return [{ id: owner, username: "someone" }];
    if (sql.startsWith("select igdb_id,game_slug,count(*)"))
      return [
        { igdb_id: 900_001, game_slug: "zeta-saga", count: 3 },
        { igdb_id: 900_003, game_slug: "lost-game", count: 2 },
        { igdb_id: 900_002, game_slug: "alpha-quest", count: 1 },
      ];
    if (sql.startsWith("select id,public_id"))
      return [
        {
          id: "s1",
          igdb_id: 900_001,
          game_slug: "zeta-saga",
          image_url: "https://cdn.imgchest.com/files/one.png",
          thumbnail_url: `screenshots/${owner}/${CONTENT}.webp`,
          thumbnail_width: 640,
          thumbnail_height: 360,
          ...SHOT_COLUMNS,
        },
        {
          id: "c1",
          igdb_id: 900_002,
          game_slug: "alpha-quest",
          image_url: `clips/${owner}/${CONTENT}.avif`,
          thumbnail_url: `clips/${owner}/${CONTENT}.webp`,
          thumbnail_width: 640,
          thumbnail_height: 360,
          media_kind: "video",
          video_url: `clips/${owner}/${VIDEO}.webm`,
          video_container: "webm",
          video_codec: "vp9",
          audio_codec: null,
          duration_ms: 12_480,
          // numeric(5,2), which the driver hands over as text.
          frame_rate: "29.97",
          video_bytes: 4_000_000,
        },
      ];
    if (sql.includes("::int as total,"))
      return [
        {
          total: 6,
          safe_count: 6,
          spoiler_count: 0,
          shot_count: 5,
          clip_count: 1,
        },
      ];
    if (sql.startsWith("select count(*)::int as count")) return [{ count: 2 }];
    return [];
  };
answers.galleryVisitor = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots?q=saga&games=1",
  { responder: galleryResponder(OWNER) },
);
answers.galleryOwner = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots",
  { responder: galleryResponder(VIEWER) },
);
answers.galleryClips = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots?kind=clips&spoilers=safe&sort=old&page=2",
  { responder: galleryResponder(OWNER) },
);
answers.galleryShots = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots?kind=shots",
  { responder: galleryResponder(OWNER) },
);
answers.galleryKindUnknown = await run(
  gallery.GET,
  "/api/v1/profiles/someone/screenshots?kind=videos",
  { responder: galleryResponder(OWNER) },
);

answers.people = await run(people.GET, "/api/v1/search/people?q=ada", {
  responder: () => [{ data: [], total: 0, levels: [], shared: [] }],
});

const history = [
  {
    id: "i2",
    reason: "Suspensão",
    details: null,
    expires_at: "2026-10-20T00:00:00+00:00",
    created_at: "2026-10-13T00:00:00+00:00",
  },
  {
    id: "i1",
    reason: "Aviso",
    details: "Spoilers.",
    expires_at: null,
    created_at: "2026-09-01T00:00:00+00:00",
  },
];
answers.accountState = await run(accountState.GET, "/api/v1/account/state", {
  responder: () => [
    {
      suspended: false,
      state: null,
      infractions: 2,
      infraction_history: history,
      username: "ada",
    },
  ],
});

answers.summary = await run(summary.GET, "/api/v1/profiles/someone/summary", {
  responder: () => [{ library: 1, follows_viewer: true }],
});

// Two lists the database already put in size order: the smaller one cannot
// come back first unless something re-sorts after the read.
const listRow = (id: string) => ({
  id,
  public_id: `pub${id}`,
  name: id,
  description: null,
  visibility: "PUBLIC",
  ranked: false,
  kind: "COLLECTION",
  draft: false,
  updated_at: "2026-10-01T00:00:00Z",
  owner: null,
});
answers.listsBySize = await run(
  profileLists.GET,
  "/api/v1/profiles/someone/lists?sort=size&limit=2",
  {
    responder: (sql) => {
      if (sql.includes("resolve_username_alias"))
        return [{ id: OWNER, username: "someone" }];
      if (sql.startsWith("with filtered as"))
        return [
          {
            rows: [listRow("big"), listRow("small")],
            matching: 2,
            total: 2,
            public: 2,
            shared: 0,
            games: 4,
          },
        ];
      if (sql.includes("get_list_preview_items"))
        return [
          {
            // Deliberately the other way round from the page: the card counts
            // say small is bigger, and the page order must still win.
            previews: [
              { list_id: "big", igdb_id: 1, item_count: 1 },
              { list_id: "small", igdb_id: 2, item_count: 3 },
            ],
            likes: [],
            comments: [],
            custom_cover_scope: null,
          },
        ];
      return [];
    },
  },
);
answers.listsRecent = await run(
  profileLists.GET,
  "/api/v1/profiles/someone/lists",
  {
    responder: (sql) =>
      sql.includes("resolve_username_alias")
        ? [{ id: OWNER, username: "someone" }]
        : sql.startsWith("with filtered as")
          ? [
              {
                rows: [],
                matching: 0,
                total: 0,
                public: 0,
                shared: 0,
                games: 0,
              },
            ]
          : [],
  },
);

/** A cover as the site builds one, and the same with something after it. */
const COVER =
  "https://images.igdb.com/igdb/image/upload/t_cover_big/co2l7a.jpg";
const coverResponder: Responder = (sql) => {
  if (sql.startsWith("select game_slug from public.user_games"))
    return [{ game_slug: "e2e-game-11" }];
  if (sql.startsWith("select id, igdb_id"))
    return [{ igdb_id: 900_011, custom_cover_url: COVER }];
  return [];
};
const entry = "/api/v1/library/900011";
const patchCover = (cover: unknown) =>
  run(libraryEntry.PATCH, entry, {
    method: "PATCH",
    body: { cover_url: cover },
    responder: coverResponder,
  });
answers.coverFormFeed = await patchCover(
  `${COVER}\f);position:fixed;inset:0;background:url(https://example.com/x.png`,
);
answers.coverNewline = await patchCover(`${COVER}\n`);
answers.coverQuote = await patchCover(
  'https://images.igdb.com/igdb/image/upload/t_cover_big/co2l7a".jpg',
);
answers.coverPadded = await patchCover(`  ${COVER} `);
answers.coverPaddedTab = await patchCover(`\t${COVER}`);
answers.coverQuery = await patchCover(`${COVER}?x=1`);
answers.coverOtherPath = await patchCover(
  "https://images.igdb.com/igdb/image/upload/t_cover_big/../../x.jpg",
);
answers.coverOtherSize = await patchCover(
  "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co2l7a.jpg",
);
answers.coverOtherHost = await patchCover("https://example.com/cover.png");
answers.coverNotText = await patchCover(42);
answers.coverOk = await patchCover(COVER);
answers.coverNone = await run(libraryEntry.PATCH, entry, {
  method: "PATCH",
  body: { cover_url: null, liked: true },
  responder: coverResponder,
});
answers.coverPostFormFeed = await run(library.POST, "/api/v1/library", {
  method: "POST",
  body: { igdb_id: 900011, game_slug: "e2e-game-11", cover_url: `${COVER}\f` },
  responder: coverResponder,
});
answers.coverPostOk = await run(library.POST, "/api/v1/library", {
  method: "POST",
  body: { igdb_id: 900011, game_slug: "e2e-game-11", cover_url: COVER },
  responder: coverResponder,
});

/** The caller's shelves as `readViewerGameSets` reads them. */
const SHELVES = {
  played: [900_001],
  library: [900_001, 900_002],
  wishlist: [900_004],
  ignored: [900_003],
};
const shelvesResponder: Responder = (sql) =>
  sql.includes("from public.user_games g") ? [SHELVES] : [];
answers.gamesAnonymous = await run(games.GET, "/api/v1/games", {
  anonymous: true,
});
answers.gamesSession = await run(games.GET, "/api/v1/games?sort=votes");
// Only `1` turns a viewer filter on, as the reader reads it; anything else
// is no filter, and the answer stays the public one.
answers.gamesViewerOff = await run(games.GET, "/api/v1/games?played=true", {
  anonymous: true,
});
answers.gamesViewerAnonymous = await run(games.GET, "/api/v1/games?played=1", {
  anonymous: true,
  responder: shelvesResponder,
});
answers.gamesViewerCatalogKey = await run(
  games.GET,
  "/api/v1/games?library=1",
  { key: "catalog.read", responder: shelvesResponder },
);
answers.gamesViewerLibraryKey = await run(
  games.GET,
  "/api/v1/games?library=1",
  { key: "library.read", responder: shelvesResponder },
);
answers.gamesViewerKey = await run(
  games.GET,
  "/api/v1/games?library=1&hideIgnored=1",
  { key: "catalog.read,library.read", responder: shelvesResponder },
);
answers.gamesViewerSession = await run(
  games.GET,
  "/api/v1/games?unplayed=1&wishlist=1&sort=trending",
  { responder: shelvesResponder },
);
// A board name every plain object inherits: no filter, not a thrown reader.
answers.gamesAgeInherited = await run(
  games.GET,
  "/api/v1/games?age=__proto__-1",
  { anonymous: true },
);

/**
 * The home page's most liked lists: one public list, which the viewer has
 * liked, as `readListPreviews` reads the page and then the cards' extras.
 */
const likedListsResponder: Responder = (sql) =>
  sql.startsWith("with filtered as")
    ? [
        {
          rows: [
            {
              id: CONTENT,
              public_id: "Lst9Rq7Ab3",
              name: "Liked list",
              description: null,
              visibility: "PUBLIC",
              ranked: false,
              kind: "COLLECTION",
              draft: false,
              updated_at: "2026-10-19T20:00:00.000Z",
              owner: null,
            },
          ],
          matching: 1,
          total: 0,
          public: 0,
          shared: 0,
          games: 0,
        },
      ]
    : sql.startsWith("select coalesce((select jsonb_agg(item)")
      ? [
          {
            previews: [],
            likes: [
              { content_id: CONTENT, like_count: 3, liked_by_viewer: true },
            ],
            comments: [],
            custom_cover_scope: null,
          },
        ]
      : [];
answers.likedListsSession = await run(
  listSearch.GET,
  "/api/v1/search/lists?kind=ALL&sort=likes&limit=3",
  { responder: likedListsResponder },
);
answers.likedListsAnonymous = await run(
  listSearch.GET,
  "/api/v1/search/lists?kind=ALL&sort=likes&limit=3",
  { anonymous: true, responder: likedListsResponder },
);

// A route whose `personal` cannot read the request still answers in the
// error shape, not with the framework's bare 500.
const { apiRoute } = await import("@/server/api/route");
answers.personalThrows = await run(
  apiRoute({
    public: true,
    scope: "catalog.read",
    bucket: "catalog",
    personal: () => {
      throw new TypeError("unreadable address");
    },
    handle: async () => ({ data: [] }),
  }),
  "/api/v1/games",
  { anonymous: true },
);

console.log(
  JSON.stringify({
    viewer: VIEWER,
    owner: OWNER,
    video: VIDEO,
    cover: COVER,
    shelves: SHELVES,
    answers,
  }),
);
