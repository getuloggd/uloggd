import type { ArcadeOwnerSummary } from "@/features/arcade/contracts";

/**
 * What the developer portal reads, as the API answers it
 * (/api/v1/account/apps). Shared by the server readers and the portal's
 * client components; nothing here touches the database.
 */
export type DeveloperApp = {
  id: string;
  name: string;
  description: string;
  /** A full URL once it has come through the API, or null for initials. */
  icon_url: string | null;
  scopes: string[];
  created_at: string;
  updated_at: string;
  active_keys: number;
  last_used_at: string | null;
  /**
   * Where the app's game stands on Arcade, for the portal's list: null for
   * an app without Arcade. Optional because it was added to an answer that
   * existed before it (an older replica, during a deploy, leaves it out).
   */
  arcade?: ArcadeOwnerSummary | null;
};

export type DeveloperAppKey = {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_at: string;
};

export type DeveloperAppDetail = DeveloperApp & { keys: DeveloperAppKey[] };

/** "Meu aplicativo" is MA; one word gives its first two letters. */
export function appInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return words
    .slice(0, 3)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
}
