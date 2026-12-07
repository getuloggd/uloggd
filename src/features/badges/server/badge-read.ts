import "server-only";
import type { PoolClient } from "pg";
import type {
  BadgeProgress,
  DiscoveryAnswer,
  DiscoveryKind,
  EarnedBadge,
  ProfileBadgesAnswer,
} from "@/features/badges/badge-types";

/**
 * A profile's badges, read as the caller: the table's own policy decides
 * which they may see (the profile's visibility, blocks, suspension, the
 * library's visibility for the played games badges, and what moderation
 * hid). The anniversaries due are written first (`claim_time_badges`),
 * since nothing else happens on the day one comes; for the owner, every
 * family is evaluated again (`claim_my_badges`), which also catches a
 * threshold two concurrent writes crossed without either seeing it. The
 * progress is the caller's own and is only read when the caller is the
 * profile.
 */
export async function readProfileBadges(
  client: PoolClient,
  profileId: string,
  viewerId: string | null,
): Promise<ProfileBadgesAnswer> {
  await client.query(
    viewerId === profileId
      ? "select public.claim_my_badges()"
      : "select public.claim_time_badges($1)",
    viewerId === profileId ? [] : [profileId],
  );
  const [earned, holders, progress] = [
    await client.query<{ slug: string; earned_at: Date; hidden: boolean }>(
      `select slug, earned_at, hidden_at is not null as hidden
         from public.profile_badges
        where profile_id = $1
        order by earned_at desc, slug`,
      [profileId],
    ),
    await client.query<{ slug: string; holders: number }>(
      "select slug, holders from public.badge_holders()",
    ),
    viewerId === profileId
      ? await client.query<{ slug: string; current: string; target: number }>(
          "select slug, current, target from public.badge_progress()",
        )
      : null,
  ];
  return {
    earned: earned.rows.map((row): EarnedBadge => ({
      slug: row.slug,
      earned_at: row.earned_at.toISOString(),
      hidden: row.hidden,
    })),
    holders: Object.fromEntries(
      holders.rows.map((row) => [row.slug, Number(row.holders)]),
    ),
    progress: progress
      ? progress.rows.map((row): BadgeProgress => ({
          slug: row.slug,
          current: Number(row.current),
          target: Number(row.target),
        }))
      : null,
  };
}

/**
 * Something the caller found in the browser (`public.claim_discovery`):
 * recorded once, with its secret badge.
 */
export async function claimDiscovery(
  client: PoolClient,
  kind: DiscoveryKind,
): Promise<DiscoveryAnswer> {
  const { rows } = await client.query<{ added: boolean }>(
    "select public.claim_discovery($1) as added",
    [kind],
  );
  return { kind, new: rows[0].added };
}
