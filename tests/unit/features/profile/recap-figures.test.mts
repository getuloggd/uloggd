import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  recapEightFiguresClass,
  recapFigureClass,
  recapFiguresClass,
  recapPanelFiguresClass,
} from "@/features/profile/recap-classes";

/**
 * The recaps' figures (the stats page's, its runs', a year's). A year's
 * count changes with what the year had in it, and fixed columns left its
 * last figure alone on a row: seven and four at 1440px beside the stats
 * page's four, "Mês mais ativo" alone on a phone. Two to a row on a phone
 * and four from 768px, the first drawn wide where the count would leave a
 * single figure at the end.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

/** How many of a row's places each figure takes, packed as flex wraps them. */
function rows(count: number, width: "phone" | "wide") {
  const places = width === "phone" ? 2 : 4;
  const taken = Array.from({ length: count }, (_, index) => {
    const classes = recapFigureClass(index, count).split(/\s+/);
    if (width === "phone") return classes.includes("basis-full") ? 2 : 1;
    return classes.some((one) =>
      one.startsWith("md:basis-[calc((100%_-_3*0.6875rem)/2"),
    )
      ? 2
      : 1;
  });
  const packed: number[][] = [[]];
  for (const one of taken) {
    const row = packed.at(-1)!;
    if (row.reduce((sum, place) => sum + place, 0) + one > places)
      packed.push([one]);
    else row.push(one);
  }
  return packed;
}

test("no count leaves a figure alone on the last row, on a phone or from 768px", () => {
  for (let count = 2; count <= 16; count++)
    for (const width of ["phone", "wide"] as const) {
      const last = rows(count, width).at(-1)!;
      assert.ok(
        last.length > 1 || last[0] > 1,
        `${count} figures leave one alone on a ${width} row`,
      );
    }
  // The stats page's eight are two rows of four, none of them wide.
  assert.deepEqual(rows(8, "wide"), [
    [1, 1, 1, 1],
    [1, 1, 1, 1],
  ]);
});

test("the rows wrap and their figures grow, two and four to a row", () => {
  for (const row of [
    recapFiguresClass,
    recapEightFiguresClass,
    recapPanelFiguresClass,
  ]) {
    assert.match(row, /\byear-stat-grid flex flex-wrap gap-2\.75\b/);
    assert.doesNotMatch(row, /grid-cols/);
  }
  const plain = recapFigureClass(1, 8).split(/\s+/);
  for (const one of [
    "year-stat",
    "grow",
    "basis-[calc((100%_-_0.6875rem)/2_-_1px)]",
    "md:basis-[calc((100%_-_3*0.6875rem)/4_-_1px)]",
  ])
    assert.ok(plain.includes(one), one);
});

test("the pages and their placeholder draw each figure through it", async () => {
  const stats = await read(
    "src/app/[lang]/(platform)/u/[username]/stats/page.tsx",
  );
  assert.match(stats, /recapFigureClass\(index, cards\.length\)/);
  assert.match(stats, /recapFigureClass\(index, runCards\.length\)/);
  const year = await read(
    "src/app/[lang]/(platform)/u/[username]/year/[year]/page.tsx",
  );
  assert.match(year, /recapFigureClass\(index, shownStats\.length\)/);
  const skeleton = await read(
    "src/features/profile/components/profile-subpage-skeleton.tsx",
  );
  assert.match(skeleton, /recapFigureClass\(index, figures\)/);
  for (const source of [stats, year, skeleton])
    assert.doesNotMatch(source, /className="year-stat[\s"]/);
});
