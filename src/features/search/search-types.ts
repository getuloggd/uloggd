import type { SocialEntry } from "@/features/activity/types";
import type { ConnectionPerson } from "@/features/connections/types";
import type { ProfileLevel } from "@/features/profile/profile-level";
import type { ListPreview } from "@/features/lists/lists-types";
export type ReviewSearch = { data: SocialEntry[]; total: number };
export type ListSearch = { data: ListPreview[]; total: number };
export type PeopleSearch = {
  data: ConnectionPerson[];
  total: number;
  levels: (ProfileLevel & { profile_id: string })[];
  shared: { profile_id: string; shared_games: number }[];
};
