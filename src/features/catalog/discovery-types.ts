import type { FriendPlaying } from "@/features/connections/friends-playing";
import type { TasteNeighbour } from "@/features/connections/taste-neighbours-order";
export type DiscoveryPeople = {
  data: {
    friends: FriendPlaying[];
    neighbours: TasteNeighbour[];
  };
};
