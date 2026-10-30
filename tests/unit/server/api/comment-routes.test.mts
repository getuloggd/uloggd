import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import type { CommentConversation } from "@/features/comments/comment-types.ts";

/**
 * What the comment routes answer and what they ask the database: one
 * comment with its chain, its replies and its item
 * (`GET /api/v1/comments/{id}`, read by uuid or public id, as the caller),
 * the GIF the rows carry and `POST` and `PATCH` take, and the
 * notifications' `comment_path` and `comment_gif`.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transaction, the media queue and the
 * catalogue replaced. What the database does with the statements (the read
 * policies, the GIF check, the empty body allowed only with a GIF) is
 * tests/db; the request over the wire is tests/e2e/api-v1.spec.ts.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/comment-routes-probe.mts",
);

type Call = { sql: string; values: unknown[] };
type Answer = {
  status: number;
  body: {
    error?: {
      code: string;
      message: string;
      scope?: string;
      retry_after?: number;
    };
    [key: string]: unknown;
  } | null;
  calls: Call[];
};
/** A single read's answer, as `CommentConversation` says it is. */
const conversation = (found: Answer) =>
  found.body as unknown as CommentConversation;
type Probed = {
  ids: {
    C: Record<string, string>;
    W: Record<string, string>;
    POST: string;
    OWNER: string;
  };
  gif: Record<string, unknown>;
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
function refused(found: Answer, status: number, code: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error?.code, code);
}
const ids = (rows: { id: string }[]) => rows.map((row) => row.id);
const call = (found: Answer, start: string) =>
  found.calls.find(
    (one) => one.sql.startsWith(start) || one.sql.includes(start),
  );

test("one comment by uuid: the chain above, every reply below oldest first, and the item", async () => {
  const { ids: known } = await probe();
  const { C, POST, OWNER } = known;
  const found = await answer("byUuid");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  const body = conversation(found);
  assert.deepEqual(Object.keys(body).sort(), [
    "ancestors",
    "data",
    "replies",
    "target",
  ]);
  assert.equal(body.data.id, C.focal);
  assert.equal(body.data.on, "review");
  // A post's count leaves the driver as text; this answer says a number.
  assert.equal(body.data.like_count, 2);
  assert.deepEqual(ids(body.ancestors), [C.root]);
  // Written second but listed after: oldest first all the same. The other
  // root and the reply under a hidden parent are not this one's.
  assert.deepEqual(ids(body.replies), [C.early, C.child, C.gone]);
  for (const reply of body.replies) assert.equal(reply.like_count, 2);
  // A removed reply keeps its place; its words were blanked by the reader.
  const gone = body.replies.find((one) => one.id === C.gone);
  assert.equal(gone?.body, "");
  assert.ok(gone?.deleted_at);
  // A GIF passes through untouched: KLIPY's addresses are not media keys.
  const child = body.replies.find((one) => one.id === C.child);
  assert.deepEqual(child?.gif, (await probe()).gif);
  assert.equal(child?.body, "");

  assert.deepEqual(body.target, {
    on: "review",
    id: POST,
    public_id: "Item2Pub3k",
    path: "review/Item2Pub3k",
    variant: null,
    // No title of its own: its game's name, and the game's cover.
    title: "E2E Game 01",
    game: { igdb_id: 900_001, name: "E2E Game 01" },
    thumbnail_url: "https://images.test/cover-900001.jpg",
    contains_spoilers: false,
    sensitive: false,
    comments_scope: "EVERYONE",
    author: {
      id: OWNER,
      username: "ana",
      display_name: "Ana",
      avatar_url: null,
      verified: true,
      comment_scope: "FOLLOWERS",
    },
    viewer_follows_author: true,
  });

  // Found by its uuid, post comments first, deleted ones included.
  const locate = call(found, "select id, kind, item_id from")!;
  assert.match(
    locate.sql,
    /from public\.content_comments comment where comment\.id = \$1/,
  );
  assert.match(
    locate.sql,
    /from public\.profile_comments comment where comment\.id = \$1/,
  );
  assert.match(locate.sql, /order by rank limit 1$/);
  assert.doesNotMatch(locate.sql, /deleted_at/);
  assert.deepEqual(locate.values, [C.focal]);
  // The item read as the caller, by the uuid the locator gave.
  const target = call(found, "with item as")!;
  assert.match(target.sql, /from public\.reviews item where item\.id = \$1/);
  assert.match(
    target.sql,
    /join public\.profiles author on author\.id = item\.profile_id/,
  );
  assert.match(
    target.sql,
    /follow\.follower_id = private\.current_profile_id\(\)/,
  );
  assert.deepEqual(target.values, [POST]);
  // The thread through the list's own reader, its body and GIF blanked on
  // a tombstone.
  const thread = call(found, "from public.get_content_comments(")!;
  assert.deepEqual(thread.values, ["review", POST]);
  assert.match(
    thread.sql,
    /case when deleted_at is null then body else '' end as body/,
  );
  assert.match(thread.sql, /case when deleted_at is null then gif end as gif/);
});

test("one comment by public id, on a wall: walked up and down as the caller", async () => {
  const { W, OWNER } = (await probe()).ids;
  const found = await answer("byPublicId");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  const body = conversation(found);
  assert.equal(body.data.id, W.focal);
  assert.equal(body.data.on, "profile");
  assert.deepEqual(ids(body.ancestors), [W.root]);
  assert.deepEqual(ids(body.replies), [W.reply]);
  assert.equal(body.ancestors[0].like_count, 1);
  // A wall's item is its owner: POST takes the username, the page is u/.
  assert.equal(body.target.on, "profile");
  assert.equal(body.target.id, "ana");
  assert.equal(body.target.public_id, null);
  assert.equal(body.target.path, "u/ana");
  assert.equal(body.target.title, "Ana");
  assert.equal(body.target.comments_scope, null);
  assert.equal(body.target.thumbnail_url, "https://media.test/ana.webp");
  assert.equal(body.target.author.comment_scope, "EVERYONE");

  const locate = call(found, "select id, kind, item_id from")!;
  assert.match(locate.sql, /comment\.public_id = \$1/);
  assert.deepEqual(locate.values, ["Wa22Comm3n"]);
  const target = call(
    found,
    "from public.profiles author where author.id = $1",
  )!;
  assert.match(target.sql, /author\.profile_comment_scope as comment_scope/);
  assert.deepEqual(target.values, [OWNER]);
  const thread = call(found, "with recursive up as")!;
  assert.deepEqual(thread.values, [W.focal]);
  assert.match(thread.sql, /where up\.depth < 8/);
  assert.match(thread.sql, /where down\.depth < 8/);
  assert.match(thread.sql, /where comment\.id in \(select id from down\)/);
  assert.match(
    thread.sql,
    /case when comment\.deleted_at is null then comment\.gif end as gif/,
  );
  // Never the post reader for a wall.
  assert.equal(call(found, "get_content_comments"), undefined);
});

test("an address that is neither a uuid nor a public id is 400, before any read", async () => {
  for (const name of ["notAnId", "zeroInPublicId"]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.deepEqual(found.calls, [], name);
  }
});

test("a comment, or an item, the reader may not see is 404, and the thread is not read", async () => {
  refused(await answer("missing"), 404, "not_found");
  const hidden = await answer("hiddenItem");
  refused(hidden, 404, "not_found");
  assert.equal(call(hidden, "get_content_comments"), undefined);
});

test("a key needs comments.read; a visitor reads without one", async () => {
  const without = await answer("withoutScope");
  refused(without, 403, "insufficient_scope");
  assert.equal(without.body?.error?.scope, "comments.read");
  assert.deepEqual(without.calls, []);
  assert.equal((await answer("withScope")).status, 200);
  const visitor = await answer("anonymous");
  assert.equal(visitor.status, 200, JSON.stringify(visitor.body));
  assert.equal(conversation(visitor).data.on, "review");
});

test("the item says what it is: a clip, a spoiler shot, a tier list, an award", async () => {
  const clip = conversation(await answer("clip")).target;
  assert.equal(clip.variant, "clip");
  assert.equal(clip.path, "clip/Item2Pub3k");
  // A shot's name is its description's words, read from Markdown.
  assert.equal(clip.title, "The first boss");
  assert.equal(clip.thumbnail_url, "https://media.test/clip.webp");
  assert.equal(clip.sensitive, true);
  const spoiler = conversation(await answer("spoilerShot")).target;
  assert.equal(spoiler.path, "shot/Item2Pub3k");
  // Marked as a spoiler: titled by its game, the description kept back.
  assert.equal(spoiler.title, "E2E Game 01");
  assert.equal(spoiler.contains_spoilers, true);
  const shotSql = call(await answer("clip"), "with item as")!.sql;
  assert.match(
    shotSql,
    /from public\.screenshots item where item\.id = \$1 and item\.deleted_at is null/,
  );

  const list = await answer("tierlist");
  assert.equal(conversation(list).target.variant, "tierlist");
  assert.equal(conversation(list).target.path, "lists/Item2Pub3k");
  assert.equal(conversation(list).target.title, "Best of 2026");
  assert.equal(conversation(list).target.game, null);
  assert.equal(conversation(list).target.thumbnail_url, null);
  assert.match(
    call(list, "with item as")!.sql,
    /case item\.kind when 'TIERLIST' then 'tierlist' when 'BINGO' then 'bingo' else 'collection' end as variant/,
  );
  const award = conversation(await answer("award")).target;
  assert.equal(award.path, "awards/Item2Pub3k");
  assert.equal(award.comments_scope, null);
  assert.equal(award.title, "My awards");
});

test("the list's rows carry the GIF, blanked on a tombstone, on posts and walls", async () => {
  const review = await answer("listReview");
  assert.equal(review.status, 200, JSON.stringify(review.body));
  assert.match(
    call(review, "from public.get_content_comments(")!.sql,
    /case when deleted_at is null then gif end as gif/,
  );
  const wall = await answer("listProfile");
  assert.equal(wall.status, 200, JSON.stringify(wall.body));
  const read = wall.calls.find((one) =>
    one.sql.includes("from public.profile_comments comment"),
  )!;
  assert.match(
    read.sql,
    /case when comment\.deleted_at is null then comment\.gif end as gif/,
  );
  assert.match(read.sql, /where comment\.profile_id = \$1/);
});

test("a reply may be a GIF alone, and the GIF reaches the function by name", async () => {
  const { gif } = await probe();
  for (const name of ["postGifOnly", "postGifBlank"]) {
    const found = await answer(name);
    assert.equal(found.status, 201, JSON.stringify(found.body));
    const create = call(found, "create_content_comment(")!;
    assert.match(create.sql, /gif => \$6::jsonb\)/);
    assert.match(
      create.sql,
      /contains_spoilers, author_spoilers, staff_spoilers, gif from/,
    );
    // No words, or only blanks: an empty body, which only a GIF allows.
    assert.equal(create.values[2], "", name);
    assert.deepEqual(JSON.parse(String(create.values[5])), gif, name);
  }
  const words = call(await answer("postWords"), "create_content_comment(")!;
  assert.equal(words.values[2], "Hi.");
  assert.equal(words.values[5], null);
  const wall = call(await answer("postWall"), "create_profile_comment(")!;
  assert.match(wall.sql, /spoilers => \$4::boolean, gif => \$5::jsonb\)/);
  assert.deepEqual(JSON.parse(String(wall.values[4])), gif);
});

test("anything but one KLIPY GIF in the stored shape is 400, and nothing is written", async () => {
  for (const name of [
    "postForeignHost",
    "postHttp",
    "postExtraKey",
    "postMissingKey",
    "postTwo",
    "postNulTitle",
    "postHalfPair",
    "postNulAddress",
    "postControlAddress",
  ]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.match(String(found.body?.error?.message), /^gif must be/, name);
    assert.equal(call(found, "create_"), undefined, name);
  }
  // Neither words nor a GIF.
  const nothing = await answer("postNothing");
  refused(nothing, 400, "invalid_request");
  assert.equal(nothing.body?.error?.message, "body is required.");
  assert.equal(call(nothing, "create_"), undefined);
});

/**
 * The words `create_profile_comment` raises its ceilings with at P0001, and
 * the window each counts over, as SQL and in seconds: with no wait in the
 * hint, the window is the wait answered.
 */
const WALL_LIMITS: Record<string, { window: string; seconds: number }> = {
  "comment rate limit": { window: "1 minute", seconds: 60 },
  "daily comment limit": { window: "1 day", seconds: 86_400 },
};

test("a wall comment over either ceiling is 429 rate_limited with a wait, as a post comment is", async () => {
  const post = await answer("postLimited");
  refused(post, 429, "rate_limited");
  assert.equal(post.body?.error?.retry_after, 42);
  // `create_profile_comment` says its words at P0001 and no wait: the same
  // answer, and the ceiling's window as the wait.
  for (const [name, words] of [
    ["wallLimited", "comment rate limit"],
    ["wallLimitedByKey", "comment rate limit"],
    ["wallDaily", "daily comment limit"],
  ] as const) {
    const wall = await answer(name);
    refused(wall, 429, "rate_limited");
    assert.deepEqual(
      wall.body,
      {
        error: {
          code: "rate_limited",
          message: post.body?.error?.message,
          retry_after: WALL_LIMITS[words].seconds,
        },
      },
      name,
    );
    assert.ok(call(wall, "create_profile_comment("), name);
  }
  // Other words at the same code are not a limit, and are not repeated.
  const unplanned = await answer("wallUnplanned");
  refused(unplanned, 500, "internal");
  assert.ok(!JSON.stringify(unplanned.body).includes("comment rate limit"));
});

test("every P0001 the wall's create function raises is a ceiling the route answers", async () => {
  // The route knows the ceilings by their words alone, so the latest
  // definition of `create_profile_comment` (the last migration to define it,
  // or the baseline) must still raise those words and no others at P0001.
  // A rewrite that rewords one would otherwise turn it back into a 500;
  // one that moves both to 53400 with the wait in HINT passes here, and the
  // words can then leave the route.
  const definitions = (sql: string) => [
    ...sql.matchAll(
      /CREATE (?:OR REPLACE )?FUNCTION public\.create_profile_comment\([\s\S]*?\r?\n\$\$;/g,
    ),
  ];
  const migrations = path.join(process.cwd(), "db/migrations");
  let definition =
    definitions(
      await readFile(
        path.join(process.cwd(), "db/baseline/0200_postgresql_baseline.sql"),
        "utf8",
      ),
    ).at(-1)?.[0] ?? "";
  for (const name of (await readdir(migrations)).sort())
    definition =
      definitions(await readFile(path.join(migrations, name), "utf8")).at(
        -1,
      )?.[0] ?? definition;
  assert.ok(definition, "no definition of create_profile_comment found");
  // Every raise read, so none at P0001 slips past in a form not parsed here.
  const raises = [
    ...definition.matchAll(
      /raise exception '([^']+)'\s+using errcode = '(\w+)'/g,
    ),
  ];
  assert.ok(raises.length > 0);
  assert.equal(
    raises.length,
    definition.match(/raise exception/g)?.length,
    "a raise in create_profile_comment that this test cannot read",
  );
  const raised = raises
    .filter((match) => match[2] === "P0001")
    .map((match) => match[1]);
  for (const words of raised)
    assert.ok(
      words in WALL_LIMITS,
      `create_profile_comment raises "${words}" at P0001, which the route does not answer as a limit`,
    );
  // While they are raised at P0001, each counts over the window whose
  // length the route answers as the wait.
  for (const [words, { window }] of Object.entries(WALL_LIMITS))
    if (raised.includes(words))
      assert.match(
        definition,
        new RegExp(
          `interval '${window}'\\) >= \\d+\\s+then raise exception '${words}'`,
        ),
        words,
      );
});

test("a rewrite keeps the GIF when it is left out, removes it on null, replaces it on a value", async () => {
  const { gif } = await probe();
  const update = async (name: string) => {
    const found = await answer(name);
    assert.equal(found.status, 200, JSON.stringify(found.body));
    const sent = call(found, "update_content_comment(")!;
    assert.match(sent.sql, /gif => \$4::jsonb, keep_gif => \$5::boolean\)/);
    return sent.values;
  };
  const kept = await update("patchKeep");
  assert.deepEqual([kept[3], kept[4]], [null, true]);
  const removed = await update("patchRemove");
  assert.deepEqual([removed[3], removed[4]], [null, false]);
  const replaced = await update("patchReplace");
  assert.deepEqual(JSON.parse(String(replaced[3])), gif);
  assert.equal(replaced[4], false);
  // Blank words with a GIF: an empty body.
  assert.equal(replaced[1], "");

  const noBody = await answer("patchNoBody");
  refused(noBody, 400, "invalid_request");
  assert.equal(noBody.body?.error?.message, "body is required.");
  const bad = await answer("patchBadGif");
  refused(bad, 400, "invalid_request");
  assert.equal(call(bad, "update_"), undefined);
  // A rewrite still takes the uuid alone.
  const byPublicId = await answer("patchByPublicId");
  refused(byPublicId, 400, "invalid_request");
  assert.deepEqual(byPublicId.calls, []);
});

test("a notification about a comment names the comment's page beside its item's", async () => {
  const found = await answer("notifications");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  const rows = found.body!.data as unknown as {
    kind: string;
    path: string | null;
    comment_path: string | null;
    target_title: string | null;
  }[];
  assert.deepEqual(
    rows.map((row) => [row.kind, row.path, row.comment_path]),
    [
      [
        "post_comment",
        "review/Rev2Pub3kA#comment-Com2Pub3kA",
        "comment/Com2Pub3kA",
      ],
      [
        "post_comment_like",
        "lists/Lst2Pub3kA#comment-Com2Pub3kB",
        "comment/Com2Pub3kB",
      ],
      [
        "post_comment",
        "awards/Awd2Pub3kA#comment-Com2Pub3kC",
        "comment/Com2Pub3kC",
      ],
      [
        "screenshot_comment",
        "clip/Vid2Pub3kA#comment-Com2Pub3kD",
        "comment/Com2Pub3kD",
      ],
      [
        "screenshot_comment_like",
        "shot/Pic2Pub3kA#comment-Com2Pub3kE",
        "comment/Com2Pub3kE",
      ],
      ["profile_comment", "u/ana#comment-Wal2Pub3kA", "comment/Wal2Pub3kA"],
      [
        "profile_comment_like",
        "u/ana#comment-Wal2Pub3kB",
        "comment/Wal2Pub3kB",
      ],
      ["review_like", "review/Rev2Pub3kB", null],
      ["post_comment", null, null],
      ["profile_comment", "u/ana", null],
    ],
  );
  // A like on a comment that is a GIF alone stored no words: no title.
  assert.equal(rows[1].target_title, null);
});

test("a notification about a comment says whether it carries a GIF, and no other does", async () => {
  const found = await answer("notifications");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  const rows = found.body!.data as unknown as {
    kind: string;
    target_title: string | null;
    comment_gif: boolean;
  }[];
  // A GIF alone, with no title left, and a GIF beside words.
  assert.deepEqual(
    rows.map((row) => row.comment_gif),
    [false, true, false, false, false, true, false, false, false, false],
  );
  assert.equal(rows[1].target_title, null);
  assert.equal(rows[5].target_title, "Look at this");

  // The comment joins are on the target alone, and a moderation notice's
  // target is a comment too: the kind decides whose GIF is read, and every
  // other kind is false.
  const sql = call(found, "select notification.id")!.sql;
  assert.match(
    sql,
    /left join public\.profile_comments wall on wall\.id = notification\.target_id /,
  );
  assert.match(
    sql,
    /left join public\.content_comments post_comment on post_comment\.id = notification\.target_id /,
  );
  const gif = /\bcase (.*?) end as comment_gif\b/.exec(sql)?.[1];
  assert.ok(gif, "the query selects comment_gif");
  const branches = [
    ...gif.matchAll(
      /when notification\.kind in \(([^)]*)\) then (\w+)\.gif is not null/g,
    ),
  ].map(([, kinds, table]) => [
    table,
    [...kinds.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]).sort(),
  ]);
  assert.deepEqual(branches, [
    ["wall", ["profile_comment", "profile_comment_like"]],
    [
      "post_comment",
      [
        "post_comment",
        "post_comment_like",
        "screenshot_comment",
        "screenshot_comment_like",
      ],
    ],
  ]);
  assert.match(gif, / else false$/);
});
