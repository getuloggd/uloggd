import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What the list routes answer about a pyramid and a bingo card, and what they
 * ask the database (migration 0142): `tier_shape` on a list, a pyramid's rows
 * and their capacities on the board, a card's cells, the reader's own marks
 * and their `PUT`, the previews' miniatures, the search's kinds, and each
 * refusal with the `reason` the interface puts in its own words.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transaction, the media queue and the
 * catalogue replaced. What the database does with the statements is tests/db
 * (tierlist-shapes, bingo-marks); the request over the wire is
 * tests/e2e/api-v1.spec.ts.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/list-shapes-probe.mts",
);

type Call = { sql: string; values: unknown[] };
type Answer = {
  status: number;
  body: {
    data?: unknown;
    error?: {
      code: string;
      message: string;
      reason?: string;
      field?: string;
      scope?: string;
      retry_after?: number;
    };
    [key: string]: unknown;
  } | null;
  calls: Call[];
};
type Probed = {
  ids: {
    LIST: string;
    PYRAMID: string;
    ROWS: string;
    ITEM: string;
    OTHER: string;
    TIERS: string[];
  };
  answers: Record<string, Answer>;
};

let probed: Promise<Probed>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function answer(name: string) {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
}
const call = (found: Answer, marker: string) =>
  found.calls.find((one) => one.sql.includes(marker));
const data = <T,>(found: Answer) => found.body?.data as T;

function refused(
  found: Answer,
  status: number,
  code: string,
  reason?: string,
  field?: string,
) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error?.code, code);
  assert.equal(found.body?.error?.reason, reason);
  assert.equal(found.body?.error?.field, field);
}

test("a pyramid is asked for as a tier list's shape, and create_game_list takes it as its own word", async () => {
  const pyramid = await answer("createPyramid");
  assert.equal(pyramid.status, 201, JSON.stringify(pyramid.body));
  const made = call(pyramid, "public.create_game_list(")!;
  assert.match(made.sql, /\btier_shape\b/);
  assert.equal(made.values[4], "PYRAMID");
  assert.equal(data<{ tier_shape: string }>(pyramid).tier_shape, "PYRAMID");

  const card = await answer("createBingo");
  assert.equal(card.status, 201);
  assert.equal(call(card, "public.create_game_list(")!.values[4], "BINGO");

  const rows = await answer("createRowsTierlist");
  assert.equal(call(rows, "public.create_game_list(")!.values[4], "TIERLIST");

  // Only a tier list has a shape, and the route says so before anything runs.
  for (const name of ["createPyramidCard", "createPyramidOfNothing"]) {
    const wrong = await answer(name);
    refused(wrong, 400, "invalid_request", undefined, "tier_shape");
    assert.deepEqual(wrong.calls, []);
  }
  refused(await answer("createUnknownShape"), 400, "invalid_request");
  refused(await answer("createUnknownKind"), 400, "invalid_request");
});

test("a list says its shape, a card's items their cells, and a reader reads only their own marks", async () => {
  const { ITEM } = (await probe()).ids;
  const session = await answer("detailCardSession");
  assert.equal(session.status, 200, JSON.stringify(session.body));
  const list = data<{
    kind: string;
    tier_shape: string;
    items: { cell: number | null }[];
  }>(session);
  assert.equal(list.kind, "BINGO");
  assert.equal(list.tier_shape, "ROWS");
  assert.equal(list.items[0].cell, 6);
  assert.deepEqual(session.body?.viewer_marks, [ITEM]);
  assert.match(call(session, "select l.id,l.public_id")!.sql, /l\.tier_shape/);
  // A card in its cells' order; every other list keeps its own.
  assert.match(
    call(session, "from public.game_list_items i")!.sql,
    /i\.cell, i\.note[\s\S]*order by i\.cell asc nulls last, i\.position asc, i\.id asc/,
  );
  assert.match(
    call(session, "public.list_bingo_marks")!.sql,
    /join public\.game_list_items i on i\.id = m\.item_id where i\.list_id = \$1 order by i\.cell asc/,
  );

  // A visitor has no grant on the marks at all: the read is never made.
  const visitor = await answer("detailCardVisitor");
  assert.equal(visitor.status, 200);
  assert.deepEqual(visitor.body?.viewer_marks, []);
  assert.equal(call(visitor, "list_bingo_marks"), undefined);

  for (const name of ["detailCollection", "detailPyramid"]) {
    const other = await answer(name);
    assert.equal(other.status, 200);
    assert.deepEqual(other.body?.viewer_marks, []);
    assert.equal(call(other, "list_bingo_marks"), undefined);
  }
  assert.equal(
    data<{ tier_shape: string }>(await answer("detailPyramid")).tier_shape,
    "PYRAMID",
  );
});

test("a game goes into a chosen cell or the first free one, and a card's refusals carry a reason", async () => {
  const chosen = await answer("addToCell");
  assert.equal(chosen.status, 201, JSON.stringify(chosen.body));
  const bingo = call(chosen, "public.add_game_to_bingo(")!;
  assert.match(bingo.sql, /target_cell => \$4/);
  assert.equal(bingo.values[3], 3);
  assert.equal(call(chosen, "public.add_game_to_list("), undefined);
  assert.match(
    call(chosen, "from public.game_list_items")!.sql,
    /position, cell, note/,
  );

  const free = await answer("addToFirstFree");
  assert.equal(free.status, 201);
  assert.ok(call(free, "public.add_game_to_list("));
  assert.equal(call(free, "add_game_to_bingo"), undefined);

  const past = await answer("addPastTheCard");
  refused(past, 400, "invalid_request");
  assert.deepEqual(past.calls, []);

  refused(
    await answer("addToTakenCell"),
    409,
    "conflict",
    "cell_taken",
    "cell",
  );
  refused(await answer("addToFullCard"), 400, "invalid_request", "card_full");
  refused(
    await answer("addToCentre"),
    400,
    "invalid_request",
    "invalid_cell",
    "cell",
  );
  refused(await answer("addCellOffCard"), 400, "invalid_request", "not_a_card");
});

test("the owner moves a game to another cell through place_bingo_cell, and the database decides who may", async () => {
  const { ITEM } = (await probe()).ids;
  const moved = await answer("moveToCell");
  assert.equal(moved.status, 200, JSON.stringify(moved.body));
  const place = call(moved, "public.place_bingo_cell(")!;
  assert.deepEqual(place.values.slice(1), [ITEM, 7]);
  assert.equal(data<{ cell: number }>(moved).cell, 7);
  refused(await answer("moveByCollaborator"), 403, "forbidden");
});

test("the reader's marks are replaced whole through set_bingo_marks, as the reader", async () => {
  const { ITEM, OTHER } = (await probe()).ids;
  const set = await answer("marksSet");
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const marked = call(set, "public.set_bingo_marks(")!;
  assert.deepEqual(marked.values[1], [ITEM, OTHER]);
  // Answered in the database's cell order, not the order sent.
  assert.deepEqual(data(set), { item_ids: [OTHER, ITEM] });

  const cleared = await answer("marksCleared");
  assert.equal(cleared.status, 200);
  assert.deepEqual(call(cleared, "set_bingo_marks")!.values[1], []);

  refused(
    await answer("marksMissing"),
    400,
    "invalid_request",
    undefined,
    "item_ids",
  );
  for (const name of ["marksNotIds", "marksTooMany"]) {
    const wrong = await answer(name);
    refused(wrong, 400, "invalid_request");
    assert.deepEqual(wrong.calls, []);
  }
  refused(
    await answer("marksNotOnCard"),
    400,
    "invalid_request",
    "not_on_card",
    "item_ids",
  );
  refused(await answer("marksNotACard"), 400, "invalid_request", "not_a_card");
  const limited = await answer("marksRateLimited");
  refused(limited, 429, "rate_limited");
  assert.equal(limited.body?.error?.retry_after, 42);
  refused(await answer("marksNoList"), 404, "not_found");
  refused(await answer("marksVisitor"), 401, "unauthorized");
  refused(await answer("marksReadKey"), 403, "insufficient_scope");
});

test("a pyramid's board says its shape and each row's capacity, and its refusals say why", async () => {
  type Board = {
    tierShape: string;
    tiers: { capacity: number | null }[];
    items: { fromCatalog?: boolean }[];
  };
  const pyramid = await answer("boardPyramid");
  assert.equal(pyramid.status, 200, JSON.stringify(pyramid.body));
  assert.equal(data<Board>(pyramid).tierShape, "PYRAMID");
  assert.deepEqual(
    data<Board>(pyramid).tiers.map((tier) => tier.capacity),
    [1, 2, 3, 4, 5],
  );
  // Counted in the order save_tierlist counts them.
  assert.match(
    call(pyramid, "from public.tierlist_tiers")!.sql,
    /order by position, id$/,
  );
  // Whether a game is a catalogue pick is the editors' to know.
  assert.equal("fromCatalog" in data<Board>(pyramid).items[0], false);

  const rows = await answer("boardRows");
  assert.equal(data<Board>(rows).tierShape, "ROWS");
  assert.ok(data<Board>(rows).tiers.every((tier) => tier.capacity === null));

  const editor = await answer("boardEditor");
  assert.equal(data<Board>(editor).items[0].fromCatalog, true);

  refused(
    await answer("tiersRowFull"),
    400,
    "invalid_request",
    "pyramid_row_full",
    "items",
  );
  refused(
    await answer("tiersFiveRows"),
    400,
    "invalid_request",
    "pyramid_rows",
    "tiers",
  );
  // Anything else at 22023 is apiRoute's, as it always was.
  const other = await answer("tiersOtherRefusal");
  refused(other, 400, "invalid_request");
  assert.equal(other.body?.error?.message, "too many tiers");
});

test("previews keep every kind as itself, with a card's 25 cells and a pyramid's five rows", async () => {
  const { LIST, PYRAMID, ROWS } = (await probe()).ids;
  type Preview = {
    id: string;
    kind: string;
    tierShape: string;
    tierRows?: unknown[];
    bingoCells?: ({ url: string } | null)[];
    covers: unknown[];
  };
  const found = await answer("previews");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  const byId = new Map(data<Preview[]>(found).map((one) => [one.id, one]));

  const card = byId.get(LIST)!;
  assert.equal(card.kind, "BINGO");
  assert.equal(card.tierShape, "ROWS");
  assert.equal(card.bingoCells?.length, 25);
  assert.equal(
    card.bingoCells?.[0]?.url,
    "https://images.test/cover-900001.jpg",
  );
  assert.equal(
    card.bingoCells?.[24]?.url,
    "https://images.test/cover-900002.jpg",
  );
  assert.equal(card.bingoCells?.[12], null);
  assert.equal(card.bingoCells?.filter(Boolean).length, 2);
  // An older card that draws a stack still has its first covers.
  assert.equal(card.covers.length, 2);
  // Only the cards' cells are asked for.
  const extras = call(found, "from public.game_list_items card")!;
  assert.deepEqual(extras.values[2], [LIST]);

  const pyramid = byId.get(PYRAMID)!;
  assert.equal(pyramid.kind, "TIERLIST");
  assert.equal(pyramid.tierShape, "PYRAMID");
  assert.equal(pyramid.tierRows?.length, 5);
  assert.equal(pyramid.bingoCells, undefined);

  const rows = byId.get(ROWS)!;
  assert.equal(rows.tierShape, "ROWS");
  assert.equal(rows.tierRows?.length, 1);
});

test("the search takes one kind, several joined by commas, or ALL", async () => {
  const page = (found: Answer) =>
    found.calls.find((one) => one.sql.startsWith("with filtered as"))!;
  const tab = await answer("searchListsTab");
  assert.equal(tab.status, 200, JSON.stringify(tab.body));
  assert.match(page(tab).sql, /kind = any\(\$2::text\[\]\)/);
  assert.deepEqual(page(tab).values[1], ["COLLECTION", "BINGO"]);
  assert.deepEqual(page(await answer("searchOneKind")).values[1], ["TIERLIST"]);
  // The default is what it always was.
  assert.deepEqual(page(await answer("searchDefault")).values[1], [
    "COLLECTION",
  ]);
  for (const name of ["searchAllInAList", "searchWrongKind"]) {
    const wrong = await answer(name);
    refused(wrong, 400, "invalid_request");
    assert.deepEqual(wrong.calls, []);
  }
});
