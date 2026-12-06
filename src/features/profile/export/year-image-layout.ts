import {
  coverHeight,
  fitRows,
  PICTURE_FOOT,
  PICTURE_FORMATS,
  wrapText,
  type Box,
  type Measure,
  type PictureFormat,
  type TextStyle,
} from "@/components/shared/picture/picture-layout";

/**
 * Where everything in a year in games' picture goes ("Baixar imagem" on
 * `/u/:username/year/:year`), worked out without a canvas;
 * `year-image.ts` paints it.
 *
 * Header: "Retrospectiva" in a pill, "2026 em jogos" large, and whose year
 * it is. Then the page's headline numbers in cards (games, finished, and
 * the hours when any were logged), the game of the year with its cover and
 * what the page says of it, and the covers of the games finished in the
 * year, as many whole rows as the format holds, the last one saying how
 * many more there are. A short year sits in the middle of the room. The
 * foot is the uloggd mark and the page's address.
 *
 * Every word arrives already written in the page's language and every
 * figure already formatted (the hours by `playtimeHours`), from the same
 * reads the page drew, so the picture says nothing the page did not.
 */

export type YearImageGame = { name: string; url: string };

export type YearImageModel = {
  eyebrow: string;
  title: string;
  person: { displayName: string | null; username: string };
  /** Two or three: the headline numbers, as the page writes them. */
  figures: { label: string; value: string }[];
  topGame: (YearImageGame & { label: string; meta: string }) | null;
  /** Newest first; `total` is every game finished in the year. */
  finished: { label: string; games: YearImageGame[]; total: number } | null;
  /** The page's address without the language. */
  path: string;
};

export const YEAR_IMAGE_MEASURE = {
  eyebrow: { size: 22, weight: 700, height: 46, padX: 20, tracking: 0.2 },
  eyebrowGap: 28,
  title: { size: 84, weight: 800, line: 92, lines: 2, tracking: -2.4 },
  titleGap: 12,
  byline: { size: 28, weight: 500, line: 36 },
  headerGap: 48,
  figure: { height: 168, gap: 16, pad: 28, value: 64, minValue: 36 },
  figureLabel: { size: 24, weight: 600, line: 30 },
  sectionGap: 40,
  label: { size: 22, weight: 700, line: 30, gap: 16, tracking: 0.2 },
  topCover: { post: 120, story: 150 },
  topGap: 32,
  topName: { size: 40, weight: 800, line: 46, lines: 2, tracking: -0.8 },
  topMeta: { size: 26, weight: 500, line: 34 },
  grid: { gap: 16, columns: { post: 7, story: 5 } },
  footGap: 40,
} as const;

export type YearImageTile = { box: Box } & (
  { game: YearImageGame } | { more: number }
);

export type YearImageLayout = {
  width: number;
  height: number;
  padX: number;
  eyebrow: { middle: number };
  title: { lines: string[]; top: number };
  byline: { top: number };
  figures: {
    box: Box;
    value: TextStyle;
    valueMiddle: number;
    labelMiddle: number;
  }[];
  topGame: {
    label: { middle: number };
    cover: Box;
    name: { lines: string[]; top: number };
    meta: { middle: number };
  } | null;
  finished: { label: { middle: number }; tiles: YearImageTile[] } | null;
  foot: { top: number };
};

/**
 * The finished games' tiles: as many whole rows of `columns` as `height`
 * holds, and when the year finished more than are drawn, the last place
 * says "+N" for the rest.
 */
export function fitFinishedTiles({
  games,
  total,
  columns,
  width,
  height,
  gap,
}: {
  games: number;
  total: number;
  columns: number;
  width: number;
  height: number;
  gap: number;
}) {
  const tile = Math.floor((width - (columns - 1) * gap) / columns);
  const fit = fitRows({
    count: games,
    columns,
    height,
    rowHeight: coverHeight(tile),
    gap,
  });
  const all = Math.max(total, games);
  const more = all > fit.shown && fit.shown > 0 ? all - fit.shown + 1 : 0;
  return {
    tile: { width: tile, height: coverHeight(tile) },
    rows: fit.rows,
    games: more ? fit.shown - 1 : fit.shown,
    more,
  };
}

export function layoutYearImage(
  model: YearImageModel,
  format: PictureFormat,
  measure: Measure,
): YearImageLayout {
  const { width, height, padX, safeTop, safeBottom } = PICTURE_FORMATS[format];
  const m = YEAR_IMAGE_MEASURE;
  const content = width - 2 * padX;
  let y = safeTop;
  const eyebrow = { middle: y + m.eyebrow.height / 2 };
  y += m.eyebrow.height + m.eyebrowGap;
  const titleLines = wrapText(
    model.title,
    content,
    m.title.lines,
    m.title,
    measure,
  );
  const titleTop = y;
  y += Math.max(1, titleLines.length) * m.title.line + m.titleGap;
  const bylineTop = y;
  y += m.byline.line + m.headerGap;

  const footTop = height - safeBottom - PICTURE_FOOT;
  const bottom = footTop - m.footGap;
  const bodyTop = y;

  // The body is laid from 0 and moved down once its height is known.
  let b = 0;
  const count = Math.max(1, model.figures.length);
  const cardWidth = (content - (count - 1) * m.figure.gap) / count;
  const figures = model.figures.map((figure, index) => {
    let size: number = m.figure.value;
    const room = cardWidth - 2 * m.figure.pad;
    while (
      size > m.figure.minValue &&
      measure(figure.value, { size, weight: 800 }) > room
    )
      size -= 4;
    const box = {
      x: Math.round(padX + index * (cardWidth + m.figure.gap)),
      y: b,
      width: Math.floor(cardWidth),
      height: m.figure.height,
    };
    return {
      box,
      value: { size, weight: 800, tracking: -size * 0.025 },
      valueMiddle: b + m.figure.pad + m.figure.value / 2 + 4,
      labelMiddle: b + m.figure.height - m.figure.pad - m.figureLabel.line / 2,
    };
  });
  b += m.figure.height;

  let topGame: YearImageLayout["topGame"] = null;
  if (model.topGame) {
    b += m.sectionGap;
    const label = { middle: b + m.label.line / 2 };
    b += m.label.line + m.label.gap;
    const coverWidth = m.topCover[format];
    const cover = {
      x: padX,
      y: b,
      width: coverWidth,
      height: coverHeight(coverWidth),
    };
    const textX = padX + coverWidth + m.topGap;
    const lines = wrapText(
      model.topGame.name,
      width - padX - textX,
      m.topName.lines,
      m.topName,
      measure,
    );
    const block = lines.length * m.topName.line + 8 + m.topMeta.line;
    const top = b + Math.max(0, (cover.height - block) / 2);
    topGame = {
      label,
      cover,
      name: { lines, top },
      meta: {
        middle: top + lines.length * m.topName.line + 8 + m.topMeta.line / 2,
      },
    };
    b += cover.height;
  }

  let finished: YearImageLayout["finished"] = null;
  if (model.finished && model.finished.games.length) {
    const room =
      bottom - bodyTop - b - m.sectionGap - m.label.line - m.label.gap;
    const fit = fitFinishedTiles({
      games: model.finished.games.length,
      total: model.finished.total,
      columns: m.grid.columns[format],
      width: content,
      height: room,
      gap: m.grid.gap,
    });
    if (fit.rows > 0) {
      b += m.sectionGap;
      const label = { middle: b + m.label.line / 2 };
      b += m.label.line + m.label.gap;
      const gridTop = b;
      const place = (index: number): Box => ({
        x:
          padX +
          (index % m.grid.columns[format]) * (fit.tile.width + m.grid.gap),
        y:
          gridTop +
          Math.floor(index / m.grid.columns[format]) *
            (fit.tile.height + m.grid.gap),
        ...fit.tile,
      });
      const tiles: YearImageTile[] = model.finished.games
        .slice(0, fit.games)
        .map((game, index) => ({ box: place(index), game }));
      if (fit.more) tiles.push({ box: place(fit.games), more: fit.more });
      b += fit.rows * fit.tile.height + (fit.rows - 1) * m.grid.gap;
      finished = { label, tiles };
    }
  }

  // A short year sits in the middle of the room.
  const shift = bodyTop + Math.max(0, Math.floor((bottom - bodyTop - b) / 2));
  const down = (box: Box): Box => ({ ...box, y: box.y + shift });
  return {
    width,
    height,
    padX,
    eyebrow,
    title: { lines: titleLines, top: titleTop },
    byline: { top: bylineTop },
    figures: figures.map((figure) => ({
      ...figure,
      box: down(figure.box),
      valueMiddle: figure.valueMiddle + shift,
      labelMiddle: figure.labelMiddle + shift,
    })),
    topGame: topGame && {
      label: { middle: topGame.label.middle + shift },
      cover: down(topGame.cover),
      name: { ...topGame.name, top: topGame.name.top + shift },
      meta: { middle: topGame.meta.middle + shift },
    },
    finished: finished && {
      label: { middle: finished.label.middle + shift },
      tiles: finished.tiles.map((tile) => ({ ...tile, box: down(tile.box) })),
    },
    foot: { top: footTop },
  };
}
