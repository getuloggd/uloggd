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
  bingoLineRingClass,
  bingoMarkingBarClass,
} from "@/features/bingo/bingo-classes";
import {
  BingoBoard,
  BingoEmpty,
  BingoSkeleton,
} from "@/features/bingo/components/bingo-board";
import { bingoEditorHint } from "@/features/bingo/components/bingo-editor";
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

test("a list card draws the whole card: five columns across its frame, five rows down it, the centre's mark in the middle", () => {
  const preview = (
    previewCells: Parameters<typeof ListPreviewBingo>[0]["cells"],
    draft = false,
  ) =>
    renderToStaticMarkup(
      createElement(ListPreviewBingo, {
        cells: previewCells,
        className: listPreviewFrameClass,
        draft,
      }),
    );
  const game = (index: number) => ({
    url: `/api/e2e/cover/${index}`,
    fallbackUrl: "",
    name: "",
  });
  const full = preview(
    Array.from({ length: 25 }, (_, index) =>
      index === 12 ? null : game(index),
    ),
  );
  const classesOf = (html: string) =>
    [...html.matchAll(/class="([^"]*)"/g)].map((match) => match[1]);
  // The frame is the card's grid: five columns across its width and five
  // rows sharing its height, so every row is inside it. A grid of square
  // cells centred in the 5:2 frame was up to two and a half frames tall
  // and showed the middle row and slivers: the first row, where "Adicionar
  // jogos" puts the first games, fell outside it, and a card with three
  // games looked empty.
  const [frame, ...inside] = classesOf(full);
  const frameClasses = frame.split(" ");
  for (const name of [
    ...listPreviewFrameClass.split(" ").filter((name) => name !== "p-1.25"),
    "grid",
    "grid-cols-5",
    "grid-rows-5",
  ])
    assert.ok(frameClasses.includes(name), `the frame lost ${name}`);
  // No cell takes its height from its width or sits off the grid's tracks.
  for (const classes of inside)
    assert.doesNotMatch(
      classes,
      /(?:^|\s)(?:aspect-\S+|absolute|-?translate-y-\S+|top-\S+|inset-\S+)(?:\s|$)/,
    );
  // 25 cells, each held to its track, and one mark, sized by its cell.
  const cellsIn = (html: string) =>
    classesOf(html).filter((classes) => /\bmin-h-0 min-w-0\b/.test(classes));
  const marks = (html: string) => count(html, /<img[^>]*logo-mark\.webp/g);
  assert.equal(cellsIn(full).length, 25);
  assert.equal(marks(full), 1);
  assert.match(full, /<img[^>]*class="[^"]*size-\[min\(75cqh,75cqw\)\]/);
  assert.equal(count(full, /list-preview-blank/g), 0);
  // Every cover fills its place and is cropped to it.
  assert.equal(count(full, /<img[^>]*class="[^"]*object-cover/g), 25);
  // The first games are in the first row, drawn.
  const three = preview([game(0), game(1), game(2)]);
  assert.deepEqual(
    cellsIn(three)
      .slice(0, 5)
      .map((classes) => classes.split(" ")[0]),
    [
      "relative",
      "relative",
      "relative",
      "list-preview-blank",
      "list-preview-blank",
    ],
  );
  // An answer without cells still draws the card's shape.
  const empty = preview([]);
  assert.equal(cellsIn(empty).length, 25);
  assert.equal(count(empty, /list-preview-blank/g), 24);
  assert.equal(marks(empty), 1);
  // A draft is the same card, dimmed.
  assert.match(classesOf(preview([], true))[0], /\bopacity-72\b/);
});

test("the list page draws a bingo card as its own kind", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  const start = page.indexOf('if (list.kind === "BINGO") {');
  assert.ok(start > 0, "a branch of its own");
  const branch = page.slice(
    start,
    page.indexOf("const items = [...(list.items"),
  );
  // Its chip, its download between share and the more menu, its placeholder.
  assert.match(branch, /<Grid3x3 size=\{13\} aria-hidden \/> Bingo/);
  const share = branch.indexOf("<ShareButton");
  const download = branch.indexOf("<BingoDownload");
  const more = branch.indexOf("<ListMoreActions");
  assert.ok(share > 0 && share < download && download < more);
  // The editor's frame when the card opens to be edited, as every new one
  // does from the create form; the card's frame when the list holds games;
  // and the empty state the card will draw when it holds none, which the
  // whole card used to stand in for, 545px that the comments then jumped
  // up at 1440px.
  assert.match(
    branch,
    /<Suspense\s+fallback=\{\s*isEditing \|\| cardItems\.length \? \(\s*<BingoSkeleton signedIn=\{Boolean\(user\)\} editing=\{isEditing\} \/>\s*\) : \(\s*<BingoEmpty lang=\{lang\} \/>\s*\)\s*\}\s*>/,
  );
  assert.match(branch, /items=\{cardItems\}/);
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

test("a card without games says so, in three languages, as the page's placeholder does", () => {
  for (const [lang, title, lead] of [
    ["pt-BR", "Bingo vazio", "Nenhum jogo na cartela ainda."],
    ["en", "Empty bingo", "No games on the card yet."],
    ["es", "Bingo vacío", "Ningún juego en el cartón todavía."],
  ] as const) {
    const html = renderToStaticMarkup(createElement(BingoEmpty, { lang }));
    assert.ok(html.includes(`>${title}<`), title);
    assert.ok(html.includes(`>${lead}<`), lead);
    assert.match(html, /lucide-grid3x3/);
  }
});

test("on a full card the editor's bar says it is full and what is left to do", () => {
  const hint = (
    isOwner: boolean,
    full: boolean,
    ownGames = true,
    lang: "pt-BR" | "en" | "es" = "pt-BR",
  ) => bingoEditorHint({ chosenName: null, isOwner, full, ownGames, lang });
  // Not full: a press on an empty square adds a game.
  assert.match(hint(true, false), /^Toque numa casa vazia/);
  assert.match(hint(false, false), /^Toque numa casa vazia/);
  // Full, with "Adicionar jogos" off and no empty square: the owner moves
  // or removes a game, a collaborator removes one they added, or learns
  // that none is theirs. Never an empty square to tap.
  assert.deepEqual(
    (["pt-BR", "en", "es"] as const).map((lang) =>
      hint(true, true, true, lang),
    ),
    [
      "A cartela está cheia. Toque num jogo para trocá-lo de lugar ou removê-lo.",
      "The card is full. Tap a game to move or remove it.",
      "El cartón está lleno. Toca un juego para cambiarlo de lugar o quitarlo.",
    ],
  );
  assert.deepEqual(
    (["pt-BR", "en", "es"] as const).map((lang) =>
      hint(false, true, true, lang),
    ),
    [
      "A cartela está cheia. Toque num jogo seu para removê-lo.",
      "The card is full. Tap one of yours to remove it.",
      "El cartón está lleno. Toca uno tuyo para quitarlo.",
    ],
  );
  assert.deepEqual(
    (["pt-BR", "en", "es"] as const).map((lang) =>
      hint(false, true, false, lang),
    ),
    [
      "A cartela está cheia, e nenhum dos jogos nela é seu.",
      "The card is full, and none of its games are yours.",
      "El cartón está lleno y ninguno de sus juegos es tuyo.",
    ],
  );
  // A chosen game still says what a press does with it.
  assert.equal(
    bingoEditorHint({
      chosenName: "E2E Game 3",
      isOwner: true,
      full: true,
      ownGames: true,
      lang: "pt-BR",
    }),
    "Toque em outra casa para mover E2E Game 3.",
  );
});

test("the editor's bar keeps its room and reads the hint and the full card from the card", async () => {
  const editor = await read("src/features/bingo/components/bingo-editor.tsx");
  // The words change; the bar's three lines on a phone and two wider stay,
  // so the card under it does not move when the card fills.
  assert.match(editor, /bingoEditorHintClass,\s+"m-0 line-clamp-3/);
  assert.match(editor, /const full = count >= BINGO_GAMES;/);
  assert.match(
    editor,
    /error \|\|\s+bingoEditorHint\(\{[\s\S]*?full,\s+ownGames: cells\.some\(\(game\) => game\?\.mine\),/,
  );
});

test("a completed line's edge is the gold made for edges, not the text's", async () => {
  assert.match(bingoLineRingClass, /(?:^|\s)inset-ring-gold-edge(?:\s|$)/);
  assert.doesNotMatch(bingoLineRingClass, /inset-ring-gold(?:\s|$)/);
  // One token, the dark themes' gold itself, light's its own
  // (`colour-contrast.test.mts` holds its contrast).
  const tokens = await read("src/styles/tokens.css");
  assert.match(tokens, /--achievement-gold-edge: var\(--achievement-gold\);/);
  assert.match(tokens, /--achievement-gold-edge: #[0-9a-f]{6};/);
  assert.match(tokens, /--color-gold-edge: var\(--achievement-gold-edge\);/);
  // "BINGO!" is text, on the page's own surface, and keeps the text gold.
  const marking = await read("src/features/bingo/components/bingo-marking.tsx");
  assert.match(marking, /text-gold"/);
});
