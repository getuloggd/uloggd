import {
  IMAGE_COLOR,
  keepAsTyped,
  type Box,
  type TextStyle,
} from "./picture-layout";

/**
 * The browser half of uloggd's pictures (`picture-layout.ts` is the other):
 * the page's typeface, covers fetched a few at a time, and the pen, the
 * covers and the brand every picture draws with. A list's board
 * (`features/lists/export/board-image.ts`), an awards edition and a year
 * in games are each drawn with these on a 2D canvas in the reader's
 * browser, so a picture can only hold what the page let that reader see.
 *
 * Covers are IGDB's, which answers CORS with
 * `Access-Control-Allow-Origin: *`, or the site's own (the test harness's,
 * the mark), so they are fetched with CORS and the canvas is never tainted.
 */

/** The 96px mark the sidebar draws (`Brand`). */
export const BRAND_MARK_URL = "/logo-mark.webp";
/** The address every picture carries, so each repost names the site. */
export const SITE_HOST = "uloggd.com";
/** Covers in flight at once. */
const COVER_CONCURRENCY = 6;
/** A cover slower than this is drawn as its tile with the game's initial. */
const COVER_TIMEOUT_MS = 10_000;
/** How long the typeface is waited for before the system's is used. */
const FONT_TIMEOUT_MS = 3_000;

export type Picture = ImageBitmap | HTMLImageElement;

/** A drawn picture, encoded. */
export type DrawnPicture = {
  blob: Blob;
  /** The picture's size in points (CSS pixels), at which to show it. */
  width: number;
  height: number;
};

export function aborted(signal: AbortSignal) {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The picture was cancelled.", "AbortError");
}

/**
 * The page's Inter, as next/font named it on the root (`--font-inter`, with
 * its metric-matched fallback), loaded at every weight the pictures use, and
 * then the system's families for what Inter does not have.
 */
async function typeface() {
  const inter =
    getComputedStyle(document.documentElement)
      .getPropertyValue("--font-inter")
      .trim() || "Inter";
  try {
    await Promise.race([
      Promise.all(
        [500, 600, 700, 800].map((weight) =>
          document.fonts.load(`${weight} 20px ${inter}`),
        ),
      ),
      new Promise((resolve) => window.setTimeout(resolve, FONT_TIMEOUT_MS)),
    ]);
  } catch {
    // The system's sans, then: a picture in another face beats none.
  }
  return `${inter}, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"`;
}

/** A picture's pixels, or null when they cannot be read. */
async function decode(blob: Blob, made: string[]): Promise<Picture | null> {
  if (blob.type !== "image/svg+xml" && typeof createImageBitmap === "function")
    try {
      return await createImageBitmap(blob);
    } catch {
      // Through an image element below.
    }
  // An SVG (the test harness's covers), which createImageBitmap refuses.
  // Its address is kept until the picture is drawn.
  const url = URL.createObjectURL(blob);
  made.push(url);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image.naturalWidth > 0 ? image : null;
  } catch {
    return null;
  }
}

/** One picture, fetched with CORS; null when it fails or takes too long. */
async function fetchPicture(
  url: string,
  signal: AbortSignal,
  made: string[],
): Promise<Picture | null> {
  // An abort that came before this fetch never fires its listener again:
  // without this the fetch would run its whole timeout after a cancel.
  if (signal.aborted) throw aborted(signal);
  const own = new AbortController();
  const stop = () => own.abort();
  const timer = window.setTimeout(stop, COVER_TIMEOUT_MS);
  signal.addEventListener("abort", stop, { once: true });
  try {
    const response = await fetch(url, {
      mode: "cors",
      credentials: "omit",
      signal: own.signal,
    });
    if (!response.ok) return null;
    return await decode(await response.blob(), made);
  } catch {
    if (signal.aborted) throw aborted(signal);
    return null;
  } finally {
    window.clearTimeout(timer);
    signal.removeEventListener("abort", stop);
  }
}

/**
 * The canvas a picture is drawn on, its pen in the page's typeface, and what
 * it fetched: `fetch` takes every address once, a few at a time, and
 * `release` closes and revokes all of it and sizes the canvas away, which
 * the caller does in a `finally` whatever happened.
 */
export async function openPicture(signal: AbortSignal) {
  let family = await typeface();
  if (signal.aborted) throw aborted(signal);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas_unavailable");
  // A family the canvas cannot read leaves its 10px default in place.
  context.font = `800 40px ${family}`;
  if (!context.font.includes("40px")) family = "system-ui, sans-serif";
  const made: string[] = [];
  const pictures = new Map<string, Picture | null>();
  return {
    canvas,
    context,
    ink: pen(context, family),
    pictures,
    /**
     * Every address once, a few at a time, into `pictures`. It settles
     * only when every fetch has, cancelled or not, so `release` closes and
     * revokes everything they made: settling at the first cancelled one
     * would let a picture still decoding land after it.
     */
    async fetch(urls: string[]) {
      const unique = [...new Set(urls)];
      let next = 0;
      async function worker() {
        while (next < unique.length) {
          const url = unique[next++];
          pictures.set(url, await fetchPicture(url, signal, made));
        }
      }
      await Promise.allSettled(
        Array.from(
          { length: Math.min(COVER_CONCURRENCY, unique.length) },
          worker,
        ),
      );
      if (signal.aborted) throw aborted(signal);
    },
    /** Sizes the canvas and clears it to the picture's ground. */
    size(width: number, height: number, scale = 1) {
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      // Resizing resets the context; the scale and smoothing are set after.
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = "high";
      context.fillStyle = IMAGE_COLOR.canvas;
      context.fillRect(0, 0, width, height);
    },
    async encode() {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/png"),
      );
      if (!blob) throw new Error("encode_failed");
      return blob;
    },
    release() {
      for (const picture of pictures.values())
        if (picture && "close" in picture) picture.close();
      for (const url of made) URL.revokeObjectURL(url);
      // A phone holds the canvas's memory until it is sized away.
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

/** A rounded rectangle's path, without `roundRect` (Safari before 16). */
export function rounded(
  context: CanvasRenderingContext2D,
  box: Box,
  radius: number,
) {
  const r = Math.min(radius, box.width / 2, box.height / 2);
  const { x, y, width, height } = box;
  context.beginPath();
  context.moveTo(x + r, y);
  context.arcTo(x + width, y, x + width, y + height, r);
  context.arcTo(x + width, y + height, x, y + height, r);
  context.arcTo(x, y + height, x, y, r);
  context.arcTo(x, y, x + width, y, r);
  context.closePath();
}

export const inset = (box: Box, by: number): Box => ({
  x: box.x + by,
  y: box.y + by,
  width: box.width - 2 * by,
  height: box.height - 2 * by,
});

export type Pen = {
  context: CanvasRenderingContext2D;
  family: string;
  set: (style: TextStyle) => void;
  measure: (text: string, style: TextStyle) => number;
  write: (
    text: string,
    x: number,
    middle: number,
    style: TextStyle,
    color: string,
    align?: CanvasTextAlign,
  ) => void;
};

function pen(context: CanvasRenderingContext2D, family: string): Pen {
  const set = (style: TextStyle) => {
    context.font = `${style.weight} ${style.size}px ${family}`;
    if ("letterSpacing" in context)
      context.letterSpacing = `${style.tracking ?? 0}px`;
  };
  return {
    context,
    family,
    set,
    measure(text, style) {
      set(style);
      return context.measureText(keepAsTyped(text)).width;
    },
    write(text, x, middle, style, color, align = "left") {
      set(style);
      context.fillStyle = color;
      context.textAlign = align;
      context.textBaseline = "middle";
      context.fillText(keepAsTyped(text), x, middle);
    },
  };
}

/** A pill: words on a rounded fill, its right or left edge at `x`. */
export function pill(
  ink: Pen,
  text: string,
  x: number,
  middle: number,
  style: TextStyle & { height: number; padX: number },
  fill: string,
  color: string,
  from: "left" | "right" = "left",
) {
  const width = ink.measure(text, style) + 2 * style.padX;
  const left = from === "left" ? x : x - width;
  const box = {
    x: left,
    y: middle - style.height / 2,
    width,
    height: style.height,
  };
  rounded(ink.context, box, style.height / 2);
  ink.context.fillStyle = fill;
  ink.context.fill();
  ink.write(text, left + width / 2, middle, style, color, "center");
  return width;
}

/** A cover, cut to its box as `object-cover` does, or its initial. */
export function cover(
  ink: Pen,
  picture: Picture | null | undefined,
  box: Box,
  name: string,
  radius: number,
) {
  const { context } = ink;
  context.save();
  rounded(context, box, radius);
  context.clip();
  context.fillStyle = IMAGE_COLOR.raised;
  context.fillRect(box.x, box.y, box.width, box.height);
  if (picture) {
    const width = picture.width;
    const height = picture.height;
    const scale = Math.max(box.width / width, box.height / height);
    const drawnWidth = width * scale;
    const drawnHeight = height * scale;
    context.drawImage(
      picture,
      box.x + (box.width - drawnWidth) / 2,
      box.y + (box.height - drawnHeight) / 2,
      drawnWidth,
      drawnHeight,
    );
  } else {
    const initial = Array.from(name.trim())[0]?.toLocaleUpperCase() ?? "?";
    ink.write(
      initial,
      box.x + box.width / 2,
      box.y + box.height / 2,
      { size: Math.round(box.width * 0.36), weight: 700 },
      IMAGE_COLOR.muted,
      "center",
    );
  }
  context.restore();
}

/** The uloggd mark in its rounded square, with the sidebar's faint edge. */
export function brandMark(
  context: CanvasRenderingContext2D,
  picture: Picture | null | undefined,
  box: Box,
) {
  const radius = Math.round(box.width * 0.24);
  context.save();
  rounded(context, box, radius);
  context.clip();
  if (picture) context.drawImage(picture, box.x, box.y, box.width, box.height);
  else {
    context.fillStyle = IMAGE_COLOR.raised;
    context.fillRect(box.x, box.y, box.width, box.height);
  }
  context.restore();
  rounded(context, inset(box, 0.5), radius);
  context.lineWidth = 1;
  context.strokeStyle = "rgba(255,255,255,0.1)";
  context.stroke();
}

/**
 * The foot every picture ends on: the mark, `size` square at `x`, `top`,
 * and uloggd.com beside it, then, when given, the page's own path in the
 * muted colour, so the whole reads as the address to type.
 */
export function brandFoot(
  ink: Pen,
  brand: Picture | null | undefined,
  {
    x,
    top,
    size,
    text,
    gap,
    path,
  }: {
    x: number;
    top: number;
    size: number;
    text: TextStyle;
    gap: number;
    path?: string;
  },
) {
  brandMark(ink.context, brand, { x, y: top, width: size, height: size });
  const left = x + size + gap;
  ink.write(SITE_HOST, left, top + size / 2, text, IMAGE_COLOR.fg);
  if (path)
    ink.write(
      path,
      left + ink.measure(SITE_HOST, text),
      top + size / 2,
      { ...text, weight: 500 },
      IMAGE_COLOR.muted,
    );
}

/**
 * The ground every social picture shares: the canvas colour with the
 * accent's light falling from the top corner, as the site's dark hero.
 */
export function pictureGround(ink: Pen, width: number, height: number) {
  const { context } = ink;
  const glow = context.createRadialGradient(
    width * 0.12,
    0,
    0,
    width * 0.12,
    0,
    width * 0.95,
  );
  glow.addColorStop(0, "rgba(88,101,242,0.30)");
  glow.addColorStop(0.55, "rgba(88,101,242,0.08)");
  glow.addColorStop(1, "rgba(88,101,242,0)");
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);
}

/** A row of words in their own styles and colours, from `x`. */
export function writeRun(
  ink: Pen,
  parts: [string, TextStyle, string][],
  x: number,
  middle: number,
) {
  for (const [text, style, color] of parts) {
    ink.write(text, x, middle, style, color);
    x += ink.measure(text, style);
  }
}
