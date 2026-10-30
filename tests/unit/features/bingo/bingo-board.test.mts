import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  bingoCellsFrom,
  bingoStatus,
  markedCells,
  type BingoGame,
} from "@/features/bingo/bingo-lines";
import {
  bingoCardClass,
  bingoCountClass,
  bingoEditorActionsClass,
  bingoEditorBarClass,
  bingoEditorHintClass,
  bingoGridClass,
  bingoMarkingBarClass,
} from "@/features/bingo/bingo-classes";
import {
  BingoBoard,
  BingoSkeleton,
} from "@/features/bingo/components/bingo-board";
import { ListPreviewBingo } from "@/features/lists/components/list-preview-bingo";
import { listPreviewFrameClass } from "@/features/lists/components/list-preview-card";

/**
 * A bingo card on its page and in a list card (`features/bingo`,
 * docs/architecture/frontend-styling.md, "A bingo card"): the board every
 * reader marks, its placeholder in the same classes, the miniature, and
 * where the page draws them.
 */

const read = (file: string) =>
  readFile(new URL(`../../../../${file}`, import.meta.url), "utf8");

function game(cell: number): BingoGame {
  return {
    itemId: `item-${cell}`,
    igdbId: 900_000 + cell,
    slug: `e2e-game-${cell}`,
    name: `E2E Game ${cell}`,
    // Local addresses: next/image refuses remote hosts outside a build.
    coverUrl: `/api/e2e/cover/${900_000 + cell}`,
    fallbackUrl: `/api/e2e/cover/${900_000 + cell}`,
    mine: true,
  };
}

const cells = bingoCellsFrom(
  [0, 1, 2, 3, 4, 7, 20].map((cell) => ({ cell })),
  (item) => game(item.cell),
);

function board(marks: string[]) {
  const marked = markedCells(cells, new Set(marks));
  return renderToStaticMarkup(
    createElement(BingoBoard, {
      cells,
      marked,
      onLine: bingoStatus(cells, marked).onLine,
      onToggle: () => undefined,
      lang: "pt-BR" as const,
    }),
  );
}

const count = (html: string, pattern: RegExp) =>
  (html.match(pattern) ?? []).length;

test("every game is a switch the reader presses; the centre is free and empty cells are quiet", () => {
  const html = board(["item-1", "item-7"]);
  // 25 cells: 7 games, the free centre, 17 empty.
  assert.equal(count(html, /data-bingo-cell="\d+"/g), 24);
  assert.equal(count(html, /data-bingo-free/g), 1);
  assert.equal(count(html, /aria-pressed="(?:true|false)"/g), 7);
  assert.equal(count(html, /aria-pressed="true"/g), 2);
  assert.equal(count(html, /border-dashed/g), 17);
  // The centre: the mark and its word, never a switch.
  assert.match(html, /data-bingo-free[^>]*>.*logo-mark\.webp.*Livre/);
  // Named by the game and where it is, for a reader who cannot see the grid.
  assert.match(html, /aria-label="E2E Game 7 \(linha 2, coluna 3\)"/);
  // Built on the shared toggle, its pressed look the house's.
  assert.equal(count(html, /data-ui="(?:true)?"/g), 7);
  assert.doesNotMatch(html, / title="/);
});

test("a completed line is edged in gold, the free centre with it", () => {
  const none = board(["item-0", "item-1", "item-2", "item-3"]);
  assert.equal(count(none, /inset-ring-gold/g), 0);
  const row = board(["item-0", "item-1", "item-2", "item-3", "item-4"]);
  assert.equal(count(row, /inset-ring-gold/g), 5);
  assert.equal(count(row, /data-line="true"/g), 5);
  // The diagonal from the top right runs through the centre: 4, 8, 12, 16,
  // 20, with 8 and 16 empty here, so no line.
  const diagonal = board(["item-4", "item-20"]);
  assert.equal(count(diagonal, /inset-ring-gold/g), 0);
});

test("the card's placeholder is the card's own frame, cell for cell, under the reader's row", async () => {
  for (const signedIn of [false, true]) {
    const html = renderToStaticMarkup(
      createElement(BingoSkeleton, { signedIn }),
    );
    assert.match(html, new RegExp(`class="${bingoCardClass}"`));
    assert.match(html, new RegExp(`class="${bingoGridClass}"`));
    assert.match(html, new RegExp(`class="${bingoMarkingBarClass}"`));
    assert.match(html, new RegExp(`class="${bingoCountClass}"`));
    assert.equal(
      count(html, /skeleton-block/g),
      27,
      "the count, the button or the line, and 25 cells",
    );
    assert.equal(count(html, /aspect-3\/4/g), 25);
    // A signed-in reader's button, at the small button's heights.
    assert.equal(
      count(html, /h-8 w-44 rounded-8 pointer-coarse:h-10/g),
      signedIn ? 1 : 0,
    );
  }
  // The board and the reader's row draw the same frames.
  const loaded = board([]);
  assert.match(loaded, new RegExp(`class="${bingoCardClass}"`));
  assert.match(loaded, new RegExp(`class="${bingoGridClass}"`));
  const marking = await read("src/features/bingo/components/bingo-marking.tsx");
  assert.match(marking, /className=\{bingoMarkingBarClass\}/);
  assert.match(marking, /className=\{bingoCountClass\}/);
  assert.match(marking, /buttonClass\(\{ size: "sm" \}\)/);
});

test("opened to be edited, the placeholder is the editor's frame: the hint's panel over the card, the add row under it", async () => {
  const has = (html: string, name: string) => html.includes(`class="${name}`);
  const html = renderToStaticMarkup(
    createElement(BingoSkeleton, { signedIn: true, editing: true }),
  );
  assert.ok(has(html, bingoEditorBarClass), "the editor's bar");
  assert.ok(has(html, bingoEditorHintClass), "the hint's three lines");
  assert.ok(has(html, bingoEditorActionsClass), "the row under the card");
  assert.ok(!has(html, bingoMarkingBarClass), "not the reader's row");
  assert.equal(count(html, /aspect-3\/4/g), 25);
  // The add button, at the labelled button's 40px.
  assert.match(
    html,
    new RegExp(
      `class="${bingoEditorActionsClass}"><span class="skeleton-block h-10 `,
    ),
  );
  // In that order: bar, card, row.
  const bar = html.indexOf(bingoEditorBarClass);
  const card = html.indexOf(bingoCardClass);
  const row = html.indexOf(bingoEditorActionsClass);
  assert.ok(bar < card && card < row);
  // The editor draws the same three frames.
  const editor = await read("src/features/bingo/components/bingo-editor.tsx");
  assert.match(editor, /className=\{bingoEditorBarClass\}/);
  assert.match(editor, /bingoEditorHintClass,\s+"m-0 line-clamp-3/);
  assert.match(editor, /className=\{bingoEditorActionsClass\}/);
  assert.match(
    editor,
    /className=\{buttonClass\(\)\}[\s\S]*?"Adicionar jogos"/,
  );
});

test("a list card draws the card: the grid across its frame, the centre's mark in the middle", () => {
  const preview = (
    previewCells: Parameters<typeof ListPreviewBingo>[0]["cells"],
  ) =>
    renderToStaticMarkup(
      createElement(ListPreviewBingo, {
        cells: previewCells,
        className: listPreviewFrameClass,
      }),
    );
  const full = preview(
    Array.from({ length: 25 }, (_, index) =>
      index === 12
        ? null
        : { url: `/api/e2e/cover/${index}`, fallbackUrl: "", name: "" },
    ),
  );
  assert.ok(full.includes(listPreviewFrameClass.split(" ")[0]));
  // 25 square cells (the mark in the centre is square too, at half its
  // cell), and one mark.
  const cellsIn = (html: string) => count(html, /aspect-square min-w-0/g);
  const marks = (html: string) => count(html, /<img[^>]*logo-mark\.webp/g);
  assert.equal(cellsIn(full), 25);
  assert.equal(marks(full), 1);
  assert.equal(count(full, /list-preview-blank/g), 0);
  // An answer without cells still draws the card's shape.
  const empty = preview([]);
  assert.equal(cellsIn(empty), 25);
  assert.equal(count(empty, /list-preview-blank/g), 24);
  assert.equal(marks(empty), 1);
});

test("the list page draws a bingo card as its own kind", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  const start = page.indexOf('if (list.kind === "BINGO") {');
  assert.ok(start > 0, "a branch of its own");
  const branch = page.slice(
    start,
    page.indexOf("const items = [...(list.items"),
  );
  // Its chip, its download between share and report, its placeholder.
  assert.match(branch, /<Grid3x3 size=\{13\} aria-hidden \/> Bingo/);
  const share = branch.indexOf("<ShareButton");
  const download = branch.indexOf("<BingoDownload");
  const report = branch.indexOf("<ListReport");
  assert.ok(share > 0 && share < download && download < report);
  // The editor's frame when the card opens to be edited, as every new one
  // does from the create form.
  assert.match(
    branch,
    /<Suspense\s+fallback=\{\s*<BingoSkeleton signedIn=\{Boolean\(user\)\} editing=\{isEditing\} \/>\s*\}\s*>/,
  );
  assert.match(branch, /variant="bingo"/);
  assert.match(branch, /viewerMarks=\{response\.viewer_marks \?\? \[\]\}/);
  // The owner's settings and collaborators, and a collaborator's way out.
  assert.match(branch, /<ListOwnerControls/);
  assert.match(branch, /<ListCollaboratorsControl/);
  assert.match(branch, /<LeaveSharedList/);
  // The card waits on the page, not on the route: the route's placeholder
  // cannot tell kinds apart.
  const loading = await read(
    "src/features/lists/components/list-detail-skeleton.tsx",
  );
  assert.doesNotMatch(loading, /BingoSkeleton/);
});

test("a bingo card's thread says what it is about, in three languages", async () => {
  const source = await read(
    "src/features/comments/components/content-comments.tsx",
  );
  assert.match(source, /variant\?: "tierlist" \| "bingo"/);
  for (const words of [
    "Converse sobre este bingo.",
    "Talk about this bingo card.",
    "Habla sobre este bingo.",
  ])
    assert.ok(source.includes(words), words);
});

test("the bingo feature writes its words in three languages and no em dash", async () => {
  for (const file of [
    "src/features/bingo/components/bingo-board.tsx",
    "src/features/bingo/components/bingo-editor.tsx",
    "src/features/bingo/components/bingo-marking.tsx",
    "src/features/bingo/components/bingo-modes.tsx",
    "src/features/bingo/components/bingo-picker.tsx",
    "src/features/lists/components/list-preview-bingo.tsx",
  ]) {
    const source = await read(file);
    assert.doesNotMatch(source, new RegExp(String.fromCharCode(0x2014)), file);
    assert.doesNotMatch(source, /\btitle=\{?"/, file);
    // Every pt-BR string the reader sees goes through `tri` with its two
    // translations: a lone `lang === "pt-BR"` choice would leave one out.
    assert.doesNotMatch(source, /lang === "pt-BR"/, file);
  }
});
