import type { SettingsProfile } from "@/features/settings/account-profile";
import type { InfractionEntry } from "@/features/moderation/infractions";
export type AccountProfile = Omit<SettingsProfile, "birth_date">;
export type AccountState = {
  data: {
    suspended: boolean;
    state: {
      banned_at: string;
      banned_until: string | null;
      reason: string | null;
    } | null;
    infractions: number;
    /** Every entry behind `infractions`, newest first. */
    infraction_history: InfractionEntry[];
    /** The handle, for a screen that cannot open the profile to look it up. */
    username: string | null;
  };
};
export type AccountPeople = {
  data: {
    id: string;
    username: string;
    display_name: string | null;
    avatar_url: string | null;
  }[];
  page: { total_items: number };
};
