import "../../../scripts/testing/require-test-database";
import pg from "pg";
import type { PoolClient } from "pg";

/**
 * Runs the `@` suggestions' reader against the local test database, inside
 * one transaction that is always rolled back, and prints whom it offered for
 * each term, by the names given below. Run in a child process by
 * `tests/db/people-suggest.test.mts`: the reader carries the `server-only`
 * marker, which needs the react-server condition.
 *
 * The reader gets a client switched to the viewer's role and identity, the
 * way a request's transaction is, so the database's own functions decide who
 * is suspended and who is blocked.
 */

const { suggestPeople } =
  await import("@/features/search/server/people-suggest");

const url = process.env.DIRECT_URL ?? "";
if (!url) {
  console.log(JSON.stringify({ skipped: true }));
  process.exit(0);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
const reader = client as unknown as PoolClient;

/** "base" is the seeding connection again, with nobody's identity left set. */
async function become(role: "authenticated" | "base", id = "") {
  await client.query("reset role");
  if (role !== "base")
    await client.query("set local role uloggd_authenticated");
  await client.query(
    `select set_config('uloggd.profile_id', $1, true), set_config('uloggd.mfa_verified', 'false', true)`,
    [id],
  );
}

// Every name starts with one of two prefixes no real account has, so the
// rows already in the local database never match.
const suffix = Math.random().toString(36).slice(2, 8).padEnd(6, "0");
const P = `sg${suffix}`;
const D = `dq${suffix}`;

/** Each username's label, so the answers read by role rather than name. */
const labels = new Map<string, string>();
async function person(
  label: string,
  username: string,
  fields: { displayName?: string; verified?: boolean } = {},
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
        set username = $2, display_name = $3, verified = $4,
            verified_at = case when $4 then now() end
      where id = $1`,
    [id, username, fields.displayName ?? null, fields.verified ?? false],
  );
  labels.set(username, label);
  return id;
}

try {
  await client.query("begin");
  const viewer = await person("viewer", `vw${suffix}`);

  // Matched by the username prefix P.
  await person("exact", P);
  const followedByUsername = await person("followedByUsername", `${P}zz`);
  const followedByName = await person("followedByName", `fn${suffix}`, {
    displayName: `${P}friend`,
  });
  await person("verified", `${P}vip`, { verified: true });
  for (const name of ["a1", "_u", "m1", "m2", "m3", "m4", "m5", "m6"])
    await person(`stranger${name}`, `${P}${name}`);
  const expired = await person("expiredSuspension", `${P}old`);
  const suspended = await person("suspended", `${P}sus`);
  await person("besideSuspended", `${P}sok`);
  const blocked = await person("blockedByViewer", `${P}blk`);
  const blocker = await person("blockedViewer", `${P}bkr`);
  await person("besideBlocked", `${P}bok`);

  // Matched by the prefix D, by username or by a word of the display name.
  await person("strangerByUsername", `${D}u`);
  await person("strangerByWord", `wd${suffix}`, { displayName: `Mr ${D}son` });
  await person("midWord", `mw${suffix}`, { displayName: `abc${D}` });
  const followedByDisplay = await person("followedByDisplay", `fd${suffix}`, {
    displayName: `${D}Friend`,
  });

  for (const followed of [
    followedByUsername,
    followedByName,
    followedByDisplay,
  ])
    await client.query(
      "insert into public.follows (follower_id, following_id) values ($1, $2)",
      [viewer, followed],
    );
  await client.query(
    "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test suspension')",
    [suspended],
  );
  await client.query(
    `insert into public.profile_moderation_state (profile_id, reason, banned_at, banned_until)
     values ($1, 'test suspension', now() - interval '2 days', now() - interval '1 day')`,
    [expired],
  );
  await client.query(
    "insert into public.blocks (blocker_id, blocked_id) values ($1, $2), ($3, $1)",
    [viewer, blocked, blocker],
  );

  const offered = async (term: string) => {
    await become("authenticated", viewer);
    const people = await suggestPeople(reader, viewer, term);
    await become("base");
    return people.map(
      (one) => labels.get(one.username) ?? `unknown:${one.username}`,
    );
  };
  const answers = {
    prefix: await offered(P),
    upper: await offered(P.toUpperCase()),
    suspension: await offered(`${P}s`),
    expired: await offered(`${P}o`),
    blocks: await offered(`${P}b`),
    underscore: await offered(`${P}_`),
    names: await offered(D),
  };
  console.log(JSON.stringify({ answers }));
} finally {
  await client.query("rollback").catch(() => {});
  await client.end().catch(() => {});
}
