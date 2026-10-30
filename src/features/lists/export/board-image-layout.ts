import {
  BINGO_CELLS,
  BINGO_SIDE,
  type BoardImageModel,
  type BoardImageTier,
} from "./board-image-model";

/**
 * Where everything in a list's downloaded picture goes, worked out without a
 * canvas: sizes, positions, the title's lines, the export scale. The drawing
 * (`board-image.ts`) only paints what this places, and the unit tests hold
 * the geometry here.
 *
 * Every measure is in the picture's points; the canvas is drawn at `scale`
 * pixels to the point. The picture is 1200 points wide whatever the kind, so
 * the three read alike side by side in a chat: a header (the list's name,
 * bold, on up to two lines, and who made it), the board, and at the foot the
 * uloggd mark and uloggd.com.
 */

/**
 * The share cards' dark palette (`OG_COLOR` in `server/seo/og-card.tsx`, the
 * dark theme's tokens), so a picture looks the same whoever downloads it and
 * whatever theme they read in: it is sent to other people, into chats with
 * themes of their own. A unit test holds the shared values to the cards'.
 */
export const IMAGE_COLOR = {
  /** --console-black: the ink on a light fill. */
  black: "#0b0a0d",
  /** --console-canvas: the picture's ground, as the cards'. */
  canvas: "#0f0e11",
  /** --console-panel: what a row is tinted from. */
  panel: "#17151b",
  /** --console-raised: a cover's plate. */
  raised: "#1c1a20",
  fg: "#f4f2f6",
  dim: "#aaa5af",
  muted: "#8f8a94",
  blurple: "#5865f2",
  tonal: "#cfd2ff",
  gold: "#d3b55b",
  /** --shell-line-strong */
  line: "rgba(255,255,255,0.11)",
  /** --surface-border: the edge a row's colour is mixed into, as the board's. */
  edge: "rgba(255,255,255,0.07)",
} as const;

/** The measures every picture shares, in points. */
export const IMAGE_MEASURE = {
  width: 1200,
  padX: 48,
  padTop: 48,
  padBottom: 40,
  title: { size: 40, weight: 800, line: 48, lines: 2, tracking: -1 },
  byline: { size: 20, weight: 500, line: 28, gap: 8 },
  /** Between the header and the board, and the board and the foot. */
  boardGap: 32,
  footGap: 32,
  /** The foot's row: the mark, 32 points square, and uloggd.com. */
  foot: 32,
} as const;

/**
 * A tier list's rows, as the board draws them at 1024px and up (a label
 * block, then covers in 3:4 wrapping, the row tinted with its colour), a
 * little larger: ten covers to a line.
 */
export const ROWS_MEASURE = {
  label: 134,
  pad: 8,
  gap: 6,
  rowGap: 8,
  tile: 90,
} as const;

/**
 * A pyramid's rows: the same label block, and covers sized so the widest row
 * fits (144 points for five), each row centred so the rows stand as a
 * triangle.
 */
export const PYRAMID_MEASURE = {
  label: 134,
  pad: 10,
  gap: 8,
  rowGap: 10,
  maxTile: 144,
} as const;

/** A bingo card: five by five cells of 3:4, centred. */
export const BINGO_MEASURE = { tile: 192, gap: 8 } as const;

/**
 * The largest canvas iOS Safari draws is about 16.7 million pixels; past it
 * the canvas stays blank. A picture is drawn at twice its points, as a
 * phone's screen would show it, unless that is more than 16 million pixels;
 * then at the scale that is exactly that, so a board of a thousand games
 * still comes out, a little softer.
 */
export const IMAGE_MAX_PIXELS = 16e6;

export function exportScale(width: number, height: number) {
  return Math.min(2, Math.sqrt(IMAGE_MAX_PIXELS / (width * height)));
}

export type Box = { x: number; y: number; width: number; height: number };

export type TextStyle = { size: number; weight: number; tracking?: number };

/** A text's width in points, in the drawing's typeface. */
export type Measure = (text: string, style: TextStyle) => number;

export type TierRowLayout = {
  /** The row's tinted panel. */
  panel: Box;
  /** The block in the tier's colour, at the panel's start. */
  label: Box;
  /**
   * Every place in the row: its covers in order, then, in a pyramid, the
   * places still empty.
   */
  slots: Box[];
};

export type BoardImageLayout = {
  width: number;
  height: number;
  scale: number;
  title: { lines: string[]; top: number };
  byline: { top: number };
  /** A cover's size on this board. */
  tile: { width: number; height: number };
  /** Tier lists and pyramids. */
  rows: TierRowLayout[];
  /** A bingo card's 25 cells, row by row. */
  cells: Box[];
  foot: { top: number };
};

/** A 3:4 cover's height for its width. */
const tall = (width: number) => Math.round((width * 4) / 3);

/**
 * `text` on at most `maxLines` lines of `width`, broken between words, and
 * inside a word too long for a line. What does not fit ends the last line
 * with an ellipsis.
 */
export function wrapText(
  text: string,
  width: number,
  maxLines: number,
  style: TextStyle,
  measure: Measure,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  const fits = (candidate: string) => measure(candidate, style) <= width;
  for (const word of words) {
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line) lines.push(line);
    line = "";
    // A word wider than the line is cut where the line ends.
    let rest = word;
    while (Array.from(rest).length > 1 && !fits(rest)) {
      const characters = Array.from(rest);
      let take = characters.length - 1;
      while (take > 1 && !fits(characters.slice(0, take).join(""))) take--;
      lines.push(characters.slice(0, take).join(""));
      rest = characters.slice(take).join("");
    }
    line = rest;
  }
  if (line) lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  const cut = Array.from(`${kept[maxLines - 1]} ${lines[maxLines]}`);
  while (cut.length && !fits(`${cut.join("").trimEnd()}…`)) cut.pop();
  kept[maxLines - 1] = `${cut.join("").trimEnd()}…`;
  return kept;
}

function rowsBoard(
  tiers: BoardImageTier[],
  left: number,
  top: number,
  width: number,
) {
  const { label, pad, gap, rowGap, tile } = ROWS_MEASURE;
  const height = tall(tile);
  const perLine = Math.max(
    1,
    Math.floor((width - label - 2 * pad + gap) / (tile + gap)),
  );
  const rows: TierRowLayout[] = [];
  let y = top;
  for (const tier of tiers) {
    const count = tier.covers.length;
    const lines = Math.max(1, Math.ceil(count / perLine));
    const panel = {
      x: left,
      y,
      width,
      height: 2 * pad + lines * height + (lines - 1) * gap,
    };
    rows.push({
      panel,
      label: { x: left, y, width: label, height: panel.height },
      slots: Array.from({ length: count }, (_, index) => ({
        x: left + label + pad + (index % perLine) * (tile + gap),
        y: y + pad + Math.floor(index / perLine) * (height + gap),
        width: tile,
        height,
      })),
    });
    y += panel.height + rowGap;
  }
  return {
    rows,
    tile: { width: tile, height },
    height: rows.length ? y - rowGap - top : 0,
  };
}

/** How many places a pyramid row draws: its capacity, or its games if more. */
export function pyramidPlaces(tier: { capacity?: number; covers: unknown[] }) {
  return Math.max(tier.capacity ?? 0, tier.covers.length, 1);
}

function pyramidBoard(
  tiers: BoardImageTier[],
  left: number,
  top: number,
  width: number,
) {
  const { label, pad, gap, rowGap, maxTile } = PYRAMID_MEASURE;
  const widest = Math.max(1, ...tiers.map(pyramidPlaces));
  // The widest row fills the board at most; 3:4 in whole points.
  const room = Math.floor(
    (width - label - 2 * pad - (widest - 1) * gap) / widest,
  );
  const tile = Math.max(24, Math.min(maxTile, room - (room % 3)));
  const height = tall(tile);
  const rows: TierRowLayout[] = [];
  let y = top;
  for (const tier of tiers) {
    const places = pyramidPlaces(tier);
    const rowWidth = label + 2 * pad + places * tile + (places - 1) * gap;
    const x = left + Math.round((width - rowWidth) / 2);
    const panel = { x, y, width: rowWidth, height: 2 * pad + height };
    rows.push({
      panel,
      label: { x, y, width: label, height: panel.height },
      slots: Array.from({ length: places }, (_, index) => ({
        x: x + label + pad + index * (tile + gap),
        y: y + pad,
        width: tile,
        height,
      })),
    });
    y += panel.height + rowGap;
  }
  return {
    rows,
    tile: { width: tile, height },
    height: rows.length ? y - rowGap - top : 0,
  };
}

function bingoBoard(left: number, top: number, width: number) {
  const { tile, gap } = BINGO_MEASURE;
  const height = tall(tile);
  const grid = BINGO_SIDE * tile + (BINGO_SIDE - 1) * gap;
  const x = left + Math.round((width - grid) / 2);
  const cells = Array.from({ length: BINGO_CELLS }, (_, index) => ({
    x: x + (index % BINGO_SIDE) * (tile + gap),
    y: top + Math.floor(index / BINGO_SIDE) * (height + gap),
    width: tile,
    height,
  }));
  return {
    cells,
    tile: { width: tile, height },
    height: BINGO_SIDE * height + (BINGO_SIDE - 1) * gap,
  };
}

/** The whole picture's geometry for `model`, its text measured by `measure`. */
export function layoutBoardImage(
  model: BoardImageModel,
  measure: Measure,
): BoardImageLayout {
  const { width, padX, padTop, padBottom, title, byline } = IMAGE_MEASURE;
  const content = width - 2 * padX;
  const titleLines = wrapText(
    model.title,
    content,
    title.lines,
    title,
    measure,
  );
  let y = padTop;
  const titleTop = y;
  y += Math.max(1, titleLines.length) * title.line + byline.gap;
  const bylineTop = y;
  y += byline.line + IMAGE_MEASURE.boardGap;
  const board =
    model.shape === "bingo"
      ? { rows: [], ...bingoBoard(padX, y, content) }
      : {
          cells: [],
          ...(model.shape === "pyramid"
            ? pyramidBoard(model.tiers, padX, y, content)
            : rowsBoard(model.tiers, padX, y, content)),
        };
  y += board.height + IMAGE_MEASURE.footGap;
  const footTop = y;
  y += IMAGE_MEASURE.foot + padBottom;
  return {
    width,
    height: y,
    scale: exportScale(width, y),
    title: { lines: titleLines, top: titleTop },
    byline: { top: bylineTop },
    tile: board.tile,
    rows: board.rows,
    cells: board.cells,
    foot: { top: footTop },
  };
}

/**
 * An IGDB cover at the size it is drawn: `t_cover_small` (90x128) up to 128
 * pixels wide, `t_cover_big` (264x374) up to 264, `t_cover_big_2x` beyond,
 * as the share cards ask (`igdbImageSize` and `coverSize` in
 * `server/seo/og-image-source.ts`, which is server-only). A board of a
 * thousand games drawn near 1x then fetches the small covers, a few
 * kilobytes each. Any other address is returned as it is.
 */
export function igdbCoverAt(url: string, pixels: number) {
  const size =
    pixels <= 128
      ? "t_cover_small"
      : pixels <= 264
        ? "t_cover_big"
        : "t_cover_big_2x";
  return url.replace(
    /^(https:\/\/images\.igdb\.com\/igdb\/image\/upload\/)t_[a-z0-9_]+\//,
    `$1${size}/`,
  );
}

/**
 * Text as it was typed. Inter's contextual alternates turn an x between two
 * digits into a multiplication sign (`@33x0caa0b` drawn as 33×0caa0b), and
 * a canvas cannot switch them off as the site's CSS does (`calt` 0 in
 * base.css): a zero-width non-joiner on each side of such an x keeps the
 * alternate from matching and draws nothing.
 */
export function keepAsTyped(text: string) {
  return text.replace(/(\d)x(?=\d)/g, "$1\u200Cx\u200C");
}

type Rgba = [number, number, number, number];

/** `#rgb`, `#rrggbb` or `rgba(r,g,b,a)`; null for anything else. */
export function parseColor(color: string): Rgba | null {
  const value = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex) {
    const full =
      hex.length === 3
        ? hex
            .split("")
            .map((digit) => digit + digit)
            .join("")
        : hex;
    const number = parseInt(full, 16);
    return [(number >> 16) & 255, (number >> 8) & 255, number & 255, 1];
  }
  const rgba =
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(
      value,
    );
  if (rgba)
    return [
      Number(rgba[1]),
      Number(rgba[2]),
      Number(rgba[3]),
      rgba[4] === undefined ? 1 : Number(rgba[4]),
    ];
  return null;
}

/**
 * CSS's `color-mix(in srgb, a weight, b)`, which the board's rows use
 * (8% of the tier's colour into the panel, 22% into the edge): the two
 * mixed with their alphas premultiplied, as CSS does.
 */
export function mixColor(a: string, b: string, weight: number) {
  const [ar, ag, ab, aa] = parseColor(a) ?? [0, 0, 0, 0];
  const [br, bg, bb, ba] = parseColor(b) ?? [0, 0, 0, 0];
  const alpha = aa * weight + ba * (1 - weight);
  if (alpha <= 0) return "rgba(0,0,0,0)";
  const channel = (x: number, y: number) =>
    Math.round((x * aa * weight + y * ba * (1 - weight)) / alpha);
  const round = Math.round(alpha * 1000) / 1000;
  return `rgba(${channel(ar, br)},${channel(ag, bg)},${channel(ab, bb)},${round})`;
}

/**
 * A tier's colour as the picture draws it: the author's `#rrggbb`, or the
 * accent for anything else, as the share cards do.
 */
export function tierHex(color: string) {
  const value = color.trim();
  return /^#[0-9a-f]{6}$/i.test(value) ? value : IMAGE_COLOR.blurple;
}
