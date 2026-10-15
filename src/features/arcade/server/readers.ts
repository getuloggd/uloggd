import "server-only";
import type { PoolClient } from "pg";
import type {
  AppPage,
  ArcadeOwnerView,
  DevOverride,
  DirectoryItem,
  Eligibility,
  FramePolicy,
  Grant,
  LaunchKind,
  PlayerResponse,
} from "@/features/arcade/contracts";

/**
 * Arcade's reads, as the pages and routes ask them.
 *
 * Each is one definer function (`arcade-contract.md` section 2), run on the
 * caller's own connection: the database decides what the caller may see, and
 * these only name the call and the shape it answers. The writes are in
 * `arcade-calls.ts`.
 */

async function value<T>(
  client: PoolClient,
  sql: string,
  values: unknown[] = [],
): Promise<T> {
  const { rows } = await client.query<{ value: T }>(sql, values);
  return rows[0]?.value as T;
}

/** What stands between the caller and publishing on Arcade. */
export function readEligibility(client: PoolClient) {
  return value<Eligibility>(
    client,
    "select public.arcade_eligibility() as value",
  );
}

/**
 * The owner's whole view of one Arcade app, or null when the developer app
 * has not been put on Arcade. The function refuses an app that is not the
 * caller's.
 *
 * "Not on Arcade" may come back as a null or as `app_not_found`; the
 * savepoint keeps the transaction usable either way, so a caller can read
 * the view after a write in the same transaction and still get null.
 */
export async function readOwnerView(client: PoolClient, appId: string) {
  await client.query("savepoint arcade_owner_view");
  try {
    const view = await value<ArcadeOwnerView | null>(
      client,
      "select public.arcade_owner_view(target_app => $1::uuid) as value",
      [appId],
    );
    await client.query("release savepoint arcade_owner_view");
    return view ?? null;
  } catch (error) {
    const code =
      (error as { code?: string; cause?: { code?: string } })?.code ??
      (error as { cause?: { code?: string } })?.cause?.code;
    if (code !== "P0002") throw error;
    await client.query("rollback to savepoint arcade_owner_view");
    return null;
  }
}

/**
 * The app's development URL as its owner sees it, or null when none was
 * set. The function refuses anyone but the owner (`not_owner`), an app that
 * is not on Arcade (`app_not_found`) and a session that still owes its
 * second factor (`mfa_required`): a development URL is often a public
 * tunnel to the owner's own machine, so a password alone must not read it.
 */
export async function readDevOverride(client: PoolClient, appId: string) {
  return (
    (await value<DevOverride | null>(
      client,
      "select public.arcade_dev_override(target_app => $1::uuid) as value",
      [appId],
    )) ?? null
  );
}

export type DirectoryPage = { data: DirectoryItem[]; next: string | null };

/** The listed games, newest approval first, by name when searched. */
export async function readDirectory(
  client: PoolClient,
  asked: { search: string | null; cursor: string | null; limit: number },
): Promise<DirectoryPage> {
  const page = await value<DirectoryPage | null>(
    client,
    `select public.arcade_directory(search => $1::text,
       after_cursor => $2::text, page_size => $3::integer) as value`,
    [asked.search, asked.cursor, asked.limit],
  );
  return { data: page?.data ?? [], next: page?.next ?? null };
}

/** A game's store page, from its approved listing only; null when not listed. */
export async function readAppPage(client: PoolClient, slug: string) {
  return (
    (await value<AppPage | null>(
      client,
      "select public.arcade_app_page(target_slug => $1::text) as value",
      [slug],
    )) ?? null
  );
}

/** The caller's games and what each was allowed, for Settings. */
export async function readGrants(client: PoolClient) {
  const answer = await value<{ data: Grant[] } | null>(
    client,
    "select public.arcade_grants() as value",
  );
  return answer?.data ?? [];
}

/**
 * The origin a player document may frame, or nulls when the caller may not
 * open it: the proxy pins whatever this says, and `frame-src 'none'` when
 * there is nothing.
 */
export async function readFramePolicy(
  client: PoolClient,
  kind: LaunchKind,
  target: string,
): Promise<FramePolicy> {
  const { rows } = await client.query<{
    origin: string;
    app_id: string;
    release_id: string;
  }>(
    `select origin, app_id, release_id
       from public.arcade_frame_policy(policy_kind => $1::text, target => $2::text)`,
    [kind, target],
  );
  const row = rows[0];
  return row
    ? { origin: row.origin, app_id: row.app_id, release_id: row.release_id }
    : { origin: null, app_id: null, release_id: null };
}

export type PlayState = {
  state: "ok" | "closed";
  close_code: 4003 | 4010 | null;
  scopes: string[];
  app_id: string;
  slug: string | null;
};

export type ConsentContext = {
  game_name: string;
  controller_name: string;
  controller_country: string;
  mode: "live" | "test";
};

/**
 * What the consent text names for the caller's own play: the game, who is
 * responsible for it, and whether it is an owner's test.
 */
export function readConsentContext(client: PoolClient, instanceId: string) {
  return value<ConsentContext | null>(
    client,
    "select public.arcade_consent_context(instance => $1::uuid) as value",
    [instanceId],
  );
}

/** The player as the game sees them: the pairwise id and the nickname. */
export function readPlayer(client: PoolClient, instanceId: string) {
  return value<PlayerResponse>(
    client,
    "select public.read_arcade_player(instance => $1::uuid) as value",
    [instanceId],
  );
}

/**
 * The role of the caller's own play (`player`, `reviewer` or `owner`), or
 * null for anyone else's: the row's policy shows a player only their own.
 */
export async function readPlayRole(client: PoolClient, instanceId: string) {
  const { rows } = await client.query<{ role: PlayRole }>(
    "select role from public.arcade_plays where id = $1::uuid",
    [instanceId],
  );
  return rows[0]?.role ?? null;
}

export type PlayRole = "player" | "reviewer" | "owner";

/**
 * The caller's plays of a game that may still be running and remembered:
 * not ended, and written in the last 15 minutes (a remembered play outlives
 * its last database write by 12 at most).
 */
export async function readOpenPlays(client: PoolClient, appId: string) {
  const { rows } = await client.query<{ id: string }>(
    `select id from public.arcade_plays
      where app_id = $1::uuid and ended_at is null
        and last_seen_at > now() - interval '15 minutes'`,
    [appId],
  );
  return rows.map((row) => row.id);
}
