import type { ProfileComment } from "@/features/comments/comment-types";
import type { MineralHolding } from "@/features/wallet/minerals";
export type ProfileSocial = {
  data: {
    recent_mutual: boolean;
    block_state: { viewer_blocked: boolean; blocked_by_target: boolean };
    comments: ProfileComment[];
    viewer_wallet: MineralHolding[];
  };
};
