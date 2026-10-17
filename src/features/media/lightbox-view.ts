/**
 * Where the viewer's picture sits: how far it is enlarged and how far it is
 * moved from the middle of the stage, in CSS pixels. The picture is laid out
 * to fit the stage (`object-contain`), so a scale of 1 is the whole picture
 * and nothing can be moved.
 *
 * Plain functions, so the maths that keeps the point under the pointer still
 * while zooming, and the picture's edges inside the stage while panning, can
 * be tested without a browser.
 */
export type LightboxView = { scale: number; x: number; y: number };

/** The stage and the picture fitted inside it, at a scale of 1. */
export type LightboxBounds = {
  width: number;
  height: number;
  contentWidth: number;
  contentHeight: number;
};

/** A point on the stage, measured from its middle. */
export type StagePoint = { x: number; y: number };

export const FIT_VIEW: LightboxView = { scale: 1, x: 0, y: 0 };

/** Four times is enough to read a small menu in a 1080p capture. */
export const MAX_ZOOM = 4;

/** One press of + or -, or one step of the zoom buttons. */
export const ZOOM_STEP = 1.5;

/** A click or a tap on the picture goes this far in, at that point. */
export const CLICK_ZOOM = 2.5;

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** The size a picture takes when fitted inside the stage, as object-contain draws it. */
export function fittedSize(
  stage: { width: number; height: number },
  natural: { width: number; height: number } | null,
) {
  if (!natural || natural.width <= 0 || natural.height <= 0)
    return { width: stage.width, height: stage.height };
  const fit = Math.min(
    stage.width / natural.width,
    stage.height / natural.height,
  );
  return { width: natural.width * fit, height: natural.height * fit };
}

/**
 * Keeps the enlarged picture covering the stage: it can be moved until its
 * edge meets the stage's edge, never past it, and not at all along a side
 * where it is still narrower than the stage.
 */
export function clampView(
  view: LightboxView,
  bounds: LightboxBounds,
): LightboxView {
  const scale = clamp(view.scale, 1, MAX_ZOOM);
  if (scale === 1) return FIT_VIEW;
  const maxX = Math.max(0, (bounds.contentWidth * scale - bounds.width) / 2);
  const maxY = Math.max(0, (bounds.contentHeight * scale - bounds.height) / 2);
  return {
    scale,
    x: clamp(view.x, -maxX, maxX),
    y: clamp(view.y, -maxY, maxY),
  };
}

/**
 * Zooms to `scale` keeping what is under `anchor` (where the pointer is, or
 * the middle) under it. `from` is where the anchor's part of the picture was
 * when the gesture began, for a pinch whose fingers also move.
 */
export function zoomAt(
  view: LightboxView,
  scale: number,
  anchor: StagePoint,
  bounds: LightboxBounds,
  from: StagePoint = anchor,
): LightboxView {
  const next = clamp(scale, 1, MAX_ZOOM);
  // The picture's own point under `from`, before this zoom.
  const pictureX = (from.x - view.x) / view.scale;
  const pictureY = (from.y - view.y) / view.scale;
  return clampView(
    {
      scale: next,
      x: anchor.x - next * pictureX,
      y: anchor.y - next * pictureY,
    },
    bounds,
  );
}

/** Moves the enlarged picture by a drag or a scroll, inside its limits. */
export function panBy(
  view: LightboxView,
  dx: number,
  dy: number,
  bounds: LightboxBounds,
): LightboxView {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, bounds);
}

/** One step in (+) or out (-) about the middle of the stage. */
export function stepZoom(
  view: LightboxView,
  direction: 1 | -1,
  bounds: LightboxBounds,
): LightboxView {
  const scale = direction > 0 ? view.scale * ZOOM_STEP : view.scale / ZOOM_STEP;
  // Close enough to the whole picture is the whole picture, so - always
  // lands back on it rather than a hair above.
  return zoomAt(view, scale < 1.05 ? 1 : scale, { x: 0, y: 0 }, bounds);
}
