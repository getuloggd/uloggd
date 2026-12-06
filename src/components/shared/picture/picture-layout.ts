/**
 * The measures and text rules every picture uloggd draws for people to
 * take away shares: a list's board (`features/lists/export`), an awards
 * edition and a year in games. Pure, with no canvas, so the geometry each
 * picture builds on it is unit-tested; the drawing is `picture-canvas.ts`.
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

export type Box = { x: number; y: number; width: number; height: number };

export type TextStyle = { size: number; weight: number; tracking?: number };

/** A text's width in points, in the drawing's typeface. */
export type Measure = (text: string, style: TextStyle) => number;

/**
 * The two shapes a picture for a social network takes, in pixels: a post
 * in a feed (4:5, the tallest X, Instagram and Reddit show whole) and a
 * story (9:16, a phone's screen). `safeTop` and `safeBottom` are the bands
 * a story's own header and reply bar cover, which nothing that has to be
 * read goes into; a post keeps a margin of the same kind.
 */
export const PICTURE_FORMATS = {
  post: { width: 1080, height: 1350, padX: 72, safeTop: 72, safeBottom: 64 },
  story: {
    width: 1080,
    height: 1920,
    padX: 72,
    safeTop: 250,
    safeBottom: 250,
  },
} as const;

export type PictureFormat = keyof typeof PICTURE_FORMATS;

export const PICTURE_FORMAT_NAMES = Object.keys(
  PICTURE_FORMATS,
) as PictureFormat[];

/** The foot of a social picture: the mark, this many pixels square. */
export const PICTURE_FOOT = 56;

/** A 3:4 cover's height for its width. */
export const coverHeight = (width: number) => Math.round((width * 4) / 3);

/**
 * How many things of `rowHeight` fit, `columns` to a row, `gap` between
 * rows, in `height`: whole rows only, and never more than `count`.
 */
export function fitRows({
  count,
  columns,
  height,
  rowHeight,
  gap,
}: {
  count: number;
  columns: number;
  height: number;
  rowHeight: number;
  gap: number;
}) {
  const room = Math.max(0, Math.floor((height + gap) / (rowHeight + gap)));
  const rows = Math.min(room, Math.ceil(Math.max(0, count) / columns));
  return { rows, shown: Math.min(count, rows * columns) };
}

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

/**
 * A picture's file name: its title in lowercase ASCII words joined by
 * hyphens (accents dropped, so "Minha tierlist de 2026!" is
 * `minha-tierlist-de-2026.png`), at most 80 characters, and `uloggd.png`
 * when nothing of it is left. Phones and chat apps show the name as it is,
 * and some refuse or mangle anything else.
 */
export function pictureFileName(name: string) {
  const base = name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/, "");
  return `${base || "uloggd"}.png`;
}
