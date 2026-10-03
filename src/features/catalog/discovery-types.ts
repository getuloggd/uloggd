import type { FriendPlaying } from "@/features/connections/friends-playing";
import type { TasteNeighbour } from "@/features/connections/taste-neighbours-order";
import type { ProfileLevel } from "@/features/profile/profile-level";
export type DiscoveryPeople = {
  data: {
    friends: FriendPlaying[];
    neighbours: TasteNeighbour[];
    levels: (ProfileLevel & { profile_id: string })[];
  };
};
