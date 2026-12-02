import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  REPORT_DETAILS_MAX,
  REPORT_OTHER_MIN,
} from "@/features/moderation/report-reasons";

/**
 * What a handful of /api/v1 routes answer, and what they ask the database.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the rate counter, the transaction and the catalogue replaced, so
 * the refusals, the envelopes and the statements here are the ones a request
 * meets. What the statements then do with real rows is tested in tests/db.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/api-route-probe.mts",
);

type Answer = {
  status: number;
  body: {
    data?: unknown;
    error?: { code: string; message: string; scope?: string };
    [key: string]: unknown;
  };
  calls: { sql: string; values: unknown[] }[];
  cacheControl: string | null;
  /** What the catalogue search was handed, on the routes that search it. */
  searched: Record<string, unknown> | null;
};

let probed: Promise<{
  viewer: string;
  owner: string;
  video: string;
  cover: string;
  shelves: Record<string, number[]>;
  answers: Record<string, Answer>;
}>;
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
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

function refused(found: Answer, status: number, code: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body.error?.code, code);
}

test("accepting every follow request needs all: true in the body, and nothing else will do", async () => {
  for (const name of [
    "acceptBare",
    "acceptFalse",
    "acceptText",
    "acceptInQuery",
  ]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
});

test("accepting every follow request is one call, and says how many it accepted", async () => {
  const found = await answer("accept");
  assert.equal(found.status, 200);
  assert.deepEqual(found.body, { data: { approved: 3 } });
  assert.equal(found.calls.length, 1);
  assert.match(
    found.calls[0].sql,
    /^select public\.review_all_follow_requests\(approve => \$1::boolean\) as answered$/,
  );
  assert.deepEqual(found.calls[0].values, [true]);
});

test("declining every follow request needs ?all=true, and says how many it declined", async () => {
  for (const name of ["declineBare", "declineOne"]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
  const declined = await answer("decline");
  assert.deepEqual(declined.body, { data: { declined: 2 } });
  assert.deepEqual(declined.calls[0].values, [false]);
  // An empty queue is an answer, not a failure.
  const none = await answer("declineNone");
  assert.equal(none.status, 200);
  assert.deepEqual(none.body, { data: { declined: 0 } });
});

test("the bulk answers take social.write, and the database's refusal comes back as one", async () => {
  assert.deepEqual((await answer("acceptWithKey")).body, {
    data: { approved: 1 },
  });
  const readOnly = await answer("acceptReadKey");
  refused(readOnly, 403, "insufficient_scope");
  assert.equal(readOnly.calls.length, 0);
  // The approvals go through the follow triggers, which ask for the second
  // factor; the route does not answer for them.
  refused(await answer("acceptSecondFactor"), 403, "forbidden");
  // The queue itself still reads as before.
  const queue = await answer("queue");
  assert.equal(queue.status, 200);
  assert.ok(Array.isArray(queue.body.data));
});

test("a report filed as OTHER has to say what is wrong, as the dialog asks", async () => {
  for (const name of ["otherBare", "otherPadded"]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.match(found.body.error!.message, /OTHER needs details/);
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
  const enough = await answer("otherEnough");
  assert.equal(enough.status, 201, JSON.stringify(enough.body));
  const insert = enough.calls.find((call) =>
    call.sql.startsWith("insert into public.reports"),
  );
  assert.equal(insert?.values[5], "ten chars!");
  // Every other reason still goes without a word.
  assert.equal((await answer("spamBare")).status, 201);
});

test("two reports racing past the read meet the unique index and get the same 409", async () => {
  const found = await answer("reportRace");
  refused(found, 409, "conflict");
  assert.match(found.body.error!.message, /already reported this/);
});

test("the route's report limits are the dialog's", async () => {
  const route = await readFile("src/app/api/v1/reports/route.ts", "utf8");
  assert.equal(
    Number(/const OTHER_MIN = (\d+);/.exec(route)?.[1]),
    REPORT_OTHER_MIN,
  );
  assert.equal(
    Number(/const DETAILS_MAX = (\d+);/.exec(route)?.[1]),
    REPORT_DETAILS_MAX,
  );
  // And what the reference promises.
  const reference = await readFile(
    "src/features/docs/api-reference.ts",
    "utf8",
  );
  const details = reference.slice(
    reference.indexOf(
      'name: "details"',
      reference.indexOf('path: "/api/v1/reports"'),
    ),
  );
  const note = details.split("\n").slice(0, 7).join("\n");
  assert.equal(
    note.match(new RegExp(`\\b${REPORT_OTHER_MIN}\\b`, "g"))?.length,
    3,
    "the details note gives the minimum in every language",
  );
  assert.equal(
    note.match(new RegExp(`\\b${REPORT_DETAILS_MAX}\\b`, "g"))?.length,
    3,
  );
});

/** The columns the newest definition of a function returns. */
async function returnedColumns(name: string) {
  const files = (await readdir("db/migrations"))
    .filter((file) => file.endsWith(".sql"))
    .sort();
  let latest: string | null = null;
  for (const file of files) {
    const sql = await readFile(path.join("db/migrations", file), "utf8");
    const pattern = new RegExp(
      `CREATE (?:OR REPLACE )?FUNCTION public\\.${name}\\([^)]*\\)\\s*RETURNS TABLE\\(([^]*?)\\)\\s*\\n`,
      "g",
    );
    for (const match of sql.matchAll(pattern)) latest = match[1];
  }
  assert.ok(latest, `no migration defines public.${name}`);
  return new Set(
    latest.split(",").map((column) => column.trim().split(/\s+/)[0]),
  );
}

test("a comment thread carries the spoiler mark and who removed a reply, on both tables", async () => {
  const onReview = await answer("commentsOnReview");
  assert.equal(onReview.status, 200);
  const [row] = onReview.body.data as Record<string, unknown>[];
  assert.equal(row.contains_spoilers, true);
  assert.equal(row.removed_by_staff, true);
  const read = onReview.calls.at(-1)!.sql;
  assert.match(read, /from public\.get_content_comments\(/);
  // Every column the route names is one the function returns, so the read
  // cannot ask for something the database does not have.
  const returned = await returnedColumns("get_content_comments");
  // The body and the GIF are each blanked on a tombstone by a case
  // expression; what it reads and what it is answered as are both a column.
  const named = read
    .slice("select ".length, read.indexOf(" from public.get_content_comments"))
    .replace(/case when deleted_at is null then (\w+) .*?end as \1/g, "$1")
    .split(",")
    .map((column) => column.trim());
  for (const column of named)
    assert.ok(returned.has(column), `get_content_comments has no ${column}`);
  assert.ok(named.includes("contains_spoilers"));
  assert.ok(named.includes("removed_by_staff"));
  assert.ok(named.includes("body"));
  assert.ok(named.includes("gif"));

  const onProfile = await answer("commentsOnProfile");
  assert.equal(onProfile.status, 200);
  const wall = onProfile.calls.at(-1)!.sql;
  assert.match(wall, /from public\.profile_comments comment/);
  assert.match(wall, /comment\.contains_spoilers, comment\.removed_by_staff/);
});

test("a comment thread carries the author's and staff's spoiler marks apart, on both tables", async () => {
  const read = (await answer("commentsOnReview")).calls.at(-1)!.sql;
  assert.match(
    read,
    /contains_spoilers, removed_by_staff, author_spoilers, staff_spoilers, case when deleted_at is null then gif end as gif from public\.get_content_comments\(/,
  );
  const wall = (await answer("commentsOnProfile")).calls.at(-1)!.sql;
  assert.match(
    wall,
    /comment\.removed_by_staff, comment\.author_spoilers, comment\.staff_spoilers, case when comment\.deleted_at is null then comment\.gif end as gif from public\.profile_comments comment/,
  );
});

test("a new reply carries its author's spoiler mark, false unless asked, on both tables", async () => {
  const marked = await answer("replyMarked");
  assert.equal(marked.status, 201, JSON.stringify(marked.body));
  const create = marked.calls.at(-1)!;
  assert.match(
    create.sql,
    /^select id, public_id, parent_id, author_id, body, created_at, contains_spoilers, author_spoilers, staff_spoilers, gif from public\.create_content_comment\( target_type => \$1, target_id => \$2, comment_body => \$3, parent_comment => \$4, spoilers => \$5::boolean, gif => \$6::jsonb\)$/,
  );
  assert.equal(create.values[4], true);
  assert.equal(
    (marked.body.data as Record<string, unknown>).contains_spoilers,
    true,
  );

  const plain = await answer("replyPlain");
  assert.equal(plain.status, 201);
  assert.equal(plain.calls.at(-1)!.values[4], false);

  // A boolean, as everywhere else in this API's JSON: the word is refused
  // before anything is written.
  const text = await answer("replyMarkedText");
  refused(text, 400, "invalid_request");
  assert.equal(text.calls.length, 0);

  const wall = await answer("replyOnWallMarked");
  assert.equal(wall.status, 201, JSON.stringify(wall.body));
  const onWall = wall.calls.at(-1)!;
  assert.match(
    onWall.sql,
    /from public\.create_profile_comment\( target_profile => \$1, comment_body => \$2, parent_comment => \$3, spoilers => \$4::boolean, gif => \$5::jsonb\)$/,
  );
  assert.equal(onWall.values[3], true);
  // No GIF sent is none stored.
  assert.equal(onWall.values[4], null);
});

test("rewriting a reply keeps its author's mark unless the body names one", async () => {
  // Absent and null are the same: the database keeps the mark it has, so a
  // client that has never heard of the field cannot clear it by editing.
  for (const name of ["rewriteKeeps", "rewriteNull"]) {
    const found = await answer(name);
    assert.equal(found.status, 200, JSON.stringify(found.body));
    const update = found.calls.at(-1)!;
    assert.match(
      update.sql,
      /contains_spoilers, author_spoilers, staff_spoilers, gif from public\.update_content_comment\( target_comment => \$1, comment_body => \$2, spoilers => \$3::boolean, gif => \$4::jsonb, keep_gif => \$5::boolean\)$/,
    );
    assert.equal(update.values[2], null, name);
    // Nor does one that has never heard of GIFs take its GIF away.
    assert.deepEqual([update.values[3], update.values[4]], [null, true], name);
  }
  const cleared = await answer("rewriteClears");
  assert.equal(cleared.status, 200);
  assert.equal(cleared.calls.at(-1)!.values[2], false);
  const number = await answer("rewriteMarkedNumber");
  refused(number, 400, "invalid_request");
  assert.equal(number.calls.length, 0);
});

test("a gallery lists every game by its catalogue name with a count, and finds a game by name", async () => {
  const { owner } = await probe();
  const found = await answer("galleryVisitor");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  // By name, the game the catalogue forgot by the words of its slug, each
  // with how many captures it has.
  assert.deepEqual(found.body.games, [
    {
      igdb_id: 900_002,
      game_slug: "alpha-quest",
      count: 1,
      name: "Alpha Quest",
    },
    { igdb_id: 900_003, game_slug: "lost-game", count: 2, name: null },
    { igdb_id: 900_001, game_slug: "zeta-saga", count: 3, name: "Zeta Saga" },
  ]);
  const games = found.calls.find((call) =>
    call.sql.startsWith("select igdb_id,game_slug,count(*)"),
  )!;
  // Every game of the tab asked for; with no tab, of both kinds. And of
  // the folder asked for (`folder`, since 0144); with none, wherever filed.
  assert.match(
    games.sql,
    /where profile_id = \$1 and deleted_at is null and \(\$2::text is null or media_kind = \$2\) and \(\$3::text is null or \(\$3 = 'NONE' and folder_id is null\)[\s\S]*\(f\.public_id = \$3 or f\.id::text = \$3\)\)\) group by igdb_id,game_slug$/,
  );
  assert.deepEqual(games.values, [owner, null, null]);

  const page = found.calls.find((call) =>
    call.sql.startsWith("select id,public_id"),
  )!;
  // q=saga is Zeta Saga's name in the catalogue, so its id is searched for
  // too, beside the description and the slug with or without its hyphens.
  assert.deepEqual(page.values.slice(0, 5), [
    owner,
    null,
    null,
    "%saga%",
    [900_001],
  ]);
  assert.match(
    page.sql,
    /where profile_id = \$1 and deleted_at is null and .* or replace\(game_slug, '-', ' '\) ilike \$4 or igdb_id = any\(\$5::int\[\]\)\)/,
  );
  assert.match(page.sql, /thumbnail_url,thumbnail_width,thumbnail_height/);
  // Only the owner is told who each capture is shown to.
  assert.doesNotMatch(page.sql, /visibility/);
  const totals = found.calls.find((call) =>
    call.sql.includes("::int as total,"),
  )!;
  assert.match(
    totals.sql,
    /where profile_id = \$1 and deleted_at is null and \(\$3::text is null or [\s\S]*\)$/,
  );
  const matching = found.calls.find((call) =>
    call.sql.startsWith("select count(*)::int as count"),
  )!;
  assert.match(matching.sql, /where profile_id = \$1 and deleted_at is null/);

  // The thumbnail is stored as a key and answered as a URL.
  const [shot, clip] = found.body.data as Record<string, unknown>[];
  assert.match(
    String(shot.thumbnail_url),
    new RegExp(`^https?://.+/screenshots/${owner}/[0-9a-f-]{36}\\.webp$`),
  );
  assert.equal(shot.thumbnail_width, 640);
  // A shot says so and carries nothing of a video; the stored kind column
  // never leaves.
  assert.equal(shot.kind, "shot");
  for (const field of [
    "media_kind",
    "video_url",
    "video_container",
    "video_codec",
    "audio_codec",
    "duration_ms",
    "frame_rate",
    "video_bytes",
  ])
    assert.ok(!(field in shot), `a shot carries ${field}`);
  // A clip carries its video, absolute, and its frame rate as a number; its
  // image_url and thumbnail are the poster's.
  const { video } = await probe();
  assert.equal(clip.kind, "clip");
  assert.ok(!("media_kind" in clip));
  assert.match(
    String(clip.video_url),
    new RegExp(`^https?://.+/clips/${owner}/${video}\\.webm$`),
  );
  assert.match(
    String(clip.image_url),
    new RegExp(`^https?://.+/clips/${owner}/[0-9a-f-]{36}\\.avif$`),
  );
  assert.deepEqual(
    {
      video_container: clip.video_container,
      video_codec: clip.video_codec,
      audio_codec: clip.audio_codec,
      duration_ms: clip.duration_ms,
      frame_rate: clip.frame_rate,
      video_bytes: clip.video_bytes,
    },
    {
      video_container: "webm",
      video_codec: "vp9",
      audio_codec: null,
      duration_ms: 12_480,
      frame_rate: 29.97,
      video_bytes: 4_000_000,
    },
  );
  // Both kinds counted for the tabs, beside the totals.
  assert.equal(found.body.shot_count, 5);
  assert.equal(found.body.clip_count, 1);
  // games=1 hands over the page's games from the same lookup.
  assert.deepEqual(
    (found.body.catalog as { id: number }[]).map((game) => game.id),
    [900_001, 900_002],
  );

  const own = await answer("galleryOwner");
  assert.equal(own.status, 200, JSON.stringify(own.body));
  const ownPage = own.calls.find((call) =>
    call.sql.startsWith("select id,public_id"),
  )!;
  assert.match(ownPage.sql, /created_at,visibility from public\.screenshots/);
  // Nothing searched, so no game is looked for by name; no tab, both kinds.
  assert.deepEqual(ownPage.values.slice(3, 6), [null, [], null]);
  assert.equal(own.body.catalog, undefined);
});

test("a gallery tab narrows the page, its games and its totals to one kind, and still counts both", async () => {
  const { owner } = await probe();
  const clips = await answer("galleryClips");
  assert.equal(clips.status, 200, JSON.stringify(clips.body));
  const games = clips.calls.find((call) =>
    call.sql.startsWith("select igdb_id,game_slug,count(*)"),
  )!;
  assert.deepEqual(games.values, [owner, "video", null]);
  const page = clips.calls.find((call) =>
    call.sql.startsWith("select id,public_id"),
  )!;
  // The other filters as before, the kind beside them, the folder (none
  // asked for, since 0144) after it, the page last.
  assert.deepEqual(page.values, [
    owner,
    false,
    null,
    null,
    [],
    "video",
    null,
    48,
  ]);
  assert.match(page.sql, /and \(\$6::text is null or media_kind = \$6\)/);
  assert.match(page.sql, /and \(\$7::text is null or \(\$7 = 'NONE'/);
  assert.match(
    page.sql,
    /order by created_at asc,id desc limit 48 offset \$8$/,
  );
  const totals = clips.calls.find((call) =>
    call.sql.includes("::int as total,"),
  )!;
  assert.deepEqual(totals.values, [owner, "video", null]);
  // total and the spoiler counts are the tab's; shot_count and clip_count
  // count both kinds, whatever the tab.
  assert.match(
    totals.sql,
    /count\(\*\) filter\(where \(\$2::text is null or media_kind = \$2\)\)::int as total/,
  );
  assert.match(
    totals.sql,
    /count\(\*\) filter\(where media_kind = 'image'\)::int as shot_count/,
  );
  assert.match(
    totals.sql,
    /count\(\*\) filter\(where media_kind = 'video'\)::int as clip_count/,
  );
  const matching = clips.calls.find((call) =>
    call.sql.startsWith("select count(*)::int as count"),
  )!;
  assert.equal(matching.values[5], "video");
  assert.equal(clips.body.matching, 2);

  const shots = await answer("galleryShots");
  assert.equal(shots.status, 200, JSON.stringify(shots.body));
  assert.equal(
    shots.calls.find((call) => call.sql.startsWith("select id,public_id"))!
      .values[5],
    "image",
  );

  const unknown = await answer("galleryKindUnknown");
  refused(unknown, 400, "invalid_request");
  assert.equal(unknown.calls.length, 0);
});

test("people search leaves suspended accounts out of the page and of the total", async () => {
  const found = await answer("people");
  assert.equal(found.status, 200);
  const sql = found.calls[0].sql;
  const matching = sql.slice(0, sql.indexOf("), selected"));
  // Inside the set both the page and the count are taken from.
  assert.match(
    matching,
    /and not exists\(select 1 from public\.hidden_suspended_profiles\(\) hidden\(id\) where hidden\.id = profiles\.id\)/,
  );
  assert.match(sql, /\(select count\(\*\)::int from matching\) as total/);
});

test("the account's own state carries its record, newest first", async () => {
  const { viewer } = await probe();
  const found = await answer("accountState");
  assert.equal(found.status, 200);
  const data = found.body.data as { infraction_history: { id: string }[] };
  assert.deepEqual(
    data.infraction_history.map((entry) => entry.id),
    ["i2", "i1"],
  );
  const sql = found.calls[0].sql;
  assert.match(
    sql,
    /jsonb_agg\(jsonb_build_object\('id',id,'reason',reason,'details',details,'expires_at',expires_at,'created_at',created_at\) order by created_at desc, id desc\) from public\.profile_infractions where profile_id=\$1\), '\[\]'::jsonb\) as infraction_history/,
  );
  assert.deepEqual(found.calls[0].values, [viewer]);
});

test("a profile summary says whether the profile follows the reader, and counts the shelves", async () => {
  const found = await answer("summary");
  assert.equal(found.status, 200);
  const sql = found.calls[0].sql;
  for (const field of ["played", "playing", "backlog", "wishlist"])
    assert.match(sql, new RegExp(`shelves\\.${field}\\b`));
  // Played is what the "Jogados" shelf the profile links to holds
  // (?filter=completed), so paused and dropped games are not in it.
  assert.match(
    sql,
    /\(count\(\*\) filter \(where status = 'COMPLETED'\)\)::int as played\b/,
  );
  assert.doesNotMatch(sql, /ON_HOLD|DROPPED/);
  assert.match(
    sql,
    /exists\(select 1 from public\.follows where follower_id = target\.id and following_id = private\.current_profile_id\(\)\) as follows_viewer/,
  );
});

test("lists sorted by size come back in the database's order, not re-sorted page by page", async () => {
  const found = await answer("listsBySize");
  assert.equal(found.status, 200, JSON.stringify(found.body));
  assert.deepEqual(
    (found.body.data as { id: string }[]).map((list) => list.id),
    ["big", "small"],
  );
  const page = found.calls.find((call) =>
    call.sql.startsWith("with filtered as"),
  )!;
  assert.match(page.sql, /order by size desc, updated_at desc,id desc/);
  assert.match(
    page.sql,
    /public\.tierlist_live_ids\(target_list => game_lists\.id\)/,
  );
  assert.match(page.sql, /- 'position' - 'size'/);
  // The other orders do not pay for counting.
  const recent = (await answer("listsRecent")).calls.find((call) =>
    call.sql.startsWith("with filtered as"),
  )!;
  assert.match(recent.sql, /null::bigint as size/);
  assert.match(recent.sql, /order by updated_at desc,id desc/);
});

test("a chosen cover is an IGDB cover as the site builds one, and anything else is refused before the database", async () => {
  for (const name of [
    "coverFormFeed",
    "coverNewline",
    "coverQuote",
    "coverPaddedTab",
    "coverQuery",
    "coverOtherPath",
    "coverOtherSize",
    "coverOtherHost",
    "coverPostFormFeed",
  ]) {
    const found = await answer(name);
    refused(found, 400, "invalid_request");
    assert.equal(
      (found.body.error as { reason?: string } | undefined)?.reason,
      "invalid_cover_url",
      name,
    );
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
  // Not text at all is the general refusal, as before.
  refused(await answer("coverNotText"), 400, "invalid_request");
  assert.equal((await answer("coverNotText")).calls.length, 0);
});

test("a cover the site built goes to the database, through either library route", async () => {
  const { cover } = await probe();
  // Spaces around it are dropped, as the database's trim() drops them.
  for (const name of ["coverOk", "coverPostOk", "coverPadded"]) {
    const found = await answer(name);
    assert.equal(found.status, 200, JSON.stringify(found.body));
    const set = found.calls.find((call) =>
      call.sql.includes("set_game_custom_cover"),
    );
    assert.deepEqual(set?.values, [900011, "e2e-game-11", cover], name);
  }
  // null leaves the cover alone, as it always has.
  const none = await answer("coverNone");
  assert.equal(none.status, 200, JSON.stringify(none.body));
  assert.ok(
    !none.calls.some((call) => call.sql.includes("set_game_custom_cover")),
  );
});

test("the catalogue search stays public, and an anonymous answer may be kept briefly", async () => {
  const anonymous = await answer("gamesAnonymous");
  assert.equal(anonymous.status, 200, JSON.stringify(anonymous.body));
  assert.match(anonymous.cacheControl ?? "", /^private, max-age=30\b/);
  assert.equal(anonymous.searched?.viewer, undefined);
  assert.ok(
    !anonymous.calls.some((call) => call.sql.includes("public.user_games")),
    "a public search read somebody's shelves",
  );
  // A session's answer is not kept, as before, and the new sorts are taken.
  const session = await answer("gamesSession");
  assert.equal(session.status, 200, JSON.stringify(session.body));
  assert.equal(session.cacheControl, null);
  assert.equal(session.searched?.sort, "votes");
  assert.equal(session.searched?.viewer, undefined);
  // Only `1` turns a viewer filter on: anything else is no filter at all,
  // and the answer is the public one.
  const off = await answer("gamesViewerOff");
  assert.equal(off.status, 200, JSON.stringify(off.body));
  assert.match(off.cacheControl ?? "", /^private, max-age=30\b/);
  assert.equal(off.searched?.played, false);
  assert.ok(
    !off.calls.some((call) => call.sql.includes("public.user_games")),
    "a search with no viewer filter read the shelves",
  );
});

test("the most liked lists carry the reader's like marks, so a signed-in reader's copy is never kept", async () => {
  // The card's heart toggles, and `POST /api/v1/likes` flips: a copy from
  // before a like would draw the heart empty and turn the next press into an
  // unlike.
  const session = await answer("likedListsSession");
  assert.equal(session.status, 200, JSON.stringify(session.body));
  const [list] = session.body.data as {
    likes: number;
    likedByViewer: boolean;
  }[];
  assert.equal(list.likedByViewer, true);
  assert.equal(list.likes, 3);
  assert.equal(session.cacheControl, null);
  // Nobody signed in has no marks to go stale, and keeps the usual copy.
  const anonymous = await answer("likedListsAnonymous");
  assert.equal(anonymous.status, 200, JSON.stringify(anonymous.body));
  assert.match(anonymous.cacheControl ?? "", /^private, max-age=30\b/);
});

test("the filters on the caller's own games are refused without a session or library.read, before any read", async () => {
  // Nobody at all: refused rather than answered as an empty shelf, which
  // would look like a result.
  const anonymous = await answer("gamesViewerAnonymous");
  refused(anonymous, 401, "unauthorized");
  // A key holding the catalogue but not the library.
  const catalogOnly = await answer("gamesViewerCatalogKey");
  refused(catalogOnly, 403, "insufficient_scope");
  assert.equal(catalogOnly.body.error?.scope, "library.read");
  // And the library but not the catalogue: the route's own scope first.
  const libraryOnly = await answer("gamesViewerLibraryKey");
  refused(libraryOnly, 403, "insufficient_scope");
  assert.equal(libraryOnly.body.error?.scope, "catalog.read");
  for (const found of [anonymous, catalogOnly, libraryOnly]) {
    assert.equal(found.calls.length, 0, "a refused request read the shelves");
    assert.equal(found.searched, null, "a refused request searched");
    // A refusal is never kept, whatever it was about.
    assert.equal(found.cacheControl, null);
  }
});

test("the caller's own games are read as the caller, handed to the search, and the answer is nobody's to keep", async () => {
  const { shelves } = await probe();
  for (const name of ["gamesViewerKey", "gamesViewerSession"]) {
    const found = await answer(name);
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.equal(found.cacheControl, "private, no-store", name);
    // One read of the shelves, before the search, pinned to the transaction's
    // identity rather than to any id the request could name.
    const read = found.calls[0];
    assert.match(read.sql, /from public\.user_games g/);
    assert.match(
      read.sql,
      /where g\.profile_id = \(select private\.current_profile_id\(\)\)$/,
    );
    assert.deepEqual(read.values, []);
    assert.deepEqual(found.searched?.viewer, shelves, name);
    assert.deepEqual((found.body.data as { id: number }[])[0].id, 900_001);
  }
  const key = await answer("gamesViewerKey");
  assert.equal(key.searched?.inLibrary, true);
  assert.equal(key.searched?.hideIgnored, true);
  const session = await answer("gamesViewerSession");
  assert.equal(session.searched?.unplayed, true);
  assert.equal(session.searched?.wishlist, true);
  assert.equal(session.searched?.sort, "trending");
});

test("an address the filters cannot read is no filter, and a route that cannot tell answers in the error shape", async () => {
  // `__proto__` fits the age pattern; it once threw before the handler ran,
  // and Next answered a bare 500.
  const inherited = await answer("gamesAgeInherited");
  assert.equal(inherited.status, 200, JSON.stringify(inherited.body));
  assert.equal(inherited.searched?.ageRating, null);
  assert.match(inherited.cacheControl ?? "", /^private, max-age=30\b/);
  // Whatever else `personal` meets, the caller gets the JSON error, and a
  // failure is never kept.
  const thrown = await answer("personalThrows");
  refused(thrown, 500, "internal");
  assert.equal(thrown.cacheControl, null);
});
