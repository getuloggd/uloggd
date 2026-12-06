import assert from "node:assert/strict";
import test from "node:test";
import {
  coverHeight,
  fitRows,
  PICTURE_FOOT,
  PICTURE_FORMATS,
  pictureFileName,
} from "@/components/shared/picture/picture-layout";

/**
 * The measures every social picture shares (`components/shared/picture`):
 * the two formats, and the whole-rows fit the awards and the year pictures
 * place their games with.
 */

test("a post is 1080x1350 (4:5) and a story 1080x1920 (9:16)", () => {
  const { post, story } = PICTURE_FORMATS;
  assert.deepEqual([post.width, post.height], [1080, 1350]);
  assert.deepEqual([story.width, story.height], [1080, 1920]);
  assert.equal(post.width / post.height, 4 / 5);
  assert.equal(story.width / story.height, 9 / 16);
  // A story keeps its header and reply bar clear, and both keep the foot
  // inside the picture.
  assert.ok(story.safeTop >= 240 && story.safeBottom >= 240);
  for (const format of [post, story])
    assert.ok(
      format.height - format.safeBottom - PICTURE_FOOT > format.safeTop,
    );
});

test("rows fit whole, and never hold more than there is", () => {
  // 806px of 128px rows with 24px between them: five rows.
  assert.deepEqual(
    fitRows({ count: 30, columns: 2, height: 806, rowHeight: 128, gap: 24 }),
    { rows: 5, shown: 10 },
  );
  // Exactly five rows' height holds five rows; a pixel less holds four.
  const five = 5 * 128 + 4 * 24;
  assert.equal(
    fitRows({ count: 30, columns: 2, height: five, rowHeight: 128, gap: 24 })
      .rows,
    5,
  );
  assert.equal(
    fitRows({
      count: 30,
      columns: 2,
      height: five - 1,
      rowHeight: 128,
      gap: 24,
    }).rows,
    4,
  );
  assert.deepEqual(
    fitRows({ count: 3, columns: 2, height: 2000, rowHeight: 128, gap: 24 }),
    { rows: 2, shown: 3 },
  );
  assert.deepEqual(
    fitRows({ count: 4, columns: 2, height: 50, rowHeight: 128, gap: 24 }),
    { rows: 0, shown: 0 },
  );
  assert.deepEqual(
    fitRows({ count: 0, columns: 2, height: 900, rowHeight: 128, gap: 24 }),
    { rows: 0, shown: 0 },
  );
  assert.equal(coverHeight(96), 128);
});

test("a picture's file is named in plain ASCII", () => {
  assert.equal(
    pictureFileName("Previsões do TGA 2026 story"),
    "previsoes-do-tga-2026-story.png",
  );
  assert.equal(pictureFileName("!!!"), "uloggd.png");
});
