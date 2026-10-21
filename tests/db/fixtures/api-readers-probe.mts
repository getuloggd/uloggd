import "../../../scripts/testing/require-test-database";
import { mock } from "node:test";
import pg from "pg";
import type { PoolClient } from "pg";

/**
 * Runs API readers (the profile summary, the list previews, and a journey's
 * moments and reactions) against the local test database, inside one
 * transaction that is always rolled back, and prints what they answered. Run in a child process by
 * `tests/db/api-readers.test.mts`: the readers carry the `server-only` marker,
 * which needs the react-server condition, and the catalogue they ask for game
 * names is replaced (module mocks have to be in place before the import).
 *
 * The readers get a client switched to the reader's role and identity, the
 * way a request's transaction is, so RLS decides what they count.
 */

mock.module("@/server/auth/api-identity", {
  namedExports: { identifyRequest: async () => null },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({ allowed: true }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async () => {
      throw new Error("the probe hands the readers its own client");
    },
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
  namedExports: { getGamesByIds: async () => [] },
});

const { readProfileSummary } =
  await import("@/features/profile/server/api/profile-read");
const { readListPreviews } =
  await import("@/features/lists/server/api/list-preview-read");
const { readSessionMoments, readSessionReactions, readJourneyMoments } =
  await import("@/features/journal/server/api/journey-session-read");

const url = process.env.DIRECT_URL ?? "";
if (!url) {
  console.log(JSON.stringify({ skipped: true }));
  process.exit(0);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const reader = client as unknown as PoolClient;
const one = async <T,>(sql: string, values: unknown[] = []) =>
  (await client.query(sql, values)).rows[0] as T;

/** "base" is the seeding connection again, with nobody's identity left set. */
async function become(role: "anon" | "authenticated" | "base", id = "") {
  await client.query("reset role");
  if (role !== "base")
    await client.query(
      `set local role ${role === "anon" ? "uloggd_anon" : "uloggd_authenticated"}`,
    );
  await client.query(
    `select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)`,
    [role === "base" ? "" : id],
  );
}

const suffix = Math.random().toString(36).slice(2, 10);
async function person(name: string) {
  const { id } = await one<{ id: string }>(
    `insert into uloggd_auth."user" (id, name, email, email_verified)
     values (gen_random_uuid(), '', 'test-' || gen_random_uuid() || '@uloggd.invalid', true)
     returning id`,
  );
  const username = `${name}${suffix}`;
  await client.query("update public.profiles set username = $2 where id = $1", [
    id,
    username,
  ]);
  return { id, username };
}

try {
  await client.query("begin");
  const owner = await person("readerowner");
  const viewer = await person("readerviewer");

  // One row per shelf rule the library page applies, and the cases between
  // them: only COMPLETED is played, so the paused and the dropped game are
  // not, though the dropped one taken up again is playing; a PLAYING status
  // whose flag was switched off is neither playing nor played; a BACKLOG
  // status with no flag is unclassified, not backlog; a WISHLIST status
  // without the flag is still wished for.
  const shelf: [number, string, boolean, boolean, boolean][] = [
    // igdb_id, status, playing, backlog, wishlist
    [9101, "COMPLETED", false, false, false],
    [9102, "ON_HOLD", false, false, false],
    [9103, "DROPPED", true, false, false],
    [9104, "PLAYING", false, false, false],
    [9105, "BACKLOG", false, true, false],
    [9106, "BACKLOG", false, false, false],
    [9107, "WISHLIST", false, false, false],
    [9108, "BACKLOG", false, false, true],
  ];
  for (const [game, status, playing, backlog, wishlist] of shelf)
    await client.query(
      `insert into public.user_games
         (profile_id, igdb_id, game_slug, status, playing, backlog, wishlist)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [owner.id, game, `game-${game}`, status, playing, backlog, wishlist],
    );
  await client.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2)",
    [owner.id, viewer.id],
  );

  const summary = async (as: "anon" | "viewer" | "owner") => {
    await become(
      as === "anon" ? "anon" : "authenticated",
      as === "anon" ? "" : as === "viewer" ? viewer.id : owner.id,
    );
    const read = await readProfileSummary(reader, owner.username);
    await become("base");
    return read;
  };
  const summaries = {
    viewer: await summary("viewer"),
    anon: await summary("anon"),
    owner: await summary("owner"),
    viewerOfPrivate: null as unknown,
    ownerOfPrivate: null as unknown,
  };
  await client.query(
    "update public.profiles set library_visibility = 'PRIVATE' where id = $1",
    [owner.id],
  );
  summaries.viewerOfPrivate = await summary("viewer");
  summaries.ownerOfPrivate = await summary("owner");
  await client.query(
    "update public.profiles set library_visibility = 'PUBLIC' where id = $1",
    [owner.id],
  );

  // Lists of known sizes, each changed at a known moment, the biggest the
  // longest ago, so the recent order is the size order reversed.
  const list = async (name: string, kind = "COLLECTION") =>
    (
      await one<{ id: string }>(
        `insert into public.game_lists (profile_id, name, kind)
         values ($1, $2, $3) returning id`,
        [owner.id, name, kind],
      )
    ).id;
  const items = async (listId: string, games: number[]) => {
    for (const [position, game] of games.entries())
      await client.query(
        `insert into public.game_list_items (list_id, igdb_id, game_slug, position)
         values ($1, $2, $3, $4)`,
        [listId, game, `game-${game}`, position],
      );
  };
  const big = await list("Big");
  await items(big, [9201, 9202, 9203]);
  // Four games ranked, two of them still in the owner's library: the card
  // says 2, and so must the order. Counting the raw rows would put it first;
  // counting collection items would put it last.
  const board = await list("Board", "TIERLIST");
  const { id: tier } = await one<{ id: string }>(
    `insert into public.tierlist_tiers (list_id, label, color, position)
     values ($1, 'S', '#ff0000', 0) returning id`,
    [board],
  );
  for (const [position, game] of [9101, 9102, 9301, 9302].entries())
    await client.query(
      `insert into public.tierlist_items (list_id, tier_id, igdb_id, game_slug, position)
       values ($1, $2, $3, $4, $5)`,
      [board, tier, game, `game-${game}`, position],
    );
  const small = await list("Small");
  await items(small, [9204]);
  const smallLater = await list("Small later");
  await items(smallLater, [9205]);
  const empty = await list("Empty");
  for (const [hoursAgo, id] of [
    [5, big],
    [4, board],
    [3, small],
    [2, smallLater],
    [1, empty],
  ] as const)
    await client.query(
      `update public.game_lists
          set updated_at = date_trunc('second', now()) - make_interval(hours => $2)
        where id = $1`,
      [id, hoursAgo],
    );
  const names = new Map([
    [big, "big"],
    [board, "board"],
    [small, "small"],
    [smallLater, "smallLater"],
    [empty, "empty"],
  ]);

  const pageOf = async (
    as: "anon" | "owner",
    options: Partial<Parameters<typeof readListPreviews>[3]>,
  ) => {
    await become(
      as === "anon" ? "anon" : "authenticated",
      as === "anon" ? "" : owner.id,
    );
    const read = await readListPreviews(
      reader,
      owner.id,
      as === "anon" ? null : owner.id,
      { limit: 48, offset: 0, ...options },
    );
    await become("base");
    return {
      ids: read.data.map((preview) => names.get(preview.id) ?? preview.id),
      counts: read.data.map((preview) => preview.count),
      matching: read.matching,
    };
  };
  const smallUpdated = (
    await one<{ updated_at: Date }>(
      "select updated_at from public.game_lists where id = $1",
      [small],
    )
  ).updated_at.toISOString();

  const lists = {
    bySize: await pageOf("owner", { sort: "size" }),
    bySizeAnon: await pageOf("anon", { sort: "size" }),
    bySizePages: [
      await pageOf("owner", { sort: "size", limit: 2, offset: 0 }),
      await pageOf("owner", { sort: "size", limit: 2, offset: 2 }),
      await pageOf("owner", { sort: "size", limit: 2, offset: 4 }),
    ],
    recent: await pageOf("owner", { sort: "recent" }),
    recentBefore: await pageOf("owner", {
      sort: "recent",
      before: smallUpdated,
    }),
  };

  // A run of five public sessions, each with the claims one rule is about.
  // Every picture is the owner's unless said, every claim a minute after the
  // one before, so the order taken is the order written here.
  const stranger = await person("readerstranger");
  const blockedAuthor = await person("readerblocked");
  await client.query(
    "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
    [stranger.id, blockedAuthor.id],
  );
  const { id: journey } = await one<{ id: string }>(
    `insert into public.journeys (profile_id, igdb_id, game_slug, title)
     values ($1, 9401, 'game-9401', 'Run') returning id`,
    [owner.id],
  );
  const session = async (day: number) =>
    (
      await one<{ id: string }>(
        `insert into public.diary_entries
           (profile_id, igdb_id, game_slug, journey_id, played_on, visibility)
         values ($1, 9401, 'game-9401', $2, date '2024-01-01' + $3::int, 'PUBLIC')
         returning id`,
        [owner.id, journey, day],
      )
    ).id;
  const pictureNames = new Map<string, string>();
  const picture = async (
    name: string,
    extra: { author?: string; visibility?: string; deleted?: boolean } = {},
  ) => {
    const author = extra.author ?? owner.id;
    const row = await one<{ id: string; public_id: string }>(
      `insert into public.screenshots
         (profile_id, igdb_id, game_slug, width, height, image_url, visibility, deleted_at)
       values ($1::uuid, 9401, 'game-9401', 1920, 1080,
               'screenshots/' || $1::text || '/' || gen_random_uuid() || '.webp',
               $2::"Visibility", case when $3::boolean then now() end)
       returning id, public_id`,
      [author, extra.visibility ?? "PUBLIC", extra.deleted ?? false],
    );
    pictureNames.set(row.public_id, name);
    return row.id;
  };
  let minute = 0;
  const claim = async (entry: string, screenshot: string) =>
    client.query(
      `insert into public.diary_entry_events (entry_id, profile_id, kind, screenshot_id, at)
       values ($1, $2, 'SHOT', $3, timestamptz '2024-01-01 00:00:00+00' + make_interval(mins => $4))`,
      [entry, owner.id, screenshot, minute++],
    );

  const seen = await session(0);
  const shared = await picture("shared");
  await claim(seen, shared);
  await claim(seen, await picture("private", { visibility: "PRIVATE" }));
  await claim(seen, await picture("followers", { visibility: "FOLLOWERS" }));
  await claim(seen, await picture("deleted", { deleted: true }));
  await claim(seen, await picture("blocked", { author: blockedAuthor.id }));
  const capped = await session(1);
  for (let n = 1; n <= 13; n++) await claim(capped, await picture(`cap${n}`));
  const twice = await session(2);
  const again = await picture("again");
  await claim(twice, again);
  await claim(twice, again);
  const unseen = await session(3);
  await claim(unseen, await picture("onlyPrivate", { visibility: "PRIVATE" }));
  // The picture of the first session claimed once more here, on another
  // session: one moment of each session, and one of the run.
  const more = await session(4);
  await claim(more, shared);
  for (let n = 1; n <= 12; n++) await claim(more, await picture(`more${n}`));
  // A session nobody has claimed anything on.
  const bare = await session(5);
  await client.query(
    `insert into public.content_likes (profile_id, content_type, content_id)
     values ($1, 'diary', $2)`,
    [stranger.id, seen],
  );

  const sessionNames = new Map([
    [seen, "seen"],
    [capped, "capped"],
    [twice, "twice"],
    [unseen, "unseen"],
    [more, "more"],
    [bare, "bare"],
  ]);
  const byName = <T,>(record: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(record).map(([id, value]) => [
        sessionNames.get(id),
        value,
      ]),
    );
  const ids = [...sessionNames.keys()];
  const journeyAs = async (as: "anon" | "stranger" | "owner") => {
    await become(
      as === "anon" ? "anon" : "authenticated",
      as === "anon" ? "" : as === "stranger" ? stranger.id : owner.id,
    );
    const sessions = await readSessionMoments(reader, ids);
    const reactions = await readSessionReactions(reader, ids);
    const run = await readJourneyMoments(reader, journey);
    await become("base");
    return {
      moments: byName(
        Object.fromEntries(
          Object.entries(sessions.moments).map(([id, list]) => [
            id,
            list.map((moment) => pictureNames.get(moment.public_id)),
          ]),
        ),
      ),
      counts: byName(sessions.counts),
      reactions: byName(reactions),
      run: {
        shots: run.shots.map((shot) => pictureNames.get(shot.public_id)),
        total: run.total,
      },
    };
  };
  const journeys = {
    stranger: await journeyAs("stranger"),
    anon: await journeyAs("anon"),
    owner: await journeyAs("owner"),
  };

  console.log(JSON.stringify({ summaries, lists, journeys }));
} finally {
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
}
