import "../../../scripts/testing/require-test-database";
import pg from "pg";
import type { PoolClient } from "pg";

/**
 * Runs the search's viewer filter reader (`readViewerGameSets`) against the
 * local test database as each kind of reader, inside one transaction that is
 * always rolled back, and prints what it answered as one JSON line. Run in a
 * child process by `tests/db/viewer-game-sets.test.mts`, because the reader
 * carries the `server-only` marker, which needs the react-server condition.
 *
 * The reader gets the probe's client switched to the role and identity a
 * request's transaction has, so RLS is the one deciding, as in production.
 */

const { readViewerGameSets } =
  await import("@/features/library/server/api/viewer-game-sets");

const url = process.env.DIRECT_URL ?? "";
if (!url) {
  console.log(JSON.stringify({ skipped: true }));
  process.exit(0);
}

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

async function person(role = "USER") {
  const {
    rows: [{ id }],
  } = await client.query<{ id: string }>(
    `insert into uloggd_auth."user" (id, name, email, email_verified)
     values (gen_random_uuid(), '', 'test-' || gen_random_uuid() || '@uloggd.invalid', true)
     returning id`,
  );
  await client.query(
    `update public.profiles set role = $2, library_visibility = 'PUBLIC'
      where id = $1`,
    [id, role],
  );
  return id;
}

async function shelve(
  profile: string,
  rows: [number, string, boolean, boolean, boolean][],
) {
  for (const [game, status, playing, backlog, wishlist] of rows)
    await client.query(
      `insert into public.user_games
         (profile_id, igdb_id, game_slug, status, playing, backlog, wishlist)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [profile, game, `game-${game}`, status, playing, backlog, wishlist],
    );
}

async function ignore(profile: string, games: number[]) {
  for (const game of games)
    await client.query(
      `insert into public.ignored_games (profile_id, igdb_id, game_slug)
       values ($1, $2, $3)`,
      [profile, game, `game-${game}`],
    );
}

async function setsAs(role: "anon" | "authenticated", id = "") {
  await become(role, id);
  const sets = await readViewerGameSets(reader);
  await become("base");
  return sets;
}

/** How many of the owner's library rows this reader may read directly. */
async function directlyReadable(id: string, owner: string) {
  await become("authenticated", id);
  const {
    rows: [{ count }],
  } = await client.query<{ count: number }>(
    "select count(*)::int as count from public.user_games where profile_id = $1",
    [owner],
  );
  await become("base");
  return count;
}

try {
  await client.query("begin");
  const owner = await person();
  const stranger = await person();
  const follower = await person();
  const moderator = await person("MODERATOR");
  const newcomer = await person();

  // Inserted out of order, so the answer's order is the statement's. One row
  // per rule the shelves apply: COMPLETED is played, played again included;
  // paused, dropped and in progress are not; a WISHLIST status without the
  // flag and the flag over a BACKLOG status are both wished for; a BACKLOG
  // status with nothing else is in the library and nowhere else.
  await shelve(owner, [
    // igdb_id, status, playing, backlog, wishlist
    [9806, "BACKLOG", false, false, false],
    [9801, "COMPLETED", false, false, false],
    [9805, "WISHLIST", false, false, false],
    [9802, "COMPLETED", true, false, false],
    [9803, "ON_HOLD", false, false, false],
    [9804, "DROPPED", true, false, false],
    [9807, "BACKLOG", false, true, true],
    [9808, "PLAYING", true, false, false],
  ]);
  await ignore(owner, [9902, 9901]);
  await shelve(stranger, [[9811, "COMPLETED", false, false, false]]);
  await ignore(stranger, [9911]);
  await client.query(
    "insert into public.follows (follower_id, following_id) values ($1, $2)",
    [follower, owner],
  );

  const answers: Record<string, unknown> = {
    owner: await setsAs("authenticated", owner),
    stranger: await setsAs("authenticated", stranger),
    strangerReadsOwner: await directlyReadable(stranger, owner),
    moderator: await setsAs("authenticated", moderator),
    newcomer: await setsAs("authenticated", newcomer),
    anon: await setsAs("anon"),
  };

  // A library for followers only, read by the follower who may see it.
  await client.query(
    "update public.profiles set library_visibility = 'FOLLOWERS' where id = $1",
    [owner],
  );
  answers.follower = await setsAs("authenticated", follower);
  answers.followerReadsOwner = await directlyReadable(follower, owner);

  // A block in either direction hides the other's library, never one's own.
  await client.query(
    "insert into public.blocks (blocker_id, blocked_id) values ($1, $2)",
    [owner, stranger],
  );
  answers.ownerBlocking = await setsAs("authenticated", owner);
  answers.strangerBlocked = await setsAs("authenticated", stranger);

  // A suspension hides an account's content from everybody else; its own
  // shelves stay its own to filter by.
  await client.query(
    `insert into public.profile_moderation_state (profile_id, banned_until, reason, moderated_by)
     values ($1, now() + interval '7 days', 'test suspension', $2)`,
    [owner, moderator],
  );
  answers.ownerSuspended = await setsAs("authenticated", owner);
  answers.moderatorOfSuspended = await setsAs("authenticated", moderator);

  console.log(JSON.stringify(answers));
} finally {
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
}
