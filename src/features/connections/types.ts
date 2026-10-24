export type ConnectionPerson = {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  /**
   * The bio as plain text, for the card that is a link as a whole, or null
   * when it has no words. Absent from a replica on the build before it, and
   * from readers that do not answer it: read a missing one as null.
   */
  bio_text?: string | null;
  avatar_url: string | null;
  verified: boolean;
  /** Resolved per page of results, absent for signed-out visitors. */
  viewer_follows?: boolean;
  follows_viewer?: boolean;
};
