import type { Profile } from "./profile-types";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
export type SettingsProfile = Profile & {
  custom_cover_scope: "OWN" | "EVERYONE";
  /** Read by `GET /profile` beside the rest; set from Privacidade and the library. */
  library_visibility: Visibility;
  profile_comment_scope: CommentScope;
  content_comment_scope: CommentScope;
  profile_visibility: "EVERYONE" | "FOLLOWERS";
  is_private: boolean;
  twitch_live_visible: boolean;
  steam_playing_visible: boolean;
  xbox_playing_visible: boolean;
  /** Since 0161: the mission streak on the profile and in the ranking. */
  mission_streak_visible?: boolean;
  username_changed_at: string | null;
};
