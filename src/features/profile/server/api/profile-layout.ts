import "server-only";
import type { PoolClient } from "pg";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";
import { ApiFailure } from "@/server/api/route";
import { PROFILE_TARGET } from "./profile-read";
import {
  conflictVersion,
  ownerLayoutState,
  publicLayoutState,
  type StoredLayoutRow,
} from "./profile-layout-contract";

/**
 * Profile Studio's reads and writes.
 *
 * Every write goes through a definer function that holds the version check
 * and the rate limit; the owner reads their own row through its policy; a
 * visitor reads only the published document through `profile_layout`, which
 * applies the profile's visibility, blocks and suspension. Nothing here
 * decides who may do what: the database does, as the caller.
 */

/** A conflict as the editor needs it: the message and the version to reload. */
async function withConflictVersion<T>(
  run: () => Promise<T>,
  detail: string,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    const version = conflictVersion(error);
    if (version !== null) throw new ApiFailure("conflict", detail, { version });
    throw error;
  }
}

export async function readOwnLayout(client: PoolClient, profileId: string) {
  const { rows } = await client.query<StoredLayoutRow>(
    `select draft, published, version, published_version, published_at, updated_at
       from public.profile_layouts where profile_id = $1`,
    [profileId],
  );
  return ownerLayoutState(rows[0] ?? null);
}

export async function saveOwnLayout(
  client: PoolClient,
  layout: ProfileLayout,
  version: number,
) {
  const { rows } = await withConflictVersion(
    () =>
      client.query<{ version: number; updated_at: Date }>(
        `select version, updated_at
           from public.save_profile_layout(document => $1::jsonb, expected_version => $2)`,
        [JSON.stringify(layout), version],
      ),
    "The layout changed elsewhere. Reload it before saving.",
  );
  return {
    version: rows[0].version,
    updated_at: rows[0].updated_at.toISOString(),
  };
}

export async function publishOwnLayout(client: PoolClient, version: number) {
  const { rows } = await withConflictVersion(
    () =>
      client.query<{ version: number; published_at: Date }>(
        `select version, published_at
           from public.publish_profile_layout(expected_version => $1)`,
        [version],
      ),
    "The layout changed elsewhere. Reload it before publishing.",
  );
  return {
    version: rows[0].version,
    published_at: rows[0].published_at.toISOString(),
  };
}

export async function resetOwnLayout(client: PoolClient) {
  await client.query("select public.reset_profile_layout()");
}

/**
 * The layout a visitor sees, in one statement: the profile is resolved by
 * name or alias under the reader's own policies, and the published document
 * comes from the definer function that applies the profile's rules.
 */
export async function readPublishedLayout(
  client: PoolClient,
  username: string,
) {
  const { rows } = await client.query<{ id: string; published: unknown }>(
    `with target as (${PROFILE_TARGET})
     select target.id, public.profile_layout(target => target.id) as published
       from target`,
    [username],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No account with that name.");
  return publicLayoutState(rows[0].published);
}
