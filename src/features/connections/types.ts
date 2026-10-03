export type ConnectionPerson = {
  id: string;
  username: string;
  display_name: string | null;
  bio: string | null;
  avatar_url: string | null;
  verified: boolean;
  /** Resolved per page of results, absent for signed-out visitors. */
  viewer_follows?: boolean;
  follows_viewer?: boolean;
};
