import { mock } from "node:test";

/**
 * Runs the list routes that know a pyramid and a bingo card (creating one,
 * reading a list with the reader's marks, a card's cells, a pyramid's rows,
 * the marks themselves, the previews and the search's kinds) against a
 * database that only records what it is asked and answers what each
 * scenario gives it, and prints each answer beside the statements behind
 * it. Run in a child process by `tests/unit/server/api/list-shapes.test.mts`:
 * module mocks have to be in place before a route is imported, and the
 * routes' `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking, the rate counter, the
 * transaction, the media queue and the catalogue. `apiRoute`, the body
 * readers, the refusal reading and the handlers are the real ones, so a
 * refusal here is the refusal a request gets. What the database does with
 * the statements is tests/db (tierlist-shapes, bingo-marks); the request
 * over the wire is tests/e2e/api-v1.spec.ts.
 */

const VIEWER = "00000000-0000-4000-8000-000000000001";
const OWNER = "00000000-0000-4000-8000-000000000002";
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LIST = id(0xb1);
const PYRAMID = id(0xb2);
const ROWS = id(0xb3);
const ITEM = id(0xc1);
const OTHER = id(0xc2);
const TIERS = [id(0xd1), id(0xd2), id(0xd3), id(0xd4), id(0xd5)];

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
/** The catalogue knows two games, each with its own cover. */
const game = (n: number) => ({
  id: n,
  slug: `e2e-game-${n}`,
  name: `E2E Game ${n}`,
  coverUrl: `https://images.test/cover-${n}.jpg`,
  releaseTimestamp: null,
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: {
    getGamesByIds: async (ids: number[]) =>
      [900_001, 900_002].filter((n) => ids.includes(n)).map(game),
    getGamesForRows: async () => [],
    searchCatalogGames: async () => ({ games: [] }),
  },
});

const lists = await import("@/app/api/v1/lists/route");
const list = await import("@/app/api/v1/lists/[id]/route");
const items = await import("@/app/api/v1/lists/[id]/items/route");
const item = await import("@/app/api/v1/lists/[id]/items/[item_id]/route");
const marks = await import("@/app/api/v1/lists/[id]/marks/route");
const tiers = await import("@/app/api/v1/lists/[id]/tiers/route");
const search = await import("@/app/api/v1/search/lists/route");

type Handler = (request: Request) => Promise<Response>;

async function run(
  handler: Handler,
  path: string,
  init: {
    method?: string;
    body?: unknown;
    as?: Who;
    responder?: Responder;
  } = {},
) {
  calls = [];
  who = init.as ?? "session";
  respond = init.responder ?? (() => []);
  const response = await handler(
    new Request(`https://uloggd.com${path}`, {
      method: init.method ?? "GET",
      headers:
        init.body === undefined ? {} : { "content-type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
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

/** Answers the statement that names `marker` by refusing as the database. */
const refusing =
  (marker: string, code: string, message: string, hint?: string): Responder =>
  (sql) => {
    if (sql.includes(marker)) refuse(code, message, hint);
    return [{ id: LIST }];
  };

const answers: Record<string, Awaited<ReturnType<typeof run>>> = {};

// Making one.
const made = (kind: string, shape: string) => () => [
  {
    id: LIST,
    public_id: "Card12345",
    name: "Made",
    description: null,
    visibility: "PUBLIC",
    ranked: false,
    kind,
    tier_shape: shape,
    comments_scope: "EVERYONE",
    created_at: "2026-10-30T00:00:00Z",
  },
];
answers.createPyramid = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Top 15", kind: "TIERLIST", tier_shape: "PYRAMID" },
  responder: made("TIERLIST", "PYRAMID"),
});
answers.createBingo = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Card", kind: "BINGO" },
  responder: made("BINGO", "ROWS"),
});
answers.createRowsTierlist = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Rows", kind: "TIERLIST", tier_shape: "ROWS" },
  responder: made("TIERLIST", "ROWS"),
});
answers.createPyramidCard = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Wrong", kind: "BINGO", tier_shape: "PYRAMID" },
});
answers.createPyramidOfNothing = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Wrong", tier_shape: "PYRAMID" },
});
answers.createUnknownShape = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Wrong", kind: "TIERLIST", tier_shape: "DIAMOND" },
});
answers.createUnknownKind = await run(lists.POST, "/api/v1/lists", {
  method: "POST",
  body: { name: "Wrong", kind: "GRID" },
});

// Reading one, with the reader's marks on a card.
const detail =
  (kind: string, shape = "ROWS"): Responder =>
  (sql) => {
    if (sql.startsWith("select l.id,l.public_id,l.profile_id"))
      return [
        {
          id: LIST,
          public_id: "Card12345",
          profile_id: OWNER,
          name: "Card",
          description: null,
          visibility: "PUBLIC",
          ranked: false,
          kind,
          tier_shape: shape,
          comments_scope: "EVERYONE",
          draft: false,
          created_at: "2026-10-30T00:00:00Z",
          updated_at: "2026-10-30T00:00:00Z",
          folders: [],
          profiles: { username: "owner" },
        },
      ];
    if (sql.startsWith("select i.id, i.igdb_id"))
      return [
        {
          id: ITEM,
          igdb_id: 900_001,
          game_slug: "e2e-game-900001",
          position: 0,
          cell: kind === "BINGO" ? 6 : null,
          note: null,
          mark_mode: null,
          mark_color: null,
          created_at: "2026-10-30T00:00:00Z",
          added_by: null,
          mine: false,
        },
      ];
    if (sql.startsWith("select case when $4='TIERLIST'"))
      return [{ live_ids: [], covers: [], viewer_states: [] }];
    if (sql.startsWith("select m.item_id from public.list_bingo_marks"))
      return [{ item_id: ITEM }];
    return [];
  };
answers.detailCardSession = await run(list.GET, `/api/v1/lists/${LIST}`, {
  responder: detail("BINGO"),
});
answers.detailCardVisitor = await run(list.GET, `/api/v1/lists/${LIST}`, {
  as: "none",
  responder: detail("BINGO"),
});
answers.detailCollection = await run(list.GET, `/api/v1/lists/${LIST}`, {
  responder: detail("COLLECTION"),
});
answers.detailPyramid = await run(list.GET, `/api/v1/lists/${LIST}`, {
  responder: detail("TIERLIST", "PYRAMID"),
});

// A card's games: into a chosen cell, the first free one, moved and swapped.
const placed: Responder = (sql) => {
  if (sql.startsWith("select id from public.game_lists")) return [{ id: LIST }];
  if (sql.startsWith("select id, igdb_id, game_slug, position, cell"))
    return [{ id: ITEM, igdb_id: 900_001, cell: 3 }];
  return [];
};
const add = (body: Record<string, unknown>, responder = placed) =>
  run(items.POST, `/api/v1/lists/${LIST}/items`, {
    method: "POST",
    body: { igdb_id: 900_001, game_slug: "e2e-game-1", ...body },
    responder,
  });
answers.addToCell = await add({ cell: 3 });
answers.addToFirstFree = await add({});
answers.addPastTheCard = await add({ cell: 25 });
answers.addToTakenCell = await add(
  { cell: 3 },
  refusing("add_game_to_bingo", "23505", "cell taken"),
);
answers.addToFullCard = await add(
  {},
  refusing("add_game_to_list", "22023", "bingo card is full"),
);
answers.addToCentre = await add(
  { cell: 12 },
  refusing("add_game_to_bingo", "22023", "invalid cell"),
);
answers.addCellOffCard = await add(
  { cell: 2 },
  refusing("add_game_to_bingo", "22023", "not a bingo card"),
);

const located: Responder = (sql) => {
  if (sql.startsWith("select id, 0 as igdb_id from public.game_lists"))
    return [{ id: LIST, igdb_id: 0 }];
  if (sql.startsWith("select id, igdb_id from public.game_list_items"))
    return [{ id: ITEM, igdb_id: 900_001 }];
  if (sql.startsWith("select id, igdb_id, game_slug, position, cell"))
    return [{ id: ITEM, igdb_id: 900_001, cell: 7 }];
  return [];
};
answers.moveToCell = await run(
  item.PATCH,
  `/api/v1/lists/${LIST}/items/${ITEM}`,
  { method: "PATCH", body: { cell: 7 }, responder: located },
);
answers.moveByCollaborator = await run(
  item.PATCH,
  `/api/v1/lists/${LIST}/items/${ITEM}`,
  {
    method: "PATCH",
    body: { cell: 7 },
    responder: (sql, values) =>
      sql.includes("place_bingo_cell")
        ? refuse("42501", "list not found")
        : located(sql, values),
  },
);

// The reader's own marks.
const putMarks = (
  body: Record<string, unknown>,
  init: { as?: Who; responder?: Responder } = {},
) =>
  run(marks.PUT, `/api/v1/lists/${LIST}/marks`, {
    method: "PUT",
    body,
    as: init.as,
    responder:
      init.responder ??
      ((sql) => {
        if (sql.startsWith("select id from public.game_lists"))
          return [{ id: LIST }];
        if (sql.includes("set_bingo_marks"))
          return [{ item_ids: [OTHER, ITEM] }];
        return [];
      }),
  });
answers.marksSet = await putMarks({ item_ids: [ITEM, OTHER] });
answers.marksCleared = await putMarks({ item_ids: [] });
answers.marksMissing = await putMarks({});
answers.marksNotIds = await putMarks({ item_ids: ["cell-3"] });
answers.marksTooMany = await putMarks({
  item_ids: Array.from({ length: 25 }, (_, n) => id(0x100 + n)),
});
answers.marksNotOnCard = await putMarks(
  { item_ids: [ITEM] },
  { responder: refusing("set_bingo_marks", "22023", "not on this card") },
);
answers.marksNotACard = await putMarks(
  { item_ids: [] },
  { responder: refusing("set_bingo_marks", "22023", "not a bingo card") },
);
answers.marksRateLimited = await putMarks(
  { item_ids: [ITEM] },
  { responder: refusing("set_bingo_marks", "53400", "rate limited", "42") },
);
answers.marksNoList = await putMarks({ item_ids: [] }, { responder: () => [] });
answers.marksVisitor = await putMarks({ item_ids: [] }, { as: "none" });
answers.marksReadKey = await putMarks(
  { item_ids: [] },
  { as: { key: "lists.read" } },
);

// A pyramid's board: its refusals, and its rows' capacities.
const saveTiers = (message: string) =>
  run(tiers.PUT, `/api/v1/lists/${LIST}/tiers`, {
    method: "PUT",
    body: { tiers: [], items: [] },
    responder: (sql) => {
      if (sql.startsWith("select id, kind from public.game_lists"))
        return [{ id: LIST, kind: "TIERLIST" }];
      if (sql.includes("save_tierlist")) refuse("22023", message);
      return [];
    },
  });
answers.tiersRowFull = await saveTiers("a pyramid row is full");
answers.tiersFiveRows = await saveTiers("a pyramid has five rows");
answers.tiersOtherRefusal = await saveTiers("too many tiers");

const board =
  (shape: string, opts: { editor?: boolean } = {}): Responder =>
  (sql) => {
    if (sql.startsWith("select id,profile_id,kind,tier_shape"))
      return [
        { id: LIST, profile_id: OWNER, kind: "TIERLIST", tier_shape: shape },
      ];
    if (sql.startsWith("select private.can_edit_list"))
      return [{ can_edit: Boolean(opts.editor) }];
    if (
      sql.startsWith(
        "select id,label,color,position from public.tierlist_tiers",
      )
    )
      return TIERS.map((tier, position) => ({
        id: tier,
        label: "SABCD"[position],
        color: "#e35d6a",
        position,
      }));
    if (
      sql.startsWith("select tier_id,igdb_id,game_slug,position,from_catalog")
    )
      return [
        {
          tier_id: TIERS[1],
          igdb_id: 900_001,
          game_slug: "e2e-game-1",
          position: 0,
          from_catalog: true,
        },
      ];
    if (sql.startsWith("select public.tierlist_live_ids"))
      return [{ igdb_id: 900_001 }];
    return [];
  };
answers.boardPyramid = await run(tiers.GET, `/api/v1/lists/${LIST}/tiers`, {
  responder: board("PYRAMID"),
});
answers.boardRows = await run(tiers.GET, `/api/v1/lists/${LIST}/tiers`, {
  responder: board("ROWS"),
});
answers.boardEditor = await run(
  tiers.GET,
  `/api/v1/lists/${LIST}/tiers?pool=1`,
  { responder: board("PYRAMID", { editor: true }) },
);

// The previews: a card's 25 cells, a pyramid's five rows, a rows board's
// non-empty ones.
const listRow = (listId: string, kind: string, shape: string) => ({
  id: listId,
  public_id: `pub${listId.slice(-4)}`,
  name: kind,
  description: null,
  visibility: "PUBLIC",
  ranked: false,
  kind,
  tier_shape: shape,
  draft: false,
  updated_at: "2026-10-30T00:00:00Z",
  owner: null,
});
const previews: Responder = (sql) => {
  if (sql.startsWith("with filtered as"))
    return [
      {
        rows: [
          listRow(LIST, "BINGO", "ROWS"),
          listRow(PYRAMID, "TIERLIST", "PYRAMID"),
          listRow(ROWS, "TIERLIST", "ROWS"),
        ],
        matching: 3,
        total: 3,
        public: 3,
        shared: 0,
        games: 2,
      },
    ];
  if (sql.startsWith("select coalesce((select jsonb_agg(item)"))
    return [
      {
        previews: [
          { list_id: LIST, igdb_id: 900_001, item_count: 2 },
          { list_id: LIST, igdb_id: 900_002, item_count: 2 },
        ],
        likes: [],
        comments: [],
        custom_cover_scope: null,
        cells: [
          { list_id: LIST, cell: 0, igdb_id: 900_001 },
          { list_id: LIST, cell: 24, igdb_id: 900_002 },
        ],
      },
    ];
  if (sql.startsWith("select list_id,id,label,color,position"))
    return [
      ...TIERS.map((tier, position) => ({
        list_id: PYRAMID,
        id: tier,
        label: "SABCD"[position],
        color: "#e35d6a",
        position,
      })),
      {
        list_id: ROWS,
        id: id(0xe1),
        label: "S",
        color: "#e35d6a",
        position: 0,
      },
      {
        list_id: ROWS,
        id: id(0xe2),
        label: "A",
        color: "#f0883e",
        position: 1,
      },
    ];
  if (sql.startsWith("select list_id,tier_id,igdb_id,position"))
    return [
      { list_id: PYRAMID, tier_id: TIERS[2], igdb_id: 900_001, position: 0 },
      { list_id: ROWS, tier_id: id(0xe2), igdb_id: 900_002, position: 0 },
    ];
  if (sql.startsWith("select board.list_id, live.igdb_id"))
    return [
      { list_id: PYRAMID, igdb_id: 900_001 },
      { list_id: ROWS, igdb_id: 900_002 },
    ];
  return [];
};
answers.previews = await run(search.GET, "/api/v1/search/lists?kind=ALL", {
  responder: previews,
});
const nothing: Responder = (sql) =>
  sql.startsWith("with filtered as")
    ? [{ rows: [], matching: 0, total: 0, public: 0, shared: 0, games: 0 }]
    : [];
const searchFor = (query: string) =>
  run(search.GET, `/api/v1/search/lists${query}`, { responder: nothing });
answers.searchListsTab = await searchFor("?kind=COLLECTION,BINGO");
answers.searchOneKind = await searchFor("?kind=TIERLIST");
answers.searchDefault = await searchFor("");
answers.searchAllInAList = await searchFor("?kind=COLLECTION,ALL");
answers.searchWrongKind = await searchFor("?kind=GRID");

console.log(
  JSON.stringify({
    ids: { LIST, PYRAMID, ROWS, ITEM, OTHER, TIERS },
    answers,
  }),
);
