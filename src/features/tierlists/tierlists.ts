import type { TierShape } from "@/features/lists/lists-types";

export type TierlistTier = {
  id: string;
  label: string;
  color: string;
  position: number;
  /**
   * How many games the row holds: k for the k-th row of a pyramid, null on
   * a board of rows. Absent from an answer of the build before migration
   * 0142, which knows no pyramids.
   */
  capacity?: number | null;
};

export type TierlistGame = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
  releaseTimestamp: number | null;
};

export type TierlistItem = TierlistGame & {
  tierId: string;
  position: number;
  /**
   * Placed from the catalogue rather than from an editor's library, so it
   * stays on the board whatever the libraries hold; only in an editor's
   * read (`pool=1`).
   */
  fromCatalog?: boolean;
};

export type TierlistData = {
  /**
   * ROWS, or PYRAMID: five rows, the k-th holding at most k games. Absent
   * from an answer of the build before migration 0142, which means rows.
   */
  tierShape?: TierShape;
  tiers: TierlistTier[];
  items: TierlistItem[];
  /** Owner's library games not placed in any tier, the editor's pool. */
  pool: TierlistGame[];
  /** Distinct games actually shown, after the library filter. */
  rankedCount: number;
};
