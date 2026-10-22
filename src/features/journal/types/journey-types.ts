import type { CommunityScope } from "@/components/shared/community-scope-select";

/**
 * What the day editors are handed and hand back.
 *
 * In their own file because the studio writes them and the editors read them,
 * and a type declared inside the component that imports it is a circular
 * import waiting to be written.
 */

import type { Visibility } from "@/features/privacy/visibility";
export type { Visibility };

/**
 * "images" means the entry is stored and only its gallery failed. A save
 * refused because the session would be dated before the game came out
 * carries the release's day, `YYYY-MM-DD`, for the editor to name.
 */
export type SaveOutcome =
  "saved" | "images" | "failed" | { beforeRelease: string };

export type DayPayload = {
  minutes: number | null;
  /** `HH:MM` when the player pinned an hour, empty when the day is enough. */
  time: string;
  note: string;
  marksStart: boolean;
  marksFinish: boolean;
  spoilers: boolean;
  visibility: Visibility;
  commentsScope: CommunityScope;
};
