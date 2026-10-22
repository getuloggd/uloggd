import type { SocialEntry } from "@/features/activity/types";
import type { ConnectionPerson } from "@/features/connections/types";
import type { ListPreview } from "@/features/lists/lists-types";
export type ReviewSearch = { data: SocialEntry[]; total: number };
export type ListSearch = { data: ListPreview[]; total: number };
export type PeopleSearch = {
  data: ConnectionPerson[];
  total: number;
  shared: { profile_id: string; shared_games: number }[];
};
