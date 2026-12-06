import {
  BRAND_MARK_URL,
  brandFoot,
  cover,
  inset,
  openPicture,
  pill,
  rounded,
  pictureGround,
  writeRun,
  type DrawnPicture,
} from "@/components/shared/picture/picture-canvas";
import {
  IMAGE_COLOR,
  PICTURE_FOOT,
  igdbCoverAt,
  type PictureFormat,
  type TextStyle,
} from "@/components/shared/picture/picture-layout";
import type { UiLang } from "@/shared/i18n/ui-text";
import {
  AWARD_IMAGE_MEASURE,
  awardBylineParts,
  layoutAwardImage,
  type AwardImageModel,
} from "./award-image-layout";

/**
 * An awards edition's picture for a feed post or a story, drawn from what
 * the page shows this reader (`AwardImageModel`) and encoded as PNG at the
 * format's own pixels.
 */
export async function renderAwardImage(
  model: AwardImageModel,
  {
    format,
    lang,
    signal,
  }: { format: PictureFormat; lang: UiLang; signal: AbortSignal },
): Promise<DrawnPicture> {
  const picture = await openPicture(signal);
  const { context, ink, pictures } = picture;
  const layout = layoutAwardImage(model, format, ink.measure, lang);
  const m = AWARD_IMAGE_MEASURE;
  const { density } = layout;
  const pixels = density.cover;
  try {
    await picture.fetch([
      ...layout.cells.flatMap((_, index) => {
        const game = model.categories[index].game;
        return game ? [igdbCoverAt(game.url, pixels)] : [];
      }),
      BRAND_MARK_URL,
    ]);
    picture.size(layout.width, layout.height);
    pictureGround(ink, layout.width, layout.height);
    const { padX } = layout;

    pill(
      ink,
      layout.kind.text,
      padX,
      layout.kind.middle,
      m.kind,
      model.mode === "PREDICTIONS"
        ? "rgba(88,101,242,0.24)"
        : "rgba(211,181,91,0.18)",
      model.mode === "PREDICTIONS" ? IMAGE_COLOR.tonal : IMAGE_COLOR.gold,
    );
    layout.title.lines.forEach((line, index) =>
      ink.write(
        line,
        padX,
        layout.title.top + index * m.title.line + m.title.line / 2,
        m.title,
        IMAGE_COLOR.fg,
      ),
    );
    const by = awardBylineParts(model.author, lang);
    const quiet: TextStyle = m.byline;
    const strong: TextStyle = { ...m.byline, weight: 700 };
    writeRun(
      ink,
      by.name
        ? [
            [by.by, quiet, IMAGE_COLOR.muted],
            [by.name, strong, IMAGE_COLOR.fg],
            [` ${by.handle}`, quiet, IMAGE_COLOR.muted],
          ]
        : [
            [by.by, quiet, IMAGE_COLOR.muted],
            [by.handle, strong, IMAGE_COLOR.fg],
          ],
      padX,
      layout.byline.top + m.byline.line / 2,
    );

    const radius = Math.max(6, Math.round(density.cover * 0.08));
    layout.cells.forEach((cell, index) => {
      const game = model.categories[index].game;
      if (game) {
        cover(
          ink,
          pictures.get(igdbCoverAt(game.url, pixels)),
          cell.cover,
          game.name,
          radius,
        );
        rounded(context, inset(cell.cover, 0.5), radius);
        context.lineWidth = 1;
        context.strokeStyle = IMAGE_COLOR.line;
        context.stroke();
      } else {
        context.save();
        rounded(context, inset(cell.cover, 0.75), radius);
        context.fillStyle = IMAGE_COLOR.panel;
        context.fill();
        context.setLineDash([6, 5]);
        context.lineWidth = 1.5;
        context.strokeStyle = IMAGE_COLOR.line;
        context.stroke();
        context.restore();
      }
      const place = `${cell.place}`;
      const placeStyle = { ...density.name, weight: 800 };
      ink.write(
        place,
        cell.text.x,
        cell.name.middle,
        placeStyle,
        IMAGE_COLOR.tonal,
      );
      ink.write(
        cell.name.line,
        cell.text.x + ink.measure(place, placeStyle) + 10,
        cell.name.middle,
        density.name,
        IMAGE_COLOR.dim,
      );
      cell.game.lines.forEach((line, row) =>
        ink.write(
          line,
          cell.text.x,
          cell.game.top + row * density.game.line + density.game.line / 2,
          cell.game.none ? { ...density.game, weight: 600 } : density.game,
          cell.game.none ? IMAGE_COLOR.muted : IMAGE_COLOR.fg,
        ),
      );
    });

    if (layout.overflow)
      ink.write(
        layout.overflow.text,
        padX,
        layout.overflow.middle,
        m.overflow,
        IMAGE_COLOR.tonal,
      );

    brandFoot(ink, pictures.get(BRAND_MARK_URL), {
      x: padX,
      top: layout.foot.top,
      size: PICTURE_FOOT,
      text: { size: 30, weight: 800, tracking: -0.6 },
      gap: 18,
      path: model.path,
    });

    const blob = await picture.encode();
    return { blob, width: layout.width, height: layout.height };
  } finally {
    picture.release();
  }
}
