/**
 * `GET /api/v1/profiles/{username}/badges`: what a profile earned, as the
 * reader may see it, and for its owner the progress toward every badge.
 */

export type EarnedBadge = {
  slug: string;
  /** ISO time the badge was earned. */
  earned_at: string;
  /** Hidden by moderation: only its owner and the moderators read it. */
  hidden: boolean;
};

export type BadgeProgress = {
  slug: string;
  /** In the badge's unit: a count, minutes, or days as a member. */
  current: number;
  target: number;
};

/**
 * What can be found in the browser for a secret badge
 * (`POST /api/v1/profile/discoveries`, migration 0166): a page that does
 * not exist, the Konami code, the branding page.
 */
export const DISCOVERY_KINDS = ["not_found", "konami", "branding"] as const;
export type DiscoveryKind = (typeof DISCOVERY_KINDS)[number];

/** The secret badge each discovery awards. */
export const DISCOVERY_BADGES: Record<DiscoveryKind, string> = {
  not_found: "secret-lost",
  konami: "secret-konami",
  branding: "secret-brand",
};

export type DiscoveryAnswer = {
  kind: DiscoveryKind;
  /** True the first time it is found, false after. */
  new: boolean;
};

export type ProfileBadgesAnswer = {
  /** Newest first. */
  earned: EarnedBadge[];
  /** How many members hold each badge, by slug. */
  holders: Record<string, number>;
  /** The owner's own progress toward every badge; null for anybody else. */
  progress: BadgeProgress[] | null;
};
