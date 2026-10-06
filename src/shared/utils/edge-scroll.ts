/**
 * How far to scroll the page while something is dragged near its top or
 * bottom edge, for this frame.
 *
 * The lists and the tierlist each had their own: a fixed 150px band and a
 * quadratic ramp, so the page barely moved until the finger was almost off the
 * screen, and on a phone, where the screen is short and the finger rarely gets
 * that far, dragging a game down a long list crawled. Now the band is a share
 * of the screen, the page moves as soon as the pointer enters it, faster the
 * deeper it goes, and faster again the longer it is held there. Speeds are
 * per millisecond, so a slow or fast display scrolls the same distance.
 */
export function edgeScrollDelta({
  y,
  top,
  bottom,
  heldMs,
  elapsedMs,
}: {
  /** The pointer's vertical position in the viewport. */
  y: number;
  /** Where the visible area starts (below a sticky header). */
  top: number;
  /** Where it ends (the viewport's height). */
  bottom: number;
  /** How long the pointer has been in a band, for the acceleration. */
  heldMs: number;
  /** Time since the previous frame. */
  elapsedMs: number;
}) {
  const band = Math.max(96, Math.min(180, (bottom - top) * 0.22));
  let depth = 0;
  let direction = 0;
  if (y < top + band) {
    depth = Math.min(1, (top + band - y) / band);
    direction = -1;
  } else if (y > bottom - band) {
    depth = Math.min(1, (y - (bottom - band)) / band);
    direction = 1;
  }
  if (!direction) return 0;
  // 0.6 px/ms on entering the band, about 3.2 at the edge; up to 1.75 times
  // that after holding for most of a second.
  const speed = (0.6 + 2.6 * depth ** 1.5) * (1 + Math.min(0.75, heldMs / 930));
  const frame = Math.min(Math.max(elapsedMs, 0), 34);
  return direction * Math.max(1, Math.round(speed * frame));
}
