import type { LibraryStatus } from "@/features/games/game-status";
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

/**
 * Where a pool game stands in the editor's library, for the pool's filter
 * to hide a shelf (the backlog, what is shelved). Only on the pool's games.
 */
export type TierlistPoolShelf = {
  status: LibraryStatus;
  backlog: boolean;
  wishlist: boolean;
};

export type TierlistGame = {
  igdbId: number;
  slug: string;
  name: string;
  coverUrl: string;
  fallbackUrl: string;
  releaseTimestamp: number | null;
  shelf?: TierlistPoolShelf;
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
  /**
   * The library games the editor took out of this board's pool (0149), so
   * the editor can put them back. Absent from an answer of the build
   * before it, and outside an editor's read.
   */
  hiddenPool?: TierlistGame[];
  /** Distinct games actually shown, after the library filter. */
  rankedCount: number;
  /**
   * How many times the board has been saved (0157), which a save sends back
   * so it is refused when somebody else saved in between. Absent from an
   * answer of the build before it.
   */
  revision?: number;
};
