/**
 * The Xbox link as the account's owner sees it, from
 * `GET /api/v1/account/connections/xbox`. Serializable: the settings page
 * reads it on the server and hands it to the client.
 *
 * No token is part of it, ever: those stay sealed in the database.
 */
export type XboxConnection = {
  /** The stable id of the Xbox account. */
  xuid: string;
  /** As Xbox named it at the last sync; its owner can change it. */
  gamertag: string;
  gamerpic_url: string | null;
  /** `reconnect`: Microsoft stopped accepting the grant, so syncing needs a new sign-in. */
  status: "connected" | "reconnect";
  linked_at: string;
  synced_at: string;
};

/** What a sync did, beside the link as it now stands. */
export type XboxSyncOutcome =
  | "synced"
  /** Synced less than a minute ago; Microsoft was not asked again. */
  | "recent"
  | "reconnect"
  | "unavailable"
  | "refused"
  | "failed";

/** The minimum time between two syncs of one account. */
export const XBOX_SYNC_INTERVAL_MS = 60_000;

/**
 * The words the callback sends back in `?xbox=`, read by the settings page.
 * `refused` is Xbox declining the account (no Xbox profile, a child account
 * without permission, a region without Xbox).
 */
export type XboxConnectResult =
  | "connected"
  | "cancelled"
  | "taken"
  | "unavailable"
  | "refused"
  | "account_changed"
  | "failed";
