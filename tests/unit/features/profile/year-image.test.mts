import assert from "node:assert/strict";
import test from "node:test";
import {
  PICTURE_FOOT,
  PICTURE_FORMATS,
  type Box,
  type Measure,
  type PictureFormat,
} from "@/components/shared/picture/picture-layout";
import {
  fitFinishedTiles,
  layoutYearImage,
  type YearImageModel,
} from "@/features/profile/export/year-image-layout";

/**
 * A year in games' picture (`features/profile/export`): the finished
 * shelf's whole rows and its "+N", the headline numbers' cards, and that
 * nothing leaves the picture or a story's safe bands.
 */

const measure: Measure = (text, style) =>
  Array.from(text).length * style.size * 0.55;

const game = (n: number) => ({
  name: `Game ${n}`,
  url: `https://images.igdb.com/igdb/image/upload/t_cover_big/co${n}.jpg`,
});

const model = (finished: number, total = finished): YearImageModel => ({
  eyebrow: "Retrospectiva",
  title: "2026 em jogos",
  person: { displayName: "Ana", username: "ana" },
  figures: [
    { label: "Jogos", value: "48" },
    { label: "Finalizados", value: String(total) },
    { label: "Tempo registrado", value: "1.234h" },
  ],
  topGame: { ...game(0), label: "Jogo do ano", meta: "320h · 41 sessões" },
  finished: finished
    ? {
        label: "Finalizados em 2026",
        games: Array.from({ length: finished }, (_, n) => game(n + 1)),
        total,
      }
    : null,
  path: "/u/ana/year/2026",
});

const inside = (inner: Box, outer: Box) =>
  inner.x >= outer.x &&
  inner.y >= outer.y &&
  inner.x + inner.width <= outer.x + outer.width &&
  inner.y + inner.height <= outer.y + outer.height;

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

test("the finished shelf fills whole rows and counts the rest on its last place", () => {
  const room = { columns: 7, width: 936, gap: 16 };
  // Twelve on the page of thirty finished: eleven covers, and the twelfth
  // place says +19.
  const two = fitFinishedTiles({ games: 12, total: 30, height: 400, ...room });
  assert.equal(two.rows, 2);
  assert.equal(two.games, 11);
  assert.equal(two.more, 19);
  // Everything drawn: no "+N".
  const all = fitFinishedTiles({ games: 5, total: 5, height: 400, ...room });
  assert.deepEqual([all.games, all.more], [5, 0]);
  // One row only: six games and "+6" for the other twelve.
  const one = fitFinishedTiles({ games: 12, total: 12, height: 200, ...room });
  assert.deepEqual([one.rows, one.games, one.more], [1, 6, 6]);
  // No room: nothing, and nothing to count.
  const none = fitFinishedTiles({ games: 12, total: 12, height: 20, ...room });
  assert.deepEqual([none.rows, none.games, none.more], [0, 0, 0]);
});

for (const format of ["post", "story"] as PictureFormat[])
  test(`a ${format} keeps everything inside the picture and its safe bands`, () => {
    const spec = PICTURE_FORMATS[format];
    const layout = layoutYearImage(model(12, 30), format, measure);
    assert.equal(layout.width, spec.width);
    assert.equal(layout.height, spec.height);
    const safe: Box = {
      x: spec.padX,
      y: spec.safeTop,
      width: spec.width - 2 * spec.padX,
      height: spec.height - spec.safeTop - spec.safeBottom - PICTURE_FOOT,
    };
    assert.equal(layout.figures.length, 3);
    const boxes = [
      ...layout.figures.map((figure) => figure.box),
      ...(layout.topGame ? [layout.topGame.cover] : []),
      ...(layout.finished?.tiles.map((tile) => tile.box) ?? []),
    ];
    for (const [index, box] of boxes.entries()) {
      assert.ok(inside(box, safe), `box ${index} inside`);
      for (const other of boxes.slice(index + 1))
        assert.ok(!overlaps(box, other), `box ${index} overlaps`);
    }
    // The figures sit under the byline, a row of equal cards.
    assert.ok(layout.figures[0].box.y > layout.byline.top);
    assert.equal(new Set(layout.figures.map((figure) => figure.box.y)).size, 1);
    // The shelf: at least a row, and its last place counts the rest.
    const tiles = layout.finished?.tiles ?? [];
    assert.ok(tiles.length >= 5, String(tiles.length));
    const last = tiles.at(-1);
    assert.ok(last && "more" in last);
    if (last && "more" in last)
      assert.equal(last.more, 30 - (tiles.length - 1));
  });

test("a year with nothing finished sits in the middle of the room", () => {
  const layout = layoutYearImage(model(0), "story", measure);
  assert.equal(layout.finished, null);
  const spec = PICTURE_FORMATS.story;
  const top = layout.figures[0].box.y;
  const cover = layout.topGame?.cover;
  assert.ok(cover);
  const bottom = cover.y + cover.height;
  const roomTop = layout.byline.top;
  const roomBottom = spec.height - spec.safeBottom - PICTURE_FOOT;
  // More room above the body than the header's own gap.
  assert.ok(top - roomTop > 120);
  assert.ok(roomBottom - bottom > 120);
});

test("a long figure shrinks to its card", () => {
  const long = model(3);
  long.figures = [
    { label: "Jogos", value: "123.456.789" },
    { label: "Finalizados", value: "3" },
    { label: "Tempo registrado", value: "12.345.678h" },
  ];
  const layout = layoutYearImage(long, "post", measure);
  for (const [index, figure] of layout.figures.entries())
    assert.ok(
      measure(long.figures[index].value, figure.value) <=
        figure.box.width - 2 * 28 || figure.value.size === 36,
    );
  assert.ok(layout.figures[0].value.size < 64);
  assert.equal(layout.figures[1].value.size, 64);
});
