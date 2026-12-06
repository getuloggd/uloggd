import "../../../scripts/testing/require-test-database";
import pg from "pg";
import type { PoolClient } from "pg";

/**
 * Runs the game page's "Quem você segue" reader (`readGameFriends`) against
 * the local test database as each kind of reader, inside one transaction
 * that is always rolled back, and prints what it answered as one JSON line.
 * Run in a child process by `tests/db/game-friends.test.mts`, because the
 * reader carries the `server-only` marker, which needs the react-server
 * condition.
 *
 * The reader gets the probe's client switched to the role and identity a
 * request's transaction has, so RLS is the one deciding, as in production.
 */

const { readGameFriends } =
  await import("@/features/games/server/game-friends");

const url = process.env.DIRECT_URL ?? "";
if (!url) {
  console.log(JSON.stringify({ skipped: true }));
  process.exit(0);
}

const GAME = 9851;
const OTHER_GAME = 9852;

const client = new pg.Client({ connectionString: url });
await client.connect();
const reader = client as unknown as PoolClient;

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

/** An account with a username, its library readable as `library` says. */
async function person(
  username: string,
  library: "PUBLIC" | "FOLLOWERS" | "PRIVATE" = "PUBLIC",
  role = "USER",
) {
  const {
    rows: [{ id }],
  } = await client.query<{ id: string }>(
    `insert into uloggd_auth."user" (id, name, email, email_verified)
     values (gen_random_uuid(), '', 'test-' || gen_random_uuid() || '@uloggd.invalid', true)
     returning id`,
  );
  await client.query(
    `update public.profiles
        set username = $2, role = $3, library_visibility = $4::public."Visibility"
      where id = $1`,
    [id, `${username}${id.slice(0, 6)}`, role, library],
  );
  return id;
}

async function shelve(
  profile: string,
  game: number,
  fields: {
    status?: string;
    playing?: boolean;
    quick_rating?: number | null;
    updated?: string;
  } = {},
) {
  await client.query(
    `insert into public.user_games
       (profile_id, igdb_id, game_slug, status, playing, quick_rating, updated_at)
     values ($1, $2, $3, $4, $5, $6, now() - $7::interval)`,
    [
      profile,
      game,
      `game-${game}`,
      fields.status ?? "BACKLOG",
      fields.playing ?? false,
      fields.quick_rating ?? null,
      fields.updated ?? "0 minutes",
    ],
  );
}

async function review(
  profile: string,
  game: number,
  visibility: "PUBLIC" | "FOLLOWERS" | "PRIVATE",
  rating: number | null,
  ago = "0 minutes",
) {
  const {
    rows: [{ public_id }],
  } = await client.query<{ public_id: string }>(
    `insert into public.reviews
       (profile_id, igdb_id, game_slug, content, visibility, rating, rating_mode, created_at)
     values ($1, $2, $3, 'words', $4::public."Visibility", $5, 'score_100', now() - $6::interval)
     returning public_id`,
    [profile, game, `game-${game}`, visibility, rating, ago],
  );
  return public_id;
}

async function follow(follower: string, following: string) {
  await client.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2)",
    [follower, following],
  );
}

type Answer = {
  total: number;
  people: {
    username: string;
    shelf: string | null;
    inLibrary: boolean;
    review: string | null;
    quickRating: number | null;
  }[];
};

async function friendsAs(
  role: "anon" | "authenticated",
  id = "",
  limit?: number,
): Promise<Answer> {
  await become(role, id);
  const answer = await readGameFriends(reader, GAME, limit);
  await become("base");
  return {
    total: answer.total,
    people: answer.people.map((person) => ({
      // The probe's own label, without the random suffix that keeps
      // usernames unique between runs.
      username: person.username.replace(/[0-9a-f-]{6}$/, ""),
      shelf: person.shelf,
      inLibrary: person.inLibrary,
      review: person.review?.publicId ?? null,
      quickRating: person.quickRating,
    })),
  };
}

try {
  await client.query("begin");
  const viewer = await person("viewer");
  const moderator = await person("moderator", "PUBLIC", "MODERATOR");
  // Followed, each with one rule that decides what of theirs shows.
  const open = await person("open");
  const followersOnly = await person("fans", "FOLLOWERS");
  const closed = await person("closed", "PRIVATE");
  const closedSilent = await person("silent", "PRIVATE");
  const blocking = await person("blocking");
  const blocked = await person("blocked");
  const suspended = await person("suspended");
  const elsewhere = await person("elsewhere");
  // Not followed: a public library is not a reason to be listed.
  const stranger = await person("stranger");

  await shelve(open, GAME, {
    status: "COMPLETED",
    quick_rating: 80,
    updated: "3 hours",
  });
  await shelve(followersOnly, GAME, { playing: true, updated: "2 hours" });
  const fansReview = await review(
    followersOnly,
    GAME,
    "FOLLOWERS",
    90,
    "1 hour",
  );
  await shelve(closed, GAME, { status: "COMPLETED" });
  const closedReview = await review(closed, GAME, "PUBLIC", 70, "4 hours");
  await shelve(closedSilent, GAME, { status: "COMPLETED" });
  await review(closedSilent, GAME, "PRIVATE", 60);
  await shelve(blocking, GAME, { status: "COMPLETED" });
  await review(blocking, GAME, "PUBLIC", 50);
  await shelve(blocked, GAME, { status: "COMPLETED" });
  await review(blocked, GAME, "PUBLIC", 50);
  await shelve(suspended, GAME, { status: "COMPLETED" });
  await review(suspended, GAME, "PUBLIC", 40);
  await shelve(elsewhere, OTHER_GAME, { status: "COMPLETED" });
  await shelve(stranger, GAME, { status: "COMPLETED" });
  await review(stranger, GAME, "PUBLIC", 30);
  // An older review of the open account's: the newest one is the one named.
  await review(open, GAME, "PUBLIC", 10, "2 days");
  const openReview = await review(open, GAME, "PUBLIC", 85, "5 hours");

  for (const followed of [
    open,
    followersOnly,
    closed,
    closedSilent,
    blocking,
    blocked,
    suspended,
    elsewhere,
  ])
    await follow(viewer, followed);
  await follow(moderator, suspended);

  // Written straight into the table, so the follows stay: the block function
  // removes them, and the reader must not lean on that.
  await client.query(
    "insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $4)",
    [blocking, viewer, viewer, blocked],
  );
  await client.query(
    `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
     values ($1, now() + interval '7 days', 'test suspension', $2)`,
    [suspended, moderator],
  );

  // The precondition that makes the suspension rule the reader's own: the
  // library policy alone would hand the viewer the suspended account's row.
  await become("authenticated", viewer);
  const {
    rows: [{ count: suspendedLibraryRows }],
  } = await client.query<{ count: number }>(
    "select count(*)::int as count from public.user_games where profile_id = $1 and igdb_id = $2",
    [suspended, GAME],
  );
  await become("base");

  console.log(
    JSON.stringify({
      reviews: { open: openReview, fans: fansReview, closed: closedReview },
      suspendedLibraryRows,
      viewer: await friendsAs("authenticated", viewer),
      viewerFirstTwo: await friendsAs("authenticated", viewer, 2),
      stranger: await friendsAs("authenticated", stranger),
      anon: await friendsAs("anon"),
      moderator: await friendsAs("authenticated", moderator),
    }),
  );
} finally {
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
}
