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

export type ProfileBadgesAnswer = {
  /** Newest first. */
  earned: EarnedBadge[];
  /** How many members hold each badge, by slug. */
  holders: Record<string, number>;
  /** The owner's own progress toward every badge; null for anybody else. */
  progress: BadgeProgress[] | null;
};
