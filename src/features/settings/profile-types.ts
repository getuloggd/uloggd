/**
 * How long each profile text may be, as the save actually accepts it.
 *
 * Two layers check these on the way in: `PATCH /api/v1/profile` (its WRITABLE
 * table) and `update_profile_settings` in the database. Each is the smaller of
 * the two. The form used to allow 80 characters of display name and 100 of
 * YouTube handle while the route refused anything over 60, so a long name
 * failed every save with a message that said to try again. The handle rules
 * below carry the same numbers as their length, so a pasted handle and a typed
 * one stop at the same place. `tests/unit/features/settings/profile-limits`
 * reads both layers and fails when one of them moves without this.
 */
export const PROFILE_TEXT_LIMITS = {
  display_name: 60,
  pronouns: 30,
  bio: 500,
  thought: 100,
  youtube_username: 60,
  instagram_username: 30,
  twitter_username: 15,
} as const;

export type Profile = {
  username: string;
  display_name: string | null;
  pronouns: string | null;
  bio: string | null;
  drawer: string | null;
  thought: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  // Nullable because it arrives from `own_age_profile()` rather than the
  // profile row, and that function answers nothing for a caller with no row.
  birth_date: string | null;
  youtube_username: string | null;
  instagram_username: string | null;
  twitter_username: string | null;
  /**
   * Read-only here. It arrives through OAuth in Conexões and the form never
   * sends it back; the field exists so the row is visibly a row, not a gap.
   */
  twitch_username: string | null;
  /** Same arrangement as Twitch, proved through Steam's own sign-in. */
  steam_id: string | null;
  steam_username: string | null;
  xbox_gamertag: string | null;
};
