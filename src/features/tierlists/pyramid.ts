import { PYRAMID_ROWS, type TierShape } from "@/features/lists/lists-types";

/**
 * A pyramid's placement, apart from how it is drawn: five rows, the k-th
 * from the top holding k games (`save_tierlist` refuses anything else,
 * migration 0142), and the pool of games not placed yet. A plain module,
 * so the editor, the board and the tests share one set of rules.
 *
 * The owner's model is grids.fun: putting a game into a full row pushes
 * that row's last game down to the start of the row below, which may push
 * its own last one further down, and a game pushed past the bottom row goes
 * back to the start of the pool. Nothing is ever refused and nothing is
 * lost, so a drop always lands where the author let go.
 */

/** Where a game is going: a row by its index from the top, or the pool. */
export type PyramidTarget = number | "pool";

export type PyramidPlacement<T> = { rows: T[][]; pool: T[] };

/** Whether a board is a pyramid; an answer without a shape is rows. */
export function isPyramid(shape: TierShape | null | undefined) {
  return shape === "PYRAMID";
}

/** How many games the row at `index` (0 at the top) holds: one more. */
export function pyramidCapacity(index: number) {
  return index + 1;
}

/**
 * Each tier's capacity on a board of this shape, in the tiers' order: the
 * API's own when it says one (the k-th by position, then id, as the
 * database counts), the row's place otherwise, and null (no limit) on a
 * board of rows.
 */
export function tierCapacities(
  tiers: readonly { capacity?: number | null }[],
  shape: TierShape | null | undefined,
): (number | null)[] {
  return tiers.map((tier, index) =>
    isPyramid(shape) ? (tier.capacity ?? pyramidCapacity(index)) : null,
  );
}

/** The five capacities, 1 to 5. */
export const PYRAMID_CAPACITIES: readonly number[] = Array.from(
  { length: PYRAMID_ROWS },
  (_, index) => pyramidCapacity(index),
);

/**
 * Settles every row to its capacity, from the top down: what a row holds
 * past it goes, in order, to the start of the row below, and what is left
 * past the bottom row to the start of the pool. A row with a null capacity
 * keeps all it is given. Returns new arrays; the input is not touched.
 */
export function settlePyramid<T>(
  placement: { rows: readonly (readonly T[])[]; pool: readonly T[] },
  capacities: readonly (number | null)[],
): PyramidPlacement<T> {
  let carried: T[] = [];
  const rows = placement.rows.map((row, index) => {
    const whole = [...carried, ...row];
    const capacity = capacities[index] ?? null;
    if (capacity === null || whole.length <= capacity) {
      carried = [];
      return whole;
    }
    carried = whole.slice(capacity);
    return whole.slice(0, capacity);
  });
  return { rows, pool: [...carried, ...placement.pool] };
}

/**
 * Puts `game` at `index` of `target`, taking it out of wherever it was, and
 * settles the rows. Into a full row it takes the place it was dropped on,
 * the last place at most (dropped after the last game, it would otherwise
 * be the one pushed down), and that row's last game goes down. Within its
 * own row it only changes places, since taking it out made the room. A
 * row that does not exist moves nothing.
 */
export function placeInPyramid<T>(
  placement: { rows: readonly (readonly T[])[]; pool: readonly T[] },
  game: T,
  target: PyramidTarget,
  index: number,
  capacities: readonly (number | null)[],
): PyramidPlacement<T> {
  if (target !== "pool" && !placement.rows[target])
    return settlePyramid(placement, capacities);
  const rows = placement.rows.map((row) => row.filter((id) => id !== game));
  const pool = placement.pool.filter((id) => id !== game);
  const into = target === "pool" ? pool : rows[target];
  const capacity = target === "pool" ? null : (capacities[target] ?? null);
  into.splice(pyramidDrop(into.length, capacity, index).place, 0, game);
  return settlePyramid({ rows, pool }, capacities);
}

/**
 * Which place a drop at `index` of a row takes, and whether it pushes the
 * row's last game down, as the editor shows it while a game is held over
 * the row. `length` counts the row's games without the one being dragged.
 */
export function pyramidDrop(
  length: number,
  capacity: number | null,
  index: number,
) {
  if (capacity === null)
    return { place: Math.max(0, Math.min(index, length)), pushes: false };
  const full = length >= capacity;
  return {
    place: Math.max(0, Math.min(index, full ? capacity - 1 : length)),
    pushes: full,
  };
}
