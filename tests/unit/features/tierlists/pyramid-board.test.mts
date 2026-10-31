import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  TierlistBoard,
  TierlistEmpty,
  TierlistSkeleton,
} from "@/features/tierlists/components/tierlist-board.tsx";
import {
  pyramidBoardClass,
  pyramidLabelRoomClass,
  pyramidPlaceClass,
  pyramidRowClass,
  tierBoardClass,
  tierEditLabelClass,
  tierEditorBarClass,
  tierEditRowClass,
  tierEditToolsClass,
  tierLabelToolSizeClass,
  tierPoolClass,
  tierPoolGamesClass,
  tierSaveStateClass,
} from "@/features/tierlists/tier-board-classes.ts";
import { ListPreviewPyramid } from "@/features/lists/components/list-preview-pyramid.tsx";
import type {
  TierlistItem,
  TierlistTier,
} from "@/features/tierlists/tierlists.ts";

/**
 * A pyramid as the page draws it (`TierlistBoard` with its shape), its
 * placeholder (`TierlistSkeleton`) and its card's miniature
 * (`ListPreviewPyramid`): five rows of one to five places, the empty ones
 * drawn, in one family of classes so nothing moves when the board arrives.
 * Covers are local addresses: `next/image` refuses remote hosts outside a
 * running Next build.
 */

const COLORS = ["#e35d6a", "#f0883e", "#e3b341", "#57ab5a", "#539bf5"];
const tiers: TierlistTier[] = ["S", "A", "B", "C", "D"].map((label, index) => ({
  id: `t${index}`,
  label,
  color: COLORS[index],
  position: index,
  capacity: index + 1,
}));

function item(tier: number, position: number, igdbId: number): TierlistItem {
  return {
    igdbId,
    slug: `g${igdbId}`,
    name: `Game ${igdbId}`,
    coverUrl: `/e2e-${igdbId}.jpg`,
    fallbackUrl: "/logo.jpg",
    releaseTimestamp: null,
    tierId: `t${tier}`,
    position,
  };
}

/** Each row's markup, top first, cut at the rows' `data-capacity`. */
function rowsOf(html: string) {
  return html.split(/(?=<div[^>]*data-capacity=")/).slice(1);
}

const count = (html: string, pattern: RegExp) =>
  (html.match(pattern) ?? []).length;

test("a pyramid's board is five centred rows of one to five places, the empty ones outlined", () => {
  const html = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [item(0, 0, 1), item(1, 0, 2), item(1, 1, 3), item(3, 0, 4)],
      lang: "pt-BR" as const,
      shape: "PYRAMID" as const,
    }),
  );
  assert.match(html, /data-pyramid/);
  assert.ok(html.includes(pyramidBoardClass.split(" ")[0]), "@container");
  const rows = rowsOf(html);
  assert.equal(rows.length, 5);
  const filled = [1, 2, 0, 1, 0];
  rows.forEach((row, index) => {
    const capacity = index + 1;
    assert.match(row, new RegExp(`data-capacity="${capacity}"`));
    assert.equal(
      count(row, /<img /g),
      filled[index],
      `covers in row ${capacity}`,
    );
    assert.equal(
      count(row, /border-dashed/g),
      capacity - filled[index],
      `empty places in row ${capacity}`,
    );
    // The count against the places, read out whole.
    assert.ok(row.includes(`>${filled[index]}/${capacity}<`), row);
    assert.match(
      row,
      new RegExp(
        `${filled[index]} de ${capacity} ${capacity === 1 ? "jogo" : "jogos"}`,
      ),
    );
  });
  // A board without a shape, or of rows, is the board of rows.
  const plain = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [],
      lang: "pt-BR" as const,
    }),
  );
  assert.doesNotMatch(plain, /data-pyramid|data-capacity/);
});

test("the pyramid's placeholder draws the board's rows and places, in the board's classes", () => {
  const html = renderToStaticMarkup(
    createElement(TierlistSkeleton, { shape: "PYRAMID" as const }),
  );
  assert.match(html, /data-pyramid/);
  assert.match(html, /aria-busy="true"/);
  // Five colour blocks and 1 + 2 + 3 + 4 + 5 places.
  assert.equal(count(html, /skeleton-block/g), 5 + 15);
  const board = renderToStaticMarkup(
    createElement(TierlistBoard, {
      tiers,
      items: [],
      lang: "pt-BR" as const,
      shape: "PYRAMID" as const,
    }),
  );
  // The same row and place sizes as the board it stands in for.
  for (const html_ of [html, board]) {
    assert.ok(html_.includes(pyramidBoardClass), "board class");
    assert.equal(count(html_, new RegExp(escape(pyramidRowClass), "g")), 5);
    assert.ok(html_.includes(pyramidPlaceClass), "place class");
  }
  // Without a shape it is the board of rows' placeholder, as before.
  const rows = renderToStaticMarkup(createElement(TierlistSkeleton, {}));
  assert.doesNotMatch(rows, /data-pyramid/);
  assert.equal(count(rows, /skeleton-block/g), 5 + 6 + 5 + 4 + 3 + 2);
});

test("a card's pyramid fills its frame: the bottom row spans it, every row its places", () => {
  const html = renderToStaticMarkup(
    createElement(ListPreviewPyramid, {
      className: "frame",
      empty: "vazia",
      rows: ["S", "A", "B", "C", "D"].map((label, index) => ({
        label,
        color: COLORS[index],
        // More than a row holds is cut to its places.
        covers:
          index === 1
            ? [{ url: "/a.jpg" }, { url: "/b.jpg" }, { url: "/c.jpg" }]
            : [],
      })),
    }),
  );
  assert.match(html, /^<span class="frame /);
  assert.match(html, /grid-cols-12 grid-rows-5/);
  assert.match(html, /col-start-1 col-span-12/);
  assert.equal(count(html, /<img /g), 2);
  assert.equal(count(html, /border-dashed/g), 15 - 2);
  // Every row's block names its tier.
  for (const label of ["S", "A", "B", "C", "D"])
    assert.ok(html.includes(`>${label}<`));
  const empty = renderToStaticMarkup(
    createElement(ListPreviewPyramid, {
      className: "frame",
      empty: "vazia",
      rows: [],
    }),
  );
  assert.match(empty, /vazia/);
});

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

test("an empty pyramid says it is an empty pyramid, not an empty tier list", async () => {
  for (const [lang, title, lead] of [
    ["pt-BR", "Pirâmide vazia", "Nenhum jogo na pirâmide ainda."],
    ["en", "Empty pyramid", "No games in the pyramid yet."],
    ["es", "Pirámide vacía", "Ningún juego en la pirámide todavía."],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(TierlistEmpty, { shape: "PYRAMID" as const, lang }),
    );
    assert.ok(html.includes(`>${title}<`), title);
    assert.ok(html.includes(`>${lead}<`), lead);
    // The page's chip's icon.
    assert.match(html, /lucide-pyramid/);
    assert.doesNotMatch(html, /Tierlist/);
  }
  // A board of rows keeps its own.
  const rows = renderToStaticMarkup(
    createElement(TierlistEmpty, { lang: "pt-BR" as const }),
  );
  assert.ok(rows.includes(">Tierlist vazia<"));
  assert.ok(rows.includes(">Nenhum jogo classificado ainda.<"));
  assert.match(rows, /lucide-layout-grid/);
  // The board draws it by its shape, and the page's chip names a pyramid
  // with the same icon.
  const modes = await read(
    "src/features/tierlists/components/tierlist-modes.tsx",
  );
  assert.match(modes, /<TierlistEmpty shape=\{shape\} lang=\{lang\} \/>/);
  assert.doesNotMatch(modes, /<EmptyState/);
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  assert.match(page, /<Pyramid size=\{13\} aria-hidden \/>/);
});

/** Every element's classes, in the order they are drawn. */
const classesOf = (html: string) =>
  [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]);

test("opened to be edited, a pyramid's placeholder is the editor's frame: the bar, rows as tall as the editor's, the pool", () => {
  const html = renderToStaticMarkup(
    createElement(TierlistSkeleton, {
      shape: "PYRAMID" as const,
      editing: true,
    }),
  );
  const classes = classesOf(html);
  // Hidden and busy as before, the pyramid's hook on its root, and never
  // the editor's root class, which the specs wait for.
  assert.match(html, /^<div class="grid min-w-0 gap-4" aria-busy="true"/);
  assert.match(html, /^<div[^>]*data-tierlist-board="true"[^>]*data-pyramid/);
  assert.doesNotMatch(html, /\btierlist-editor(?![-\w])/);
  assert.doesNotMatch(html, /data-tier-row|data-slot|data-zone/);
  // In the editor's order: its bar, the board, the pool.
  const bar = classes.indexOf(`${tierEditorBarClass} @container`);
  const board = classes.indexOf(pyramidBoardClass);
  const pool = classes.indexOf(tierPoolClass);
  assert.ok(bar === 1 && bar < board && board < pool, classes.join("\n"));
  assert.ok(classes.includes(tierSaveStateClass), "the save state's room");
  // The hint: one line, and a second while the bar's content box is under
  // 30.6rem, where the Portuguese hint (477.3px and the 12px gap) wraps, as
  // it does on a phone (60px against 52px at 390px).
  assert.equal(count(html, /h-\[1\.5em\]/g), 2);
  assert.equal(count(html, /@min-\[30\.6rem\]:hidden/g), 1);
  // Five rows, each colour block laid out as the editor's and holding what
  // the editor's holds, unseen: the pencil, the name, the count (rows
  // 89px tall became 100px at 390px when the editor arrived).
  assert.equal(count(html, new RegExp(escape(pyramidRowClass), "g")), 5);
  const rooms = classes.filter((name) =>
    name.startsWith(pyramidLabelRoomClass),
  );
  assert.equal(rooms.length, 5);
  assert.equal(
    classes.filter((name) => name === tierLabelToolSizeClass).length,
    5,
  );
  assert.equal(count(html, /invisible">S</g), 5);
  assert.equal(count(html, /invisible">0\/1</g), 5);
  // 15 places, and one line of the pool's covers, cut at its edge.
  assert.equal(count(html, new RegExp(escape(pyramidPlaceClass), "g")), 15);
  assert.ok(classes.includes(tierPoolGamesClass));
  assert.match(
    html,
    /class="tierlist-pool-games"><span class="flex h-28 min-w-0 flex-wrap gap-1\.25 overflow-hidden">/,
  );
  // The pool's header in its rule's elements: the title row at the "add"
  // button's 26px, then the 40px search.
  assert.match(html, /class="tierlist-pool"><header><div>/);
  assert.match(html, /h-6\.5 w-29/);
  assert.match(html, /h-10 w-full rounded-9 sm:w-60/);
});

test("opened to be edited, a board of rows' placeholder draws the editor's rows, their tools and \"Nova tier\"", () => {
  for (const empty of [false, true]) {
    const html = renderToStaticMarkup(
      createElement(TierlistSkeleton, { editing: true, empty }),
    );
    const classes = classesOf(html);
    assert.doesNotMatch(html, /data-pyramid/);
    assert.doesNotMatch(html, /\btierlist-editor(?![-\w])/);
    // Five of the editor's rows, the block beside the tools' strip too.
    assert.equal(classes.filter((name) => name === tierEditRowClass).length, 5);
    assert.equal(
      classes.filter((name) => name.endsWith(tierEditLabelClass)).length,
      5,
    );
    // Each row's sort, edit and delete, at the small icon button's sizes.
    assert.equal(
      classes.filter((name) => name === tierEditToolsClass).length,
      5,
    );
    assert.equal(
      count(html, /skeleton-block size-8 rounded-8 pointer-coarse:size-10/g),
      15,
    );
    // "Nova tier", 40px, after the rows, in the board's column.
    assert.match(
      html,
      new RegExp(
        `class="${escape(tierBoardClass)}">.*<span class="skeleton-block h-10 rounded-10"></span></div><div class="${tierPoolClass}">`,
      ),
    );
    // The rows' covers: none on a board with no games, which is what a new
    // board opens to from the create form; the pool's line either way.
    const covers = count(html, /h-28 w-21/g);
    assert.equal(covers, (empty ? 0 : 6 + 5 + 4 + 3 + 2) + 20);
    // A board of rows' hint is one line at any width.
    assert.equal(count(html, /h-\[1\.5em\]/g), 1);
  }
});

test("the editor draws its frame from the classes its placeholder reads", async () => {
  const editor = await read(
    "src/features/tierlists/components/tierlist-editor.tsx",
  );
  for (const use of [
    /className=\{tierEditorBarClass\}/,
    /className=\{tierSaveStateClass\}/,
    /className=\{tierPoolClass\}/,
    /className=\{tierPoolGamesClass\}/,
    /className=\{tierEditToolsClass\}/,
    /const editRowClass = cn\(\s*tierEditRowClass,/,
    /cn\(tierLabelClass, tierEditLabelClass\)/,
    /tierLabelToolSizeClass,\s*\);/,
    /className=\{pyramidRowClass\}/,
    /className=\{pyramidLabelClass\}/,
  ])
    assert.match(editor, use);
  // Its root keeps the class the specs wait for, which the placeholder
  // must not carry.
  assert.match(editor, /className="tierlist-editor"/);
  // The board switches to the editor's placeholder while the editor reads
  // the pool.
  const modes = await read(
    "src/features/tierlists/components/tierlist-modes.tsx",
  );
  assert.match(
    modes,
    /<TierlistSkeleton\s+shape=\{initial\.tierShape\}\s+editing\s+empty=\{!initial\.items\.length\}\s+\/>/,
  );
});

test("the list page's board placeholder: the editor's frame, the board's, or the empty state it will draw", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  const start = page.indexOf('if (list.kind === "TIERLIST") {');
  const branch = page.slice(
    start,
    page.indexOf('if (list.kind === "BINGO") {'),
  );
  // The count in the header is the games on the board (`tierlist_live_ids`),
  // known before the board is read: with none, and not editing, the page
  // waits as the empty state, where the whole board stood in for it and
  // the comments then jumped 406px up at 1440px.
  assert.match(branch, /const rankedCount = response\.live_ids\.length;/);
  assert.match(
    branch,
    /<Suspense\s+fallback=\{\s*isEditing \|\| rankedCount \? \(\s*<TierlistSkeleton\s+shape=\{list\.tier_shape\}\s+editing=\{isEditing\}\s+empty=\{!rankedCount\}\s+\/>\s*\) : \(\s*<TierlistEmpty shape=\{list\.tier_shape\} lang=\{lang\} \/>\s*\)\s*\}\s*>/,
  );
});

function escape(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
