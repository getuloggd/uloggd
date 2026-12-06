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
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  awardModeLabel,
  type AwardAnswer,
  type AwardDocument,
  type AwardGame,
} from "@/features/awards/awards";

/**
 * Where everything in an awards edition's picture goes ("Baixar imagem" on
 * `/awards/:id`), worked out without a canvas; `award-image.ts` paints it.
 *
 * Header: what kind of edition and its year in a pill ("Previsões · 2026",
 * so a prediction is never read as a result), the name on up to two lines,
 * and who made it. Then each category with the game it went to (the
 * winner, or the prediction), its cover beside it, as many as the format
 * holds legibly: one column of large rows while they all fit, two columns,
 * then two columns of small rows, and past that a last line saying how many
 * more categories the page has and where. The foot is the uloggd mark and
 * the page's address.
 */

export type AwardImageCategory = {
  name: string;
  /** The winner or the prediction; null while the category has none. */
  game: { name: string; url: string } | null;
};

export type AwardImageModel = {
  title: string;
  author: { displayName: string | null; username: string };
  year: number;
  mode: AwardDocument["mode"];
  categories: AwardImageCategory[];
  /** The page's address without the language, `/awards/<public id>`. */
  path: string;
};

type Density = {
  columns: number;
  cover: number;
  rowGap: number;
  columnGap: number;
  textGap: number;
  name: TextStyle & { line: number };
  game: TextStyle & { line: number };
};

/** The category grids, roomiest first. */
export const AWARD_DENSITIES: readonly Density[] = [
  {
    columns: 1,
    cover: 120,
    rowGap: 20,
    columnGap: 0,
    textGap: 28,
    name: { size: 24, weight: 600, line: 32 },
    game: { size: 36, weight: 800, line: 42, tracking: -0.6 },
  },
  {
    columns: 2,
    cover: 96,
    rowGap: 24,
    columnGap: 32,
    textGap: 20,
    name: { size: 21, weight: 600, line: 28 },
    game: { size: 28, weight: 700, line: 34, tracking: -0.4 },
  },
  {
    columns: 2,
    cover: 72,
    rowGap: 18,
    columnGap: 32,
    textGap: 18,
    name: { size: 19, weight: 600, line: 24 },
    game: { size: 24, weight: 700, line: 29, tracking: -0.3 },
  },
];

export const AWARD_IMAGE_MEASURE = {
  kind: { size: 22, weight: 700, height: 46, padX: 20, tracking: 0.2 },
  kindGap: 28,
  title: { size: 60, weight: 800, line: 68, lines: 2, tracking: -1.5 },
  titleGap: 14,
  byline: { size: 28, weight: 500, line: 36 },
  headerGap: 48,
  overflow: { size: 24, weight: 600, line: 32 },
  overflowGap: 24,
  footGap: 40,
} as const;

/** The game names wrap to this many lines. */
const GAME_LINES = 2;

/**
 * Which grid shows `count` categories in `height`: the roomiest that holds
 * them all, or the densest one holding what it can above the line that
 * says how many more there are (`overflow`).
 */
export function fitAwardCategories(count: number, height: number) {
  for (const [index, density] of AWARD_DENSITIES.entries()) {
    const fit = fitRows({
      count,
      columns: density.columns,
      height,
      rowHeight: coverHeight(density.cover),
      gap: density.rowGap,
    });
    if (fit.shown === count) return { density: index, ...fit, overflow: 0 };
  }
  const index = AWARD_DENSITIES.length - 1;
  const density = AWARD_DENSITIES[index];
  const { overflow, overflowGap } = AWARD_IMAGE_MEASURE;
  const fit = fitRows({
    count,
    columns: density.columns,
    height: height - overflow.line - overflowGap,
    rowHeight: coverHeight(density.cover),
    gap: density.rowGap,
  });
  return { density: index, ...fit, overflow: count - fit.shown };
}

export type AwardImageCell = {
  /** Its place in the edition, from 1. */
  place: number;
  cover: Box;
  /** Where the words start, and how wide they may run. */
  text: { x: number; width: number };
  name: { line: string; middle: number };
  game: { lines: string[]; top: number; none: boolean };
};

export type AwardImageLayout = {
  width: number;
  height: number;
  padX: number;
  kind: { text: string; middle: number };
  title: { lines: string[]; top: number };
  byline: { top: number };
  density: Density;
  cells: AwardImageCell[];
  overflow: { text: string; middle: number } | null;
  foot: { top: number };
};

/** "+3 categorias em uloggd.com/awards/abc". */
export function awardOverflowText(count: number, path: string, lang: UiLang) {
  const one = count === 1;
  return tri(
    lang,
    `+${count.toLocaleString(lang)} ${one ? "categoria" : "categorias"} em uloggd.com${path}`,
    `+${count.toLocaleString(lang)} more ${one ? "category" : "categories"} at uloggd.com${path}`,
    `+${count.toLocaleString(lang)} ${one ? "categoría" : "categorías"} más en uloggd.com${path}`,
  );
}

/** "Previsões · 2026", "Meus vencedores · 2026". */
export function awardKindText(model: AwardImageModel, lang: UiLang) {
  return `${awardModeLabel(model.mode, lang)} · ${model.year}`;
}

/** What a category with no winner or prediction says instead of a game. */
export function awardNoPickText(mode: AwardDocument["mode"], lang: UiLang) {
  return mode === "PREDICTIONS"
    ? tri(lang, "Sem palpite", "No prediction", "Sin predicción")
    : tri(lang, "Sem vencedor", "No winner", "Sin ganador");
}

export function layoutAwardImage(
  model: AwardImageModel,
  format: PictureFormat,
  measure: Measure,
  lang: UiLang,
): AwardImageLayout {
  const { width, height, padX, safeTop, safeBottom } = PICTURE_FORMATS[format];
  const m = AWARD_IMAGE_MEASURE;
  const content = width - 2 * padX;
  let y = safeTop;
  const kindMiddle = y + m.kind.height / 2;
  y += m.kind.height + m.kindGap;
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
  const fit = fitAwardCategories(model.categories.length, bottom - y);
  const density = AWARD_DENSITIES[fit.density];
  const tile = { width: density.cover, height: coverHeight(density.cover) };
  const columnWidth =
    (content - (density.columns - 1) * density.columnGap) / density.columns;
  const used =
    fit.rows * tile.height +
    Math.max(0, fit.rows - 1) * density.rowGap +
    (fit.overflow ? m.overflowGap + m.overflow.line : 0);
  // A short edition sits in the middle of the room, not under the header.
  const top = y + Math.max(0, Math.floor((bottom - y - used) / 2));
  const none = awardNoPickText(model.mode, lang);
  const cells = model.categories
    .slice(0, fit.shown)
    .map((category, index): AwardImageCell => {
      const column = index % density.columns;
      const row = Math.floor(index / density.columns);
      const x = Math.round(padX + column * (columnWidth + density.columnGap));
      const cellTop = top + row * (tile.height + density.rowGap);
      const textX = x + tile.width + density.textGap;
      const textWidth = Math.floor(columnWidth - tile.width - density.textGap);
      const place = `${index + 1}`;
      const nameWidth =
        textWidth - measure(place, { ...density.name, weight: 800 }) - 10;
      const gameLines = category.game
        ? wrapText(
            category.game.name,
            textWidth,
            GAME_LINES,
            density.game,
            measure,
          )
        : [none];
      const block =
        density.name.line + 4 + gameLines.length * density.game.line;
      const textTop = cellTop + Math.max(0, (tile.height - block) / 2);
      return {
        place: index + 1,
        cover: { x, y: cellTop, ...tile },
        text: { x: textX, width: textWidth },
        name: {
          line:
            wrapText(category.name, nameWidth, 1, density.name, measure)[0] ??
            "",
          middle: textTop + density.name.line / 2,
        },
        game: {
          lines: gameLines,
          top: textTop + density.name.line + 4,
          none: !category.game,
        },
      };
    });
  const lastRowBottom =
    top + fit.rows * tile.height + Math.max(0, fit.rows - 1) * density.rowGap;
  return {
    width,
    height,
    padX,
    kind: { text: awardKindText(model, lang), middle: kindMiddle },
    title: { lines: titleLines, top: titleTop },
    byline: { top: bylineTop },
    density,
    cells,
    overflow: fit.overflow
      ? {
          text: awardOverflowText(fit.overflow, model.path, lang),
          middle: lastRowBottom + m.overflowGap + m.overflow.line / 2,
        }
      : null,
    foot: { top: footTop },
  };
}

/** "por Nome @usuario", or "por @usuario" when the name is the handle. */
export function awardBylineParts(
  author: AwardImageModel["author"],
  lang: UiLang,
) {
  const name = author.displayName?.trim();
  const handle = `@${author.username}`;
  return {
    by: `${uiText(lang).by} `,
    name: name && name !== author.username ? name : null,
    handle,
  };
}

/**
 * The edition as the page shows it to this reader: every category in its
 * order, each with its winner or prediction where the page draws one (a
 * game the eligible pool no longer has is hidden on the page, so here too).
 */
export function awardImageModel(
  doc: Pick<AwardDocument, "name" | "year" | "mode" | "categories">,
  games: AwardGame[],
  author: AwardAnswer["author"],
  publicId: string,
): AwardImageModel {
  const byId = new Map(games.map((game) => [game.id, game]));
  return {
    title: doc.name,
    author: { displayName: author.display_name, username: author.username },
    year: doc.year,
    mode: doc.mode,
    path: `/awards/${publicId}`,
    categories: doc.categories.map((category) => {
      const game =
        category.winner !== null && category.nominees.includes(category.winner)
          ? byId.get(category.winner)
          : undefined;
      return {
        name: category.name,
        game: game ? { name: game.name, url: game.coverUrl } : null,
      };
    }),
  };
}
