import { tierLabelStep } from "@/features/tierlists/tier-board-classes";
import { readableInk } from "@/features/tierlists/tier-color";
import {
  BRAND_MARK_URL,
  brandFoot,
  brandMark,
  cover,
  inset,
  openPicture,
  pill,
  rounded,
  type DrawnPicture,
  type Pen,
  type Picture,
} from "@/components/shared/picture/picture-canvas";
import {
  IMAGE_COLOR,
  igdbCoverAt,
  wrapText,
  type Box,
  type TextStyle,
} from "@/components/shared/picture/picture-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  BINGO_FREE,
  bingoProgress,
  type BoardImageBingoModel,
  type BoardImageModel,
  type BoardImageRowsModel,
} from "./board-image-model";
import {
  IMAGE_MEASURE,
  layoutBoardImage,
  mixColor,
  tierHex,
  type BoardImageLayout,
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

export type BoardImage = DrawnPicture;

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
  const picture = await openPicture(signal);
  const { ink, pictures } = picture;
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
  const covers = (url: string) => pictures.get(igdbCoverAt(url, pixels));

  try {
    await picture.fetch([
      ...games.map((game) => igdbCoverAt(game.url, pixels)),
      BRAND_MARK_URL,
    ]);
    const brand = pictures.get(BRAND_MARK_URL);
    picture.size(layout.width, layout.height, scale);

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
    brandFoot(ink, brand, {
      x: padX,
      top: layout.foot.top,
      size: IMAGE_MEASURE.foot,
      text: { size: 18, weight: 700, tracking: -0.4 },
      gap: 10,
    });

    const blob = await picture.encode();
    return { blob, width: layout.width, height: layout.height };
  } finally {
    picture.release();
  }
}
