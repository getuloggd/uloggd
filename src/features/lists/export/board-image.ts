import { tierLabelStep } from "@/features/tierlists/tier-board-classes";
import { readableInk } from "@/features/tierlists/tier-color";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  BINGO_FREE,
  bingoProgress,
  type BoardImageBingoModel,
  type BoardImageModel,
  type BoardImageRowsModel,
} from "./board-image-model";
import {
  IMAGE_COLOR,
  IMAGE_MEASURE,
  igdbCoverAt,
  keepAsTyped,
  layoutBoardImage,
  mixColor,
  tierHex,
  wrapText,
  type BoardImageLayout,
  type Box,
  type TextStyle,
} from "./board-image-layout";

/**
 * A list's picture, drawn in the reader's browser on a 2D canvas and
 * encoded as PNG: the tier list's "Baixar", and the pyramid's and the
 * bingo card's after it.
 *
 * In the browser rather than on the server (docs/architecture/
 * frontend-styling.md, "The board's picture"): it costs the replicas
 * nothing, it can only draw what the page already let this reader see
 * (drafts, followers-only and private lists included, for whoever may read
 * them), and a bingo card carries the reader's own marks. Covers are IGDB's,
 * which answers CORS with `Access-Control-Allow-Origin: *`, so they are
 * fetched with CORS and the canvas is never tainted; the type is the page's
 * own Inter (next/font), waited for before anything is measured, and any
 * character Inter lacks (an emoji in a tier's name, another script) falls
 * back to the system's fonts, as the page's text does.
 */

export type BoardImage = {
  blob: Blob;
  /** The picture's size in points (CSS pixels), at which to show it. */
  width: number;
  height: number;
};

/** The 96px mark the sidebar draws (`Brand`). */
const BRAND_MARK_URL = "/logo-mark.webp";
/** Covers in flight at once. */
const COVER_CONCURRENCY = 6;
/** A cover slower than this is drawn as its tile with the game's initial. */
const COVER_TIMEOUT_MS = 10_000;
/** How long the typeface is waited for before the system's is used. */
const FONT_TIMEOUT_MS = 3_000;

type Picture = ImageBitmap | HTMLImageElement;

function aborted(signal: AbortSignal) {
  return signal.reason instanceof Error
    ? signal.reason
    : new DOMException("The picture was cancelled.", "AbortError");
}

/**
 * The page's Inter, as next/font named it on the root (`--font-inter`, with
 * its metric-matched fallback), loaded at every weight the picture uses, and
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
 * Every address once, a few at a time, into `pictures`. It settles only
 * when every fetch has, cancelled or not, so the caller's cleanup closes
 * and revokes everything they made: settling at the first cancelled one
 * would let a picture still decoding land after it.
 */
async function fetchPictures(
  urls: string[],
  pictures: Map<string, Picture | null>,
  signal: AbortSignal,
  made: string[],
) {
  const unique = [...new Set(urls)];
  let next = 0;
  async function worker() {
    while (next < unique.length) {
      const url = unique[next++];
      pictures.set(url, await fetchPicture(url, signal, made));
    }
  }
  await Promise.allSettled(
    Array.from({ length: Math.min(COVER_CONCURRENCY, unique.length) }, worker),
  );
}

/** A rounded rectangle's path, without `roundRect` (Safari before 16). */
function rounded(context: CanvasRenderingContext2D, box: Box, radius: number) {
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

const inset = (box: Box, by: number): Box => ({
  x: box.x + by,
  y: box.y + by,
  width: box.width - 2 * by,
  height: box.height - 2 * by,
});

type Pen = {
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
function pill(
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
function cover(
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

/** The radius a tile of this width takes: the board's 5px for its 84px. */
const tileRadius = (width: number) => Math.max(5, Math.round(width * 0.045));

/** The name's size and line by its length, as the board's (`tierNameClass`). */
const LABEL_STEPS: readonly { size: number; line: number }[] = [
  { size: 32, line: 32 },
  { size: 26, line: 26 },
  { size: 20, line: 22 },
  { size: 18, line: 21 },
  { size: 16, line: 18 },
];

function drawRows(
  ink: Pen,
  model: BoardImageRowsModel,
  layout: BoardImageLayout,
  covers: (url: string) => Picture | null | undefined,
  lang: UiLang,
) {
  const { context } = ink;
  const t = uiText(lang);
  const radius = tileRadius(layout.tile.width);
  model.tiers.forEach((tier, index) => {
    const row = layout.rows[index];
    if (!row) return;
    const color = tierHex(tier.color);
    const tierInk = readableInk(color);
    // The panel, faintly tinted, opening on the block in the tier's colour.
    context.save();
    rounded(context, row.panel, 12);
    context.fillStyle = mixColor(color, IMAGE_COLOR.panel, 0.08);
    context.fill();
    context.clip();
    context.fillStyle = color;
    context.fillRect(
      row.label.x,
      row.label.y,
      row.label.width,
      row.label.height,
    );
    context.restore();

    // The name over how many games the tier holds.
    const step = LABEL_STEPS[tierLabelStep(tier.label)];
    const name: TextStyle = {
      size: step.size,
      weight: 700,
      tracking: step.size * -0.02,
    };
    const count: TextStyle & { height: number; padX: number } = {
      size: 12,
      weight: 600,
      height: 20,
      padX: 7,
    };
    const gap = 7;
    const room = row.label.height - 24 - count.height - gap;
    const lines = wrapText(
      tier.label,
      row.label.width - 20,
      Math.max(1, Math.floor(room / step.line)),
      name,
      ink.measure,
    );
    const block = lines.length * step.line + gap + count.height;
    let y = row.label.y + (row.label.height - block) / 2;
    const middle = row.label.x + row.label.width / 2;
    for (const line of lines) {
      ink.write(line, middle, y + step.line / 2, name, tierInk, "center");
      y += step.line;
    }
    const held = tier.covers.length;
    const words =
      model.shape === "pyramid"
        ? `${held.toLocaleString(lang)}/${(tier.capacity ?? held).toLocaleString(lang)}`
        : `${held.toLocaleString(lang)} ${held === 1 ? t.gameLower : t.gamesLower}`;
    const pillWidth = ink.measure(words, count) + 2 * count.padX;
    pill(
      ink,
      words,
      middle - pillWidth / 2,
      y + gap + count.height / 2,
      count,
      tierInk === "#ffffff" ? "rgba(0,0,0,0.28)" : "rgba(255,255,255,0.38)",
      tierInk,
    );

    // The games, then a pyramid row's places still empty.
    row.slots.forEach((slot, place) => {
      const game = tier.covers[place];
      if (game) {
        cover(ink, covers(game.url), slot, game.name, radius);
        return;
      }
      context.save();
      rounded(context, inset(slot, 0.75), radius);
      context.fillStyle = "rgba(0,0,0,0.18)";
      context.fill();
      context.setLineDash([6, 5]);
      context.lineWidth = 1.5;
      context.strokeStyle = mixColor(color, IMAGE_COLOR.line, 0.4);
      context.stroke();
      context.restore();
    });

    // The edge over everything, as the board's border.
    rounded(context, inset(row.panel, 0.5), 12);
    context.lineWidth = 1;
    context.strokeStyle = mixColor(color, IMAGE_COLOR.edge, 0.22);
    context.stroke();
  });
}

/** A marked cell: the accent over its cover, and a check in a disc. */
function stamp(context: CanvasRenderingContext2D, box: Box, radius: number) {
  context.save();
  rounded(context, box, radius);
  context.clip();
  context.fillStyle = "rgba(88,101,242,0.38)";
  context.fillRect(box.x, box.y, box.width, box.height);
  context.restore();
  const r = Math.round(box.width * 0.2);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  context.beginPath();
  context.arc(x, y, r, 0, Math.PI * 2);
  context.fillStyle = IMAGE_COLOR.blurple;
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = "rgba(255,255,255,0.9)";
  context.stroke();
  context.beginPath();
  context.moveTo(x - r * 0.42, y + r * 0.02);
  context.lineTo(x - r * 0.1, y + r * 0.34);
  context.lineTo(x + r * 0.45, y - r * 0.3);
  context.lineWidth = r * 0.18;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.strokeStyle = "#ffffff";
  context.stroke();
}

function drawBingo(
  ink: Pen,
  model: BoardImageBingoModel,
  layout: BoardImageLayout,
  covers: (url: string) => Picture | null | undefined,
  brand: Picture | null | undefined,
  lang: UiLang,
) {
  const { context } = ink;
  const radius = tileRadius(layout.tile.width);
  layout.cells.forEach((box, index) => {
    if (index === BINGO_FREE) {
      // The free centre: the mark and the word, on the accent's wash.
      rounded(context, box, radius);
      context.fillStyle = mixColor(
        IMAGE_COLOR.blurple,
        IMAGE_COLOR.panel,
        0.16,
      );
      context.fill();
      rounded(context, inset(box, 0.5), radius);
      context.lineWidth = 1;
      context.strokeStyle = mixColor(
        IMAGE_COLOR.blurple,
        IMAGE_COLOR.edge,
        0.4,
      );
      context.stroke();
      const size = Math.round(box.width * 0.38);
      const mark = {
        x: box.x + (box.width - size) / 2,
        y: box.y + box.height / 2 - size / 2 - 18,
        width: size,
        height: size,
      };
      brandMark(context, brand, mark);
      ink.write(
        tri(lang, "Livre", "Free", "Libre"),
        box.x + box.width / 2,
        mark.y + size + 30,
        { size: 24, weight: 800, tracking: -0.4 },
        IMAGE_COLOR.tonal,
        "center",
      );
      return;
    }
    const game = model.cells[index];
    if (game) cover(ink, covers(game.url), box, game.name, radius);
    else {
      context.save();
      rounded(context, inset(box, 0.75), radius);
      context.fillStyle = IMAGE_COLOR.panel;
      context.fill();
      context.setLineDash([6, 5]);
      context.lineWidth = 1.5;
      context.strokeStyle = IMAGE_COLOR.line;
      context.stroke();
      context.restore();
    }
    if (model.marked[index]) stamp(context, box, radius);
  });
  // The completed lines, in gold around each of their cells.
  for (const index of new Set(model.lines.flat())) {
    const box = layout.cells[index];
    if (!box) continue;
    rounded(context, inset(box, 2), Math.max(2, radius - 2));
    context.lineWidth = 4;
    context.strokeStyle = IMAGE_COLOR.gold;
    context.stroke();
  }
}

/** The uloggd mark in its rounded square, with the sidebar's faint edge. */
function brandMark(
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

/** Who made it: "por Nome @usuario", cut to `width`. */
function byline(
  ink: Pen,
  model: BoardImageModel,
  top: number,
  width: number,
  lang: UiLang,
) {
  const { padX, byline: style } = IMAGE_MEASURE;
  const quiet: TextStyle = { size: style.size, weight: style.weight };
  const strong: TextStyle = { size: style.size, weight: 600 };
  const handle = `@${model.author.username}`;
  const name = model.author.displayName?.trim();
  const by = `${uiText(lang).by} `;
  const middle = top + style.line / 2;
  const parts: [string, TextStyle, string][] =
    name && name !== model.author.username
      ? [
          [by, quiet, IMAGE_COLOR.muted],
          [name, strong, IMAGE_COLOR.fg],
          [` ${handle}`, quiet, IMAGE_COLOR.muted],
        ]
      : [
          [by, quiet, IMAGE_COLOR.muted],
          [handle, strong, IMAGE_COLOR.fg],
        ];
  const total = parts.reduce((sum, [text, s]) => sum + ink.measure(text, s), 0);
  // Too long beside the bingo's count: the handle alone, cut if need be.
  const drawn =
    total <= width
      ? parts
      : ([
          [by, quiet, IMAGE_COLOR.muted],
          [
            wrapText(
              handle,
              width - ink.measure(by, quiet),
              1,
              strong,
              ink.measure,
            )[0] ?? handle,
            strong,
            IMAGE_COLOR.fg,
          ],
        ] as [string, TextStyle, string][]);
  let x = padX;
  for (const [text, s, color] of drawn) {
    ink.write(text, x, middle, s, color);
    x += ink.measure(text, s);
  }
}

/**
 * Draws `model` and encodes it as PNG. Rejects when `signal` aborts (the
 * dialog closed) or the canvas cannot be drawn or encoded; a cover that
 * cannot be fetched is drawn as its tile with the game's initial instead.
 */
export async function renderBoardImage(
  model: BoardImageModel,
  { lang, signal }: { lang: UiLang; signal: AbortSignal },
): Promise<BoardImage> {
  let family = await typeface();
  if (signal.aborted) throw aborted(signal);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("canvas_unavailable");
  // A family the canvas cannot read leaves its 10px default in place.
  context.font = `800 40px ${family}`;
  if (!context.font.includes("40px")) family = "system-ui, sans-serif";
  const ink = pen(context, family);
  const layout = layoutBoardImage(model, ink.measure);
  const { scale } = layout;

  // Covers at the size they are drawn in pixels, and the mark.
  const pixels = layout.tile.width * scale;
  const games =
    model.shape === "bingo"
      ? model.cells.filter(
          (cell, index): cell is NonNullable<typeof cell> =>
            cell != null && index !== BINGO_FREE,
        )
      : model.tiers.flatMap((tier) => tier.covers);
  const made: string[] = [];
  const pictures = new Map<string, Picture | null>();
  const covers = (url: string) => pictures.get(igdbCoverAt(url, pixels));

  try {
    await fetchPictures(
      [...games.map((game) => igdbCoverAt(game.url, pixels)), BRAND_MARK_URL],
      pictures,
      signal,
      made,
    );
    if (signal.aborted) throw aborted(signal);
    const brand = pictures.get(BRAND_MARK_URL);
    canvas.width = Math.max(1, Math.round(layout.width * scale));
    canvas.height = Math.max(1, Math.round(layout.height * scale));
    // Resizing resets the context; the scale and smoothing are set after.
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.fillStyle = IMAGE_COLOR.canvas;
    context.fillRect(0, 0, layout.width, layout.height);

    const { padX, title } = IMAGE_MEASURE;
    const content = layout.width - 2 * padX;
    layout.title.lines.forEach((line, index) =>
      ink.write(
        line,
        padX,
        layout.title.top + index * title.line + title.line / 2,
        title,
        IMAGE_COLOR.fg,
      ),
    );

    // A bingo card says how far the reader is, and BINGO! once a line is
    // complete, at the end of the byline's row.
    let status = 0;
    if (model.shape === "bingo") {
      const middle = layout.byline.top + IMAGE_MEASURE.byline.line / 2;
      const style = { size: 16, weight: 700, height: 30, padX: 12 };
      let right = padX + content;
      if (model.lines.length) {
        const width = pill(
          ink,
          "BINGO!",
          right,
          middle,
          { ...style, weight: 800 },
          IMAGE_COLOR.gold,
          IMAGE_COLOR.black,
          "right",
        );
        right -= width + 8;
        status += width + 8;
      }
      const progress = bingoProgress(model.marked, model.cells);
      status +=
        pill(
          ink,
          `${progress.marked}/${progress.total}`,
          right,
          middle,
          style,
          IMAGE_COLOR.raised,
          IMAGE_COLOR.dim,
          "right",
        ) + 16;
    }
    byline(ink, model, layout.byline.top, content - status, lang);

    if (model.shape === "bingo")
      drawBingo(ink, model, layout, covers, brand, lang);
    else drawRows(ink, model, layout, covers, lang);

    // The foot: the mark and the address.
    const foot = layout.foot.top;
    const size = IMAGE_MEASURE.foot;
    brandMark(context, brand, { x: padX, y: foot, width: size, height: size });
    ink.write(
      "uloggd.com",
      padX + size + 10,
      foot + size / 2,
      { size: 18, weight: 700, tracking: -0.4 },
      IMAGE_COLOR.fg,
    );

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!blob) throw new Error("encode_failed");
    return { blob, width: layout.width, height: layout.height };
  } finally {
    for (const picture of pictures.values())
      if (picture && "close" in picture) picture.close();
    for (const url of made) URL.revokeObjectURL(url);
    // A phone holds the canvas's memory until it is sized away.
    canvas.width = 0;
    canvas.height = 0;
  }
}
