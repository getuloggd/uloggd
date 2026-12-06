import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BoardDownload,
  boardPreviewImageClass,
  boardPreviewWellClass,
} from "@/features/lists/components/board-download";
import {
  BINGO_FREE,
  BINGO_LINES,
  bingoLines,
  bingoProgress,
  boardImageFileName,
  tierlistImageModel,
  type BoardImageModel,
  type BoardImageTier,
} from "@/features/lists/export/board-image-model";
import {
  BINGO_MEASURE,
  exportScale,
  IMAGE_MAX_PIXELS,
  IMAGE_MEASURE,
  layoutBoardImage,
  mixColor,
  parseColor,
  ROWS_MEASURE,
  tierHex,
} from "@/features/lists/export/board-image-layout";
import {
  IMAGE_COLOR,
  igdbCoverAt,
  keepAsTyped,
  wrapText,
  type Box,
  type Measure,
} from "@/components/shared/picture/picture-layout";
import { OG_COLOR } from "@/server/seo/og-card";

/**
 * A list's downloaded picture (`features/lists/export`,
 * docs/architecture/frontend-styling.md, "The board's picture"): the model
 * each kind of list builds, the geometry the canvas paints, and the button
 * in the list's action row. The drawing itself needs a browser.
 */

/** Every character half its size wide: enough to wrap by. */
const measure: Measure = (text, style) =>
  Array.from(text).length * style.size * 0.5;

const author = { displayName: "Ana", username: "ana" };
const game = (n: number) => ({
  url: `https://images.igdb.com/igdb/image/upload/t_cover_big/co${n}.jpg`,
  name: `Game ${n}`,
});
const tier = (label: string, covers: number, capacity?: number) =>
  ({
    label,
    color: "#e35d6a",
    ...(capacity ? { capacity } : {}),
    covers: Array.from({ length: covers }, (_, n) => game(n + 1)),
  }) satisfies BoardImageTier;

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

const content: Box = {
  x: IMAGE_MEASURE.padX,
  y: 0,
  width: IMAGE_MEASURE.width - 2 * IMAGE_MEASURE.padX,
  height: Number.MAX_SAFE_INTEGER,
};

test("the picture keeps the share cards' dark colours, whoever downloads it", () => {
  for (const [name, value] of Object.entries(IMAGE_COLOR))
    if (name in OG_COLOR)
      assert.equal(value, OG_COLOR[name as keyof typeof OG_COLOR], name);
  assert.equal(IMAGE_COLOR.canvas, OG_COLOR.canvas);
});

test("the canvas is drawn at twice its points, less when that would pass iOS's limit", () => {
  assert.equal(exportScale(1200, 1400), 2);
  const tall = exportScale(1200, 13_000);
  assert.ok(tall < 2 && tall > 1);
  assert.ok(1200 * 13_000 * tall * tall <= IMAGE_MAX_PIXELS * 1.0001);
  // A thousand games, ten to a line, still come out near 1x.
  const board = layoutBoardImage(
    {
      shape: "rows",
      title: "Mil jogos",
      author,
      tiers: [tier("S", 1000)],
    },
    measure,
  );
  assert.ok(
    board.width * board.height * board.scale ** 2 <= IMAGE_MAX_PIXELS * 1.0001,
  );
  assert.ok(board.scale > 0.9 && board.scale < 1.2, String(board.scale));
});

test("a tier list's rows wrap ten covers to a line, beside the colour block, in its panel", () => {
  const layout = layoutBoardImage(
    {
      shape: "rows",
      title: "Minha tierlist",
      author,
      tiers: [tier("S", 23), tier("A", 0), tier("B", 10)],
    },
    measure,
  );
  assert.equal(layout.width, 1200);
  assert.deepEqual(layout.tile, { width: 90, height: 120 });
  assert.equal(layout.cells.length, 0);
  const [s, a, b] = layout.rows;
  // Three lines for 23, one cover's height for an empty tier, one for ten.
  const { pad, gap, rowGap, label } = ROWS_MEASURE;
  assert.equal(s.panel.height, 2 * pad + 3 * 120 + 2 * gap);
  assert.equal(a.panel.height, 2 * pad + 120);
  assert.equal(b.panel.height, 2 * pad + 120);
  assert.equal(a.slots.length, 0);
  assert.equal(s.slots[10].y, s.slots[0].y + 120 + gap);
  assert.equal(s.slots[10].x, s.slots[0].x);
  // One under the other, the full width of the content.
  assert.equal(a.panel.y, s.panel.y + s.panel.height + rowGap);
  for (const row of layout.rows) {
    assert.equal(row.panel.width, content.width);
    assert.equal(row.label.width, label);
    assert.equal(row.label.height, row.panel.height);
    for (const slot of row.slots) {
      assert.ok(inside(slot, row.panel), "a cover stays in its row");
      assert.ok(!overlaps(slot, row.label), "a cover clears the label");
    }
  }
  // The foot after the board, the picture ending under it.
  const last = layout.rows.at(-1)!.panel;
  assert.equal(layout.foot.top, last.y + last.height + IMAGE_MEASURE.footGap);
  assert.equal(
    layout.height,
    layout.foot.top + IMAGE_MEASURE.foot + IMAGE_MEASURE.padBottom,
  );
});

test("a pyramid's rows hold their places, centred, so they stand as a triangle", () => {
  const layout = layoutBoardImage(
    {
      shape: "pyramid",
      title: "Pirâmide",
      author,
      tiers: [
        tier("S", 1, 1),
        tier("A", 1, 2),
        tier("B", 3, 3),
        tier("C", 0, 4),
        tier("D", 2, 5),
      ],
    },
    measure,
  );
  assert.deepEqual(layout.tile, { width: 144, height: 192 });
  assert.deepEqual(
    layout.rows.map((row) => row.slots.length),
    [1, 2, 3, 4, 5],
  );
  let width = 0;
  for (const row of layout.rows) {
    assert.ok(row.panel.width > width, "each row wider than the one above");
    width = row.panel.width;
    assert.ok(
      Math.abs(row.panel.x + row.panel.width / 2 - 600) <= 1,
      "centred",
    );
    assert.ok(inside(row.panel, content));
    for (const slot of row.slots) assert.ok(inside(slot, row.panel));
  }
  // A row holding more games than its places draws every game.
  const over = layoutBoardImage(
    { shape: "pyramid", title: "", author, tiers: [tier("S", 3, 1)] },
    measure,
  );
  assert.equal(over.rows[0].slots.length, 3);
});

test("a bingo card is five by five cells of 3:4, the free one in the middle", () => {
  const layout = layoutBoardImage(
    {
      shape: "bingo",
      title: "Bingo",
      author,
      cells: Array.from({ length: 25 }, (_, n) => game(n)),
      marked: Array(25).fill(false),
      lines: [],
    },
    measure,
  );
  assert.equal(layout.cells.length, 25);
  assert.equal(layout.rows.length, 0);
  assert.deepEqual(layout.tile, {
    width: BINGO_MEASURE.tile,
    height: (BINGO_MEASURE.tile * 4) / 3,
  });
  const centre = layout.cells[BINGO_FREE];
  assert.ok(Math.abs(centre.x + centre.width / 2 - 600) <= 1);
  assert.equal(layout.cells[6].x, layout.cells[1].x);
  assert.equal(layout.cells[1].y, layout.cells[0].y);
  for (const [index, cell] of layout.cells.entries()) {
    assert.ok(inside(cell, content));
    for (const other of layout.cells.slice(index + 1))
      assert.ok(!overlaps(cell, other));
  }
});

test("the title takes two lines at most, cut with an ellipsis", () => {
  const long = "Os melhores jogos que joguei ".repeat(12).trim();
  const layout = layoutBoardImage(
    { shape: "rows", title: long, author, tiers: [] },
    measure,
  );
  assert.equal(layout.title.lines.length, 2);
  assert.ok(layout.title.lines[1].endsWith("\u2026"));
  for (const line of layout.title.lines)
    assert.ok(measure(line, IMAGE_MEASURE.title) <= content.width);
  const short = layoutBoardImage(
    { shape: "rows", title: "Curta", author, tiers: [] },
    measure,
  );
  assert.deepEqual(short.title.lines, ["Curta"]);
  assert.equal(layout.byline.top - short.byline.top, IMAGE_MEASURE.title.line);
});

test("text wraps between words, inside a word too long for its line, and ends in an ellipsis", () => {
  const style = { size: 10, weight: 700 };
  // Five characters to a 25 point line.
  assert.deepEqual(wrapText("ab cd ef", 25, 3, style, measure), [
    "ab cd",
    "ef",
  ]);
  assert.deepEqual(wrapText("abcdefghijkl", 25, 3, style, measure), [
    "abcde",
    "fghij",
    "kl",
  ]);
  const cut = wrapText("ab cd ef gh ij", 25, 2, style, measure);
  assert.equal(cut.length, 2);
  assert.equal(cut[0], "ab cd");
  assert.ok(cut[1].endsWith("\u2026"));
  assert.ok(measure(cut[1], style) <= 25);
  assert.deepEqual(wrapText("", 25, 2, style, measure), []);
});

test("bingo: the lines the marks complete, the free centre always counting", () => {
  assert.equal(BINGO_LINES.length, 12);
  const none = Array(25).fill(false);
  assert.deepEqual(bingoLines(none), []);
  // The middle row, its centre free.
  const row = [...none];
  for (const cell of [10, 11, 13, 14]) row[cell] = true;
  assert.deepEqual(bingoLines(row), [[10, 11, 12, 13, 14]]);
  // The middle column and a diagonal at once.
  const cross = [...none];
  for (const cell of [2, 7, 17, 22, 0, 6, 18, 24]) cross[cell] = true;
  assert.deepEqual(bingoLines(cross), [
    [2, 7, 12, 17, 22],
    [0, 6, 12, 18, 24],
  ]);
  const other = [...none];
  for (const cell of [4, 8, 16, 20]) other[cell] = true;
  assert.deepEqual(bingoLines(other), [[4, 8, 12, 16, 20]]);
  assert.equal(bingoLines(Array(25).fill(true)).length, 12);
});

test("bingo: the count is the marked cells with a game, out of 24", () => {
  const marked = Array(25).fill(false);
  marked[0] = true;
  marked[1] = true;
  marked[BINGO_FREE] = true;
  assert.deepEqual(bingoProgress(marked), { marked: 2, total: 24 });
  const cells = Array.from({ length: 25 }, (_, n) =>
    n === 1 ? null : game(n),
  );
  assert.deepEqual(bingoProgress(marked, cells), { marked: 1, total: 24 });
});

test("a tier list's model: its tiers in order, each with its games in theirs", () => {
  const board = {
    tiers: [
      { id: "b", label: "B", color: "#57ab5a", position: 2 },
      { id: "s", label: "S", color: "#e35d6a", position: 0 },
      { id: "a", label: "A", color: "#f0883e", position: 1 },
    ],
    items: [
      { tierId: "s", position: 1, coverUrl: "/2.jpg", name: "Dois" },
      { tierId: "s", position: 0, coverUrl: "/1.jpg", name: "Um" },
      { tierId: "b", position: 0, coverUrl: "/3.jpg", name: "Três" },
      { tierId: "gone", position: 0, coverUrl: "/4.jpg", name: "Fora" },
    ].map((item, n) => ({
      ...item,
      igdbId: n,
      slug: `g${n}`,
      fallbackUrl: item.coverUrl,
      releaseTimestamp: null,
    })),
  };
  const rows = tierlistImageModel(board, {
    title: "Lista",
    author,
    shape: "rows",
  });
  assert.equal(rows.shape, "rows");
  assert.deepEqual(
    rows.tiers.map((t) => [t.label, t.capacity, t.covers.map((c) => c.name)]),
    [
      ["S", undefined, ["Um", "Dois"]],
      ["A", undefined, []],
      ["B", undefined, ["Três"]],
    ],
  );
  const pyramid = tierlistImageModel(board, {
    title: "Lista",
    author,
    shape: "pyramid",
  });
  assert.deepEqual(
    pyramid.tiers.map((t) => t.capacity),
    [1, 2, 3],
  );
  // What the other kinds hand the drawing has the same shape.
  const model: BoardImageModel = pyramid;
  assert.equal(model.shape, "pyramid");
});

test("the file is named after the list, in plain characters", () => {
  assert.equal(
    boardImageFileName("Minha tierlist de 2026!"),
    "minha-tierlist-de-2026.png",
  );
  assert.equal(boardImageFileName("Ação & Aventura"), "acao-aventura.png");
  assert.equal(boardImageFileName("  "), "uloggd.png");
  assert.equal(boardImageFileName("日本のゲーム"), "uloggd.png");
  const long = boardImageFileName("a b ".repeat(60));
  assert.ok(long.length <= 84 && !long.includes("-.png"), long);
});

test("covers are asked at IGDB's size for the pixels they are drawn at", () => {
  const cover =
    "https://images.igdb.com/igdb/image/upload/t_cover_big/co2l7a.jpg";
  assert.equal(
    igdbCoverAt(cover, 90),
    "https://images.igdb.com/igdb/image/upload/t_cover_small/co2l7a.jpg",
  );
  assert.equal(igdbCoverAt(cover, 180), cover);
  assert.equal(
    igdbCoverAt(cover, 384),
    "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/co2l7a.jpg",
  );
  assert.equal(
    igdbCoverAt("/api/e2e/cover/900001", 384),
    "/api/e2e/cover/900001",
  );
});

test("an x between digits is kept from Inter's multiplication sign, and nothing else changes", () => {
  assert.equal(keepAsTyped("@33x0caa0b"), "@33\u200Cx\u200C0caa0b");
  assert.equal(keepAsTyped("1920x1080").replaceAll("\u200C", ""), "1920x1080");
  assert.equal(keepAsTyped("Xbox x Switch"), "Xbox x Switch");
});

test("colours mix as CSS's color-mix does, and a colour the picture cannot read is the accent", () => {
  assert.deepEqual(parseColor("#e35d6a"), [227, 93, 106, 1]);
  assert.deepEqual(parseColor("#fff"), [255, 255, 255, 1]);
  assert.deepEqual(parseColor("rgba(255,255,255,0.07)"), [255, 255, 255, 0.07]);
  assert.equal(parseColor("tomato"), null);
  assert.equal(mixColor("#ff0000", "#000000", 0.5), "rgba(128,0,0,1)");
  // 8% of the tier into the panel, as the board's row.
  assert.equal(
    mixColor("#e35d6a", IMAGE_COLOR.panel, 0.08),
    "rgba(39,27,33,1)",
  );
  // Into a translucent edge, premultiplied: the colour holds, the alpha
  // between the two.
  assert.equal(
    mixColor("#ff0000", "rgba(255,255,255,0)", 0.5),
    "rgba(255,0,0,0.5)",
  );
  assert.equal(tierHex(" #57ab5a "), "#57ab5a");
  assert.equal(tierHex("tomato"), IMAGE_COLOR.blurple);
});

test("Baixar sits in the tier list's action row after the share, in its look, in three languages", async () => {
  const load = async () => {
    throw new Error("not drawn while closed");
  };
  for (const [lang, word] of [
    ["pt-BR", "Baixar"],
    ["en", "Download"],
    ["es", "Descargar"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(BoardDownload, { name: "Minha lista", lang, load }),
    );
    assert.match(
      html,
      new RegExp(
        `<button[^>]*class="share-action-button content-share-action"[^>]*>[\\s\\S]*?<span class="max-sm:sr-only">${word}</span></button>`,
      ),
      lang,
    );
    // No native tooltip, and nothing drawn until it is opened.
    assert.doesNotMatch(html, /\stitle=/);
    assert.doesNotMatch(html, /<img/);
  }
  const page = await readFile(
    "src/app/[lang]/(platform)/lists/[id]/page.tsx",
    "utf8",
  );
  const branch = page.slice(
    page.indexOf('list.kind === "TIERLIST"'),
    page.indexOf("const items = [...(list.items"),
  );
  const share = branch.indexOf("<ShareButton");
  const download = branch.indexOf("<TierlistDownload");
  // Then the "..." with Duplicar and the report (2026-11-26).
  const more = branch.indexOf("<ListMoreActions");
  assert.ok(share > 0 && share < download && download < more);
  // Every reader's: not under a condition of its own.
  assert.doesNotMatch(
    branch.slice(branch.lastIndexOf("\n", download), download),
    /&&|\?/,
  );
  assert.equal(page.split("<TierlistDownload").length - 1, 1);
});

test("the dialog's well is one height whatever it holds, the picture contained in it", async () => {
  const well = boardPreviewWellClass.split(" ");
  // A height of its own, not a floor the picture grows past: from the
  // spinner's 240px to the drawn picture the centred dialog grew 286px and
  // moved "Baixar imagem" 143px at 1440x900.
  assert.ok(well.includes("h-[min(56dvh,34rem)]"));
  assert.ok(!well.some((name) => /^(?:min|max)-h-/.test(name)));
  assert.ok(well.includes("flex-none"));
  // One track, the box inside the padding, with everything centred in it.
  for (const name of [
    "grid",
    "grid-cols-1",
    "grid-rows-1",
    "place-items-center",
  ])
    assert.ok(well.includes(name), `the well lost ${name}`);
  // The picture is held to the well, never to the window: a picture with
  // a height of its own would size the well again.
  const image = boardPreviewImageClass.split(" ");
  for (const name of ["h-auto", "w-auto", "max-h-full", "max-w-full"])
    assert.ok(image.includes(name), `the picture lost ${name}`);
  assert.ok(!image.some((name) => /vh|rem|px|\[/.test(name)));
  // The spinner, the picture and the error are all in that one well.
  const source = await readFile(
    "src/features/lists/components/board-download.tsx",
    "utf8",
  );
  assert.equal(source.split("className={boardPreviewWellClass}").length, 2);
  // Up to the well's own end: nothing in it is a `div`, so the first one
  // closed after it opens is the well.
  const start = source.indexOf("className={boardPreviewWellClass}");
  const inside = source.slice(start, source.indexOf("</div>", start));
  assert.match(inside, /className=\{boardPreviewImageClass\}/);
  assert.match(inside, /<LoadError/);
  assert.match(inside, /<LoaderCircle/);
  assert.doesNotMatch(inside, /min-h-|max-h-\[/);
});
