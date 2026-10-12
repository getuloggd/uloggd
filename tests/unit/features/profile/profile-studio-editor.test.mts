import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  addBlock,
  addSection,
  moveBlock,
  resizeColumns,
  stepBlock,
  updateBlockConfig,
  type Refusal,
} from "@/features/profile/layout/layout-operations.ts";
import {
  createBlock,
  type FlowSection,
  type LayoutSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  DEVICE_WIDTH,
  deviceForWidth,
  deviceFrame,
  dropTarget,
  indicatorLine,
  previewSpans,
  spanDelta,
  type ColumnBox,
} from "@/features/profile/studio/studio-geometry.ts";
import {
  blockCommand,
  dividerStep,
  workspaceCommand,
  type KeyLike,
} from "@/features/profile/studio/studio-keys.ts";
import { shareUnchanged } from "@/features/profile/studio/layout-sharing.ts";
import {
  hasAuthoredContent,
  hiddenEverywhere,
} from "@/features/profile/studio/studio-blocks.ts";
import {
  addedMessage,
  blockLabel,
  issueMessage,
  movedMessage,
  publishBlocked,
  refusalMessage,
  spansText,
  statusText,
} from "@/features/profile/studio/studio-text.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";
import type { SaveStatus } from "@/features/profile/studio/layout-saver.ts";

/**
 * The editor's own logic, apart from React and the DOM: where a drop lands,
 * how far a divider moved, which key does what, what is said when something
 * is refused or moved, and that an edit keeps every untouched block the same
 * object (which is what lets the canvas redraw one block, not all of them).
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

function ok(outcome: ReturnType<typeof addBlock>): ProfileLayout {
  assert.ok(outcome.ok, `refused: ${!outcome.ok ? outcome.reason : ""}`);
  return outcome.layout;
}

const rect = (top: number, bottom: number, left = 0, right = 300) => ({
  top,
  bottom,
  left,
  right,
});

const key = (key: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...extra,
});

// --- where a drop lands --------------------------------------------------

const columns: ColumnBox[] = [
  {
    id: "left",
    rect: rect(0, 400, 0, 300),
    blocks: [
      { id: "a", rect: rect(0, 100, 0, 300) },
      { id: "b", rect: rect(120, 220, 0, 300) },
    ],
  },
  { id: "right", rect: rect(0, 400, 330, 600), blocks: [] },
];

test("a drop goes before the first block whose middle is below the pointer", () => {
  assert.deepEqual(dropTarget(columns, 150, 20), {
    columnId: "left",
    before: "a",
    index: 0,
  });
  assert.deepEqual(dropTarget(columns, 150, 60), {
    columnId: "left",
    before: "b",
    index: 1,
  });
  assert.deepEqual(dropTarget(columns, 150, 300), {
    columnId: "left",
    before: null,
    index: 2,
  });
});

test("an empty column takes the block at its end", () => {
  assert.deepEqual(dropTarget(columns, 400, 50), {
    columnId: "right",
    before: null,
    index: 0,
  });
});

test("the gap between columns still counts, outside every column cancels", () => {
  // 310 is in the 30px gap, within the slack of the left column.
  assert.equal(dropTarget(columns, 310, 50)?.columnId, "left");
  assert.equal(dropTarget(columns, 900, 50), null);
  assert.equal(dropTarget(columns, 150, 900), null);
  assert.equal(dropTarget([], 0, 0), null);
});

test("the insertion line sits between blocks, or at the edge", () => {
  const left = columns[0];
  assert.equal(
    indicatorLine(left, { columnId: "left", before: "b", index: 1 }).y,
    110,
  );
  assert.equal(
    indicatorLine(left, { columnId: "left", before: "a", index: 0 }).y,
    -4,
  );
  assert.equal(
    indicatorLine(left, { columnId: "left", before: null, index: 2 }).y,
    224,
  );
  assert.equal(
    indicatorLine(columns[1], { columnId: "right", before: null, index: 0 }).y,
    6,
  );
});

test("a target from dropTarget is a move the operation accepts", () => {
  const layout = defaultLayout();
  const target = { columnId: "maincolumn", before: "showcase" };
  const moved = ok(moveBlock(layout, "comments", target));
  assert.deepEqual(
    columnsOf(moved.sections[1])[0].blocks.map((block) => block.id),
    ["comments", "showcase", "recentgames", "activity", "recentlists"],
  );
});

// --- dividers ---------------------------------------------------------------

test("a divider moves in whole twelfths of the section's width", () => {
  assert.equal(spanDelta(0, 1200), 0);
  assert.equal(spanDelta(49, 1200), 0);
  assert.equal(spanDelta(51, 1200), 1);
  assert.equal(spanDelta(-210, 1200), -2);
  assert.equal(spanDelta(-20, 1200), 0);
  assert.ok(!Object.is(spanDelta(-20, 1200), -0));
  assert.equal(spanDelta(100, 0), 0);
});

test("the live spans while dragging are what the drop produces", () => {
  let layout = ok(addSection(defaultLayout(), [6, 6]));
  const section = layout.sections.at(-1)!;
  for (const delta of [-9, -3, -1, 0, 2, 5, 12]) {
    const preview = previewSpans([6, 6], 0, delta);
    const outcome = resizeColumns(layout, section.id, 0, delta);
    if (outcome.ok)
      assert.deepEqual(
        columnsOf(outcome.layout.sections.at(-1)!).map((column) => column.span),
        preview,
      );
    else assert.deepEqual(preview, [6, 6]);
  }
  assert.deepEqual(previewSpans([6, 6], 0, -9), [3, 9]);
  assert.deepEqual(previewSpans([4, 4, 4], 1, 3), [4, 5, 3]);
  assert.deepEqual(previewSpans([12], 0, 2), [12]);
  layout = ok(resizeColumns(layout, section.id, 0, 2));
  assert.deepEqual(
    columnsOf(layout.sections.at(-1)!).map((column) => column.span),
    [8, 4],
  );
});

// --- frame ---------------------------------------------------------------

test("the canvas lays out as the renderer would at its width", () => {
  assert.equal(deviceForWidth(360), "mobile");
  assert.equal(deviceForWidth(767), "mobile");
  assert.equal(deviceForWidth(768), "tablet");
  assert.equal(deviceForWidth(1023), "tablet");
  assert.equal(deviceForWidth(1024), "desktop");
});

test("a device frame keeps its width and zooms out when the room is short", () => {
  assert.deepEqual(deviceFrame("mobile", 800), {
    width: DEVICE_WIDTH.mobile,
    zoom: 1,
  });
  assert.deepEqual(deviceFrame("desktop", 1400), { width: 1400, zoom: 1 });
  const narrow = deviceFrame("desktop", 600);
  assert.equal(narrow.width, 1024);
  assert.ok(narrow.zoom > 0.58 && narrow.zoom < 0.59);
  assert.equal(deviceFrame("tablet", 384).zoom, 0.5);
  assert.ok(deviceFrame("desktop", 0).zoom > 0);
});

// --- keys ------------------------------------------------------------------

test("undo and redo follow the platform's keys, and never steal a field's", () => {
  assert.equal(workspaceCommand(key("z", { ctrlKey: true }), false), "undo");
  assert.equal(workspaceCommand(key("z", { metaKey: true }), false), "undo");
  assert.equal(
    workspaceCommand(key("Z", { ctrlKey: true, shiftKey: true }), false),
    "redo",
  );
  assert.equal(workspaceCommand(key("y", { ctrlKey: true }), false), "redo");
  assert.equal(workspaceCommand(key("z", { ctrlKey: true }), true), null);
  assert.equal(workspaceCommand(key("z"), false), null);
  assert.equal(
    workspaceCommand(key("z", { ctrlKey: true, altKey: true }), false),
    null,
  );
  assert.equal(workspaceCommand(key("Escape"), true), "escape");
});

test("a focused block selects, moves and removes from the keyboard", () => {
  assert.equal(blockCommand(key("Enter")), "select");
  assert.equal(blockCommand(key(" ")), "select");
  assert.equal(blockCommand(key("ArrowUp", { altKey: true })), "move-up");
  assert.equal(blockCommand(key("ArrowDown", { altKey: true })), "move-down");
  assert.equal(blockCommand(key("ArrowDown")), null);
  assert.equal(
    blockCommand(key("ArrowDown", { altKey: true, ctrlKey: true })),
    null,
  );
  assert.equal(blockCommand(key("Delete")), "remove");
  assert.equal(blockCommand(key("Backspace")), "remove");
  assert.equal(blockCommand(key("Escape")), "deselect");
  assert.equal(blockCommand(key("d", { ctrlKey: true })), null);
});

test("a divider steps one twelfth per arrow", () => {
  assert.equal(dividerStep(key("ArrowLeft")), -1);
  assert.equal(dividerStep(key("ArrowDown")), -1);
  assert.equal(dividerStep(key("ArrowRight")), 1);
  assert.equal(dividerStep(key("ArrowUp")), 1);
  assert.equal(dividerStep(key("ArrowRight", { ctrlKey: true })), null);
  assert.equal(dividerStep(key("Home")), null);
});

// --- sharing ---------------------------------------------------------------

test("an edit to one block keeps every other block the same object", () => {
  const before = defaultLayout();
  const edited = ok(
    updateBlockConfig(before, "recentgames", { title: "Na estante" }),
  );
  const shared = shareUnchanged(before, edited);
  assert.deepEqual(shared, edited);
  assert.equal(shared.sections[0], before.sections[0]);
  assert.equal(shared.page, before.page);
  const [main, mainBefore] = [shared.sections[1], before.sections[1]];
  assert.notEqual(main, mainBefore);
  for (const [index, block] of columnsOf(main)[0].blocks.entries()) {
    if (block.id === "recentgames")
      assert.notEqual(block, columnsOf(mainBefore)[0].blocks[index]);
    else assert.equal(block, columnsOf(mainBefore)[0].blocks[index]);
  }
});

test("a move keeps the moved block's object, and a no-op is the same document", () => {
  const before = defaultLayout();
  assert.equal(shareUnchanged(before, structuredClone(before)), before);
  const moved = shareUnchanged(before, ok(stepBlock(before, "shortcuts", 1)));
  const block = columnsOf(moved.sections[1])[0].blocks[0];
  assert.equal(block.id, "shortcuts");
  assert.equal(block, columnsOf(before.sections[0])[0].blocks[1]);
  assert.equal(columnsOf(moved.sections[0])[0].blocks.length, 1);
});

test("a section setting change is seen even when its columns are untouched", () => {
  const before = defaultLayout();
  const next = structuredClone(before);
  (next.sections[1] as FlowSection).gap = "sm";
  const shared = shareUnchanged(before, next);
  assert.equal((shared.sections[1] as FlowSection).gap, "sm");
  assert.equal(
    columnsOf(shared.sections[1])[0],
    columnsOf(before.sections[1])[0],
  );
});

// --- content -----------------------------------------------------------------

test("only what the owner wrote or picked asks before it is removed", () => {
  const text = createBlock("text", "textblock1");
  assert.equal(hasAuthoredContent(text), false);
  assert.equal(
    hasAuthoredContent({ ...text, config: { title: "", body: "Oi" } }),
    true,
  );
  const games = createBlock("games", "gamesblock1");
  assert.equal(hasAuthoredContent(games), false);
  assert.equal(
    hasAuthoredContent({
      ...games,
      config: { ...games.config, source: "selected", slugs: ["hades"] },
    }),
    true,
  );
  assert.equal(hasAuthoredContent(createBlock("activity", "activity1")), false);
  const hidden = {
    ...text,
    visibility: { mobile: false, tablet: false, desktop: false },
  };
  assert.equal(hiddenEverywhere(hidden), true);
  assert.equal(hiddenEverywhere(text), false);
});

/** The columns of a section that has them; these layouts are flow sections. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  if (section.kind !== "flow") throw new Error(`${section.id} is a canvas`);
  return section.columns;
}

// --- words -------------------------------------------------------------------

const REFUSALS: Refusal[] = [
  "not_found",
  "limit",
  "max_of_type",
  "required",
  "edge",
  "span",
  "invalid",
  "too_large",
  "locked",
  "bounds",
  "canvas",
];

test("every refusal has a sentence in all three languages", () => {
  for (const reason of REFUSALS) {
    const said = LANGS.map((lang) =>
      refusalMessage(lang, reason, { type: "games" }),
    );
    for (const text of said) {
      assert.ok(text.length > 10, `${reason}: ${text}`);
      assert.ok(!text.includes(EM_DASH), `${reason} has an em dash`);
    }
    assert.equal(new Set(said).size, 3, `${reason} is not translated`);
  }
  assert.match(
    refusalMessage("pt-BR", "max_of_type", { type: "activity" }),
    /só pode aparecer uma vez/,
  );
  assert.match(
    refusalMessage("en", "max_of_type", { type: "games" }),
    /6 Games blocks/,
  );
});

test("a refused add names the block type", () => {
  let layout = defaultLayout();
  const outcome = addBlock(layout, "activity");
  assert.equal(outcome.ok, false);
  if (!outcome.ok)
    assert.match(
      refusalMessage("pt-BR", outcome.reason, { type: "activity" }),
      /Atividade/,
    );
  layout = ok(addBlock(layout, "text"));
  assert.ok(layout);
});

test("a move is described by where the block landed", () => {
  const layout = ok(stepBlock(defaultLayout(), "shortcuts", 1));
  assert.equal(
    movedMessage("pt-BR", layout, "shortcuts"),
    "Atalhos agora está na seção 2, posição 1.",
  );
  assert.equal(
    movedMessage("en", layout, "shortcuts"),
    "Shortcuts moved to section 2, position 1.",
  );
  assert.equal(
    movedMessage("es", layout, "shortcuts"),
    "Atajos ahora está en la sección 2, posición 1.",
  );
  const columns = ok(addSection(layout, [4, 8]));
  const section = columns.sections.at(-1)!;
  const placed = ok(
    addBlock(columns, "heading", { columnId: columnsOf(section)[1].id }),
  );
  const heading = columnsOf(placed.sections.at(-1)!)[1].blocks[0].id;
  assert.equal(
    addedMessage("en", placed, heading),
    "New Heading block at section 3, column 2, position 1.",
  );
  assert.equal(movedMessage("en", placed, "missing"), "");
});

test("a block goes by its own title when it has one", () => {
  const block = createBlock("games", "gamesblock1");
  assert.equal(blockLabel("pt-BR", block), "Jogos");
  assert.equal(
    blockLabel("pt-BR", {
      ...block,
      config: { ...block.config, title: "  Zerados em 2026 " },
    }),
    "Zerados em 2026",
  );
  const heading = createBlock("heading", "headingone");
  assert.equal(
    blockLabel("en", { ...heading, config: { text: "Hi", size: "lg" } }),
    "Hi",
  );
});

test("the save status and the publish button say the same thing everywhere", () => {
  for (const lang of LANGS) {
    const statuses: SaveStatus[] = [
      { state: "saved", at: null },
      { state: "pending" },
      { state: "saving" },
      { state: "retrying", attempt: 1, delay: 2000 },
      {
        state: "invalid",
        issues: [{ code: "too_large", message: "x" }],
        message: "",
      },
      { state: "conflict", serverVersion: 3 },
      { state: "denied" },
    ];
    for (const status of statuses) {
      const text = statusText(lang, status);
      assert.ok(text.length > 3);
      assert.ok(!text.includes(EM_DASH));
    }
  }
  assert.equal(statusText("en", { state: "saved", at: null }), "Saved");
  assert.equal(
    statusText("en", { state: "retrying", attempt: 1, delay: 1 }, false),
    "Offline, retrying",
  );
  assert.match(
    statusText("pt-BR", {
      state: "invalid",
      issues: [{ code: "too_many_of_type", message: "x", type: "games" }],
      message: "",
    }),
    /^Não salvo: O perfil já tem 6 blocos de Jogos/,
  );
  // Waiting or in flight: Publish sends the save first, so it stays open.
  assert.equal(publishBlocked("en", { state: "pending" }, true), null);
  assert.equal(publishBlocked("en", { state: "saving" }, true), null);
  assert.equal(publishBlocked("en", { state: "saved", at: null }, true), null);
  assert.ok(publishBlocked("en", { state: "saved", at: null }, false));
  assert.ok(
    publishBlocked("en", { state: "conflict", serverVersion: 2 }, true),
  );
  assert.ok(publishBlocked("en", { state: "denied" }, true));
  assert.ok(
    publishBlocked("en", { state: "retrying", attempt: 1, delay: 1 }, true),
  );
  assert.equal(
    issueMessage("en", { code: "spans" }),
    refusalMessage("en", "span"),
  );
  assert.equal(spansText("en", [4, 8]), "4 / 8 of 12");
});
