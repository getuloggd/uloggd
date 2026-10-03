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
};
