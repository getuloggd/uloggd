import {
  BRAND_MARK_URL,
  brandFoot,
  cover,
  inset,
  openPicture,
  pictureGround,
  pill,
  rounded,
  writeRun,
  type DrawnPicture,
} from "@/components/shared/picture/picture-canvas";
import {
  IMAGE_COLOR,
  PICTURE_FOOT,
  igdbCoverAt,
  wrapText,
  type PictureFormat,
  type TextStyle,
} from "@/components/shared/picture/picture-layout";
import {
  YEAR_IMAGE_MEASURE,
  layoutYearImage,
  type YearImageModel,
} from "./year-image-layout";

/**
 * A year in games' picture for a feed post or a story, drawn from what the
 * year's page shows this reader (`YearImageModel`) and encoded as PNG at
 * the format's own pixels.
 */
export async function renderYearImage(
  model: YearImageModel,
  { format, signal }: { format: PictureFormat; signal: AbortSignal },
): Promise<DrawnPicture> {
  const picture = await openPicture(signal);
  const { context, ink, pictures } = picture;
  const layout = layoutYearImage(model, format, ink.measure);
  const m = YEAR_IMAGE_MEASURE;
  const { padX } = layout;
  const topPixels = layout.topGame?.cover.width ?? 0;
  const tilePixels = layout.finished?.tiles[0]?.box.width ?? 0;
  try {
    await picture.fetch([
      ...(model.topGame && layout.topGame
        ? [igdbCoverAt(model.topGame.url, topPixels)]
        : []),
      ...(layout.finished?.tiles ?? []).flatMap((tile) =>
        "game" in tile ? [igdbCoverAt(tile.game.url, tilePixels)] : [],
      ),
      BRAND_MARK_URL,
    ]);
    picture.size(layout.width, layout.height);
    pictureGround(ink, layout.width, layout.height);

    pill(
      ink,
      model.eyebrow,
      padX,
      layout.eyebrow.middle,
      m.eyebrow,
      "rgba(88,101,242,0.24)",
      IMAGE_COLOR.tonal,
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
    const name = model.person.displayName?.trim();
    const handle = `@${model.person.username}`;
    const strong: TextStyle = { ...m.byline, weight: 700 };
    writeRun(
      ink,
      name && name !== model.person.username
        ? [
            [name, strong, IMAGE_COLOR.fg],
            [` ${handle}`, m.byline, IMAGE_COLOR.muted],
          ]
        : [[handle, strong, IMAGE_COLOR.fg]],
      padX,
      layout.byline.top + m.byline.line / 2,
    );

    layout.figures.forEach((figure, index) => {
      const words = model.figures[index];
      rounded(context, figure.box, 20);
      context.fillStyle = IMAGE_COLOR.panel;
      context.fill();
      rounded(context, inset(figure.box, 0.5), 20);
      context.lineWidth = 1;
      context.strokeStyle = IMAGE_COLOR.line;
      context.stroke();
      const x = figure.box.x + m.figure.pad;
      const room = figure.box.width - 2 * m.figure.pad;
      ink.write(
        words.value,
        x,
        figure.valueMiddle,
        figure.value,
        IMAGE_COLOR.fg,
      );
      ink.write(
        wrapText(words.label, room, 1, m.figureLabel, ink.measure)[0] ?? "",
        x,
        figure.labelMiddle,
        m.figureLabel,
        IMAGE_COLOR.muted,
      );
    });

    const radius = (width: number) => Math.max(6, Math.round(width * 0.07));
    if (model.topGame && layout.topGame) {
      const top = layout.topGame;
      ink.write(
        model.topGame.label,
        padX,
        top.label.middle,
        m.label,
        IMAGE_COLOR.tonal,
      );
      cover(
        ink,
        pictures.get(igdbCoverAt(model.topGame.url, topPixels)),
        top.cover,
        model.topGame.name,
        radius(top.cover.width),
      );
      rounded(context, inset(top.cover, 1), radius(top.cover.width));
      context.lineWidth = 2;
      context.strokeStyle = IMAGE_COLOR.gold;
      context.stroke();
      const textX = top.cover.x + top.cover.width + m.topGap;
      top.name.lines.forEach((line, index) =>
        ink.write(
          line,
          textX,
          top.name.top + index * m.topName.line + m.topName.line / 2,
          m.topName,
          IMAGE_COLOR.fg,
        ),
      );
      if (model.topGame.meta)
        ink.write(
          wrapText(
            model.topGame.meta,
            layout.width - padX - textX,
            1,
            m.topMeta,
            ink.measure,
          )[0] ?? "",
          textX,
          top.meta.middle,
          m.topMeta,
          IMAGE_COLOR.dim,
        );
    }

    if (model.finished && layout.finished) {
      ink.write(
        model.finished.label,
        padX,
        layout.finished.label.middle,
        m.label,
        IMAGE_COLOR.tonal,
      );
      for (const tile of layout.finished.tiles) {
        const r = radius(tile.box.width);
        if ("game" in tile) {
          cover(
            ink,
            pictures.get(igdbCoverAt(tile.game.url, tilePixels)),
            tile.box,
            tile.game.name,
            r,
          );
          rounded(context, inset(tile.box, 0.5), r);
          context.lineWidth = 1;
          context.strokeStyle = IMAGE_COLOR.line;
          context.stroke();
        } else {
          rounded(context, tile.box, r);
          context.fillStyle = "rgba(88,101,242,0.18)";
          context.fill();
          rounded(context, inset(tile.box, 0.5), r);
          context.lineWidth = 1;
          context.strokeStyle = "rgba(88,101,242,0.45)";
          context.stroke();
          ink.write(
            `+${tile.more}`,
            tile.box.x + tile.box.width / 2,
            tile.box.y + tile.box.height / 2,
            { size: Math.round(tile.box.width * 0.26), weight: 800 },
            IMAGE_COLOR.tonal,
            "center",
          );
        }
      }
    }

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
