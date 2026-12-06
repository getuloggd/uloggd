import assert from "node:assert/strict";
import test from "node:test";
import {
  PICTURE_FOOT,
  PICTURE_FORMATS,
  coverHeight,
  type Box,
  type Measure,
  type PictureFormat,
} from "@/components/shared/picture/picture-layout";
import {
  AWARD_DENSITIES,
  awardImageModel,
  awardOverflowText,
  fitAwardCategories,
  layoutAwardImage,
  type AwardImageModel,
} from "@/features/awards/export/award-image-layout";
import type { AwardAnswer, AwardCategory } from "@/features/awards/awards";

/**
 * An awards edition's picture (`features/awards/export`): which grid its
 * categories take, how many fit in a post and in a story, the line that
 * says how many more there are, and that nothing leaves the picture or a
 * story's safe bands. The drawing itself needs a browser.
 */

const measure: Measure = (text, style) =>
  Array.from(text).length * style.size * 0.55;

const model = (count: number, mode: AwardImageModel["mode"] = "PREDICTIONS") =>
  ({
    title: "The Game Awards 2026: minhas previsões",
    author: { displayName: "Ana", username: "ana" },
    year: 2026,
    mode,
    path: "/awards/k3x9q2",
    categories: Array.from({ length: count }, (_, index) => ({
      name: `Categoria ${index + 1}`,
      game:
        index % 5 === 4
          ? null
          : {
              name: `Um jogo com um nome bem comprido número ${index + 1}`,
              url: `https://images.igdb.com/igdb/image/upload/t_cover_big/co${index}.jpg`,
            },
    })),
  }) satisfies AwardImageModel;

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

test("the roomiest grid that holds every category, then the densest with the rest counted", () => {
  // A few categories: one column of large rows.
  assert.deepEqual(fitAwardCategories(3, 806), {
    density: 0,
    rows: 3,
    shown: 3,
    overflow: 0,
  });
  // Ten in a post's room: two columns.
  const ten = fitAwardCategories(10, 806);
  assert.equal(ten.density, 1);
  assert.equal(ten.shown, 10);
  // Thirty never fit: the densest grid, its last line kept for "+N".
  const thirty = fitAwardCategories(30, 806);
  assert.equal(thirty.density, AWARD_DENSITIES.length - 1);
  assert.equal(thirty.shown + thirty.overflow, 30);
  assert.ok(thirty.overflow > 0);
  assert.equal(thirty.shown % 2, 0, "whole rows");
  // None at all is no grid and no overflow.
  assert.equal(fitAwardCategories(0, 806).shown, 0);
  assert.equal(fitAwardCategories(0, 806).overflow, 0);
});

test("each grid's words fit beside its cover", () => {
  for (const density of AWARD_DENSITIES) {
    const block = density.name.line + 4 + 2 * density.game.line;
    assert.ok(block <= coverHeight(density.cover), String(density.cover));
    // Nothing smaller than 19px on a 1080px picture.
    assert.ok(density.name.size >= 19 && density.game.size >= 24);
  }
});

for (const format of ["post", "story"] as PictureFormat[])
  test(`a ${format} of eighteen predictions shows what fits and says how many more`, () => {
    const spec = PICTURE_FORMATS[format];
    const layout = layoutAwardImage(model(18), format, measure, "pt-BR");
    assert.equal(layout.width, spec.width);
    assert.equal(layout.height, spec.height);
    const shown = layout.cells.length;
    assert.ok(shown >= (format === "post" ? 10 : 14), String(shown));
    if (shown < 18) {
      assert.ok(layout.overflow);
      assert.equal(
        layout.overflow.text,
        `+${18 - shown} categorias em uloggd.com/awards/k3x9q2`,
      );
      assert.ok(layout.overflow.middle < layout.foot.top);
    } else assert.equal(layout.overflow, null);
    assert.equal(layout.kind.text, "Previsões · 2026");
    // Everything between the safe bands, the foot last.
    const safe: Box = {
      x: spec.padX,
      y: spec.safeTop,
      width: spec.width - 2 * spec.padX,
      height: spec.height - spec.safeTop - spec.safeBottom,
    };
    assert.equal(layout.foot.top + PICTURE_FOOT, spec.height - spec.safeBottom);
    for (const [index, cell] of layout.cells.entries()) {
      assert.ok(inside(cell.cover, safe), `cell ${index} is inside`);
      assert.ok(cell.cover.y + cell.cover.height < layout.foot.top);
      assert.ok(cell.text.x + cell.text.width <= spec.width - spec.padX + 1);
      assert.ok(cell.game.lines.length <= 2);
      assert.equal(cell.place, index + 1);
      for (const other of layout.cells.slice(index + 1))
        assert.ok(!overlaps(cell.cover, other.cover));
    }
    // The grid starts under the byline.
    assert.ok(layout.cells[0].cover.y > layout.byline.top);
    // A category with no prediction says so.
    assert.deepEqual(layout.cells[4].game, {
      ...layout.cells[4].game,
      lines: ["Sem palpite"],
      none: true,
    });
  });

test("a story holds more categories than a post", () => {
  const post = layoutAwardImage(model(30), "post", measure, "en");
  const story = layoutAwardImage(model(30), "story", measure, "en");
  assert.ok(story.cells.length > post.cells.length);
  assert.equal(
    post.overflow?.text,
    `+${30 - post.cells.length} more categories at uloggd.com/awards/k3x9q2`,
  );
});

test("the overflow line and the kind read in the page's language", () => {
  assert.equal(
    awardOverflowText(1, "/awards/a", "es"),
    "+1 categoría más en uloggd.com/awards/a",
  );
  assert.equal(
    awardOverflowText(4, "/awards/a", "pt-BR"),
    "+4 categorias em uloggd.com/awards/a",
  );
  assert.equal(
    layoutAwardImage(model(2, "PERSONAL"), "post", measure, "en").kind.text,
    "My winners · 2026",
  );
});

test("the model holds what the page shows: winners only where the page has their game", () => {
  const category = (
    winner: number | null,
    nominees: number[],
  ): AwardCategory => ({
    id: String(winner),
    name: "Jogo do ano",
    description: "",
    max_nominees: 5,
    nominees,
    winner,
  });
  const author = {
    id: "u",
    username: "ana",
    display_name: null,
    avatar_url: null,
    verified: false,
    content_comment_scope: "EVERYONE",
  } as AwardAnswer["author"];
  const built = awardImageModel(
    {
      name: "TGA",
      year: 2026,
      mode: "PREDICTIONS",
      categories: [
        category(1, [1, 2]),
        category(null, [1]),
        // A winner the eligible pool lost: hidden on the page, so here.
        category(9, [9]),
      ],
    },
    [{ id: 1, name: "Um", slug: "um", coverUrl: "https://x/1.jpg" }],
    author,
    "abc",
  );
  assert.equal(built.path, "/awards/abc");
  assert.deepEqual(
    built.categories.map((one) => one.game?.name ?? null),
    ["Um", null, null],
  );
  assert.deepEqual(built.author, { displayName: null, username: "ana" });
});
