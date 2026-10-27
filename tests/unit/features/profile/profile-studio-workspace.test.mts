import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import { duplicateSection } from "@/features/profile/layout/layout-operations.ts";
import {
  BLOCKS,
  BLOCK_CATEGORIES,
  BLOCK_TYPES,
  CATEGORY_NAMES,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  searchBlockTypes,
  searchKey,
} from "@/features/profile/studio/studio-blocks.ts";
import {
  EDGE_ARM_TRAVEL,
  FRAME_BORDER,
  armedDelta,
  canvasFrame,
  startEdgeArming,
  updateEdgeArming,
} from "@/features/profile/studio/studio-geometry.ts";
import {
  escapeAction,
  workspaceCommand,
} from "@/features/profile/studio/studio-keys.ts";
import {
  panelOpen,
  parsePanelPrefs,
} from "@/features/profile/studio/studio-panels.ts";
import {
  refusalMessage,
  refusedType,
} from "@/features/profile/studio/studio-text.ts";

/**
 * The workspace's own decisions, apart from React: how the canvas frame is
 * sized and zoomed, when a drag may scroll it, what the palette's search
 * finds, which panels start open, and what "?" and Escape do.
 */

const key = (value: string, mods: Partial<Record<string, boolean>> = {}) => ({
  key: value,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  altKey: false,
  ...mods,
});

// --- frame -------------------------------------------------------------------

test("the frame is not drawn before the canvas is measured", () => {
  assert.equal(
    canvasFrame({ device: "desktop", available: 0, gutter: 36 }),
    null,
  );
});

test("fit zooms a frame out until it fits, rounding down, never in", () => {
  const chrome = 2 * (36 + FRAME_BORDER);
  // Beside both panels on a 1024px window: the 1024px page and its margins
  // in 416 pixels.
  const narrow = canvasFrame({ device: "desktop", available: 416, gutter: 36 });
  assert.ok(narrow);
  assert.equal(narrow.width, 1024 + chrome);
  assert.ok(narrow.width * narrow.zoom <= 416, "never wider than the room");
  assert.ok(narrow.zoom > 0.37 && narrow.zoom < 0.38, String(narrow.zoom));
  assert.equal(narrow.zoom, narrow.fit);
  // Room to spare: a desktop takes all of it, a phone keeps its width.
  assert.deepEqual(
    canvasFrame({ device: "desktop", available: 1500, gutter: 36 }),
    { width: 1500, zoom: 1, fit: 1 },
  );
  assert.deepEqual(
    canvasFrame({ device: "mobile", available: 1500, gutter: 16 }),
    { width: 390 + 2 * (16 + FRAME_BORDER), zoom: 1, fit: 1 },
  );
  // Any width a window gives: the zoomed frame always fits in its room.
  for (let available = 300; available < 2000; available += 37) {
    const frame = canvasFrame({ device: "desktop", available, gutter: 36 })!;
    assert.ok(frame.width * frame.zoom <= available, String(available));
  }
});

test("a fixed zoom keeps its size and lets the canvas scroll sideways", () => {
  const full = canvasFrame({
    device: "desktop",
    available: 600,
    gutter: 36,
    zoom: 1,
  })!;
  assert.equal(full.zoom, 1);
  assert.ok(full.width > 600, "wider than the room: it scrolls");
  assert.ok(full.fit < 1, "fit is still reported, for the menu");
  // Zoomed out on purpose, a desktop page takes the room the zoom gives it.
  const half = canvasFrame({
    device: "desktop",
    available: 1200,
    gutter: 36,
    zoom: 0.5,
  })!;
  assert.equal(half.zoom, 0.5);
  assert.equal(half.width, 2400);
  // A tablet keeps its width at any zoom.
  const tablet = canvasFrame({
    device: "tablet",
    available: 1200,
    gutter: 24,
    zoom: 0.75,
  })!;
  assert.equal(tablet.width, 768 + 2 * (24 + FRAME_BORDER));
});

// --- edge scroll -------------------------------------------------------------

test("a drag started in an edge band does not scroll toward that edge at once", () => {
  // A canvas from 60 to 900: the bands are 180px deep.
  const arming = startEdgeArming(80, 60, 900);
  assert.equal(arming.low, false, "started in the top band");
  assert.equal(arming.high, true);
  assert.equal(armedDelta(-12, arming), 0, "upward scroll held back");
  assert.equal(armedDelta(9, arming), 9, "the other edge works");
  // Wandering inside the band does not arm it...
  const wandering = updateEdgeArming(arming, 90, 60, 900);
  assert.equal(wandering.low, false);
  // ...a deliberate push toward the edge does...
  const pushed = updateEdgeArming(arming, 80 - EDGE_ARM_TRAVEL, 60, 900);
  assert.equal(pushed.low, true);
  assert.equal(armedDelta(-12, pushed), -12);
  // ...and so does leaving the band, for good.
  const left = updateEdgeArming(arming, 400, 60, 900);
  assert.equal(left.low, true);
  assert.equal(updateEdgeArming(left, 70, 60, 900).low, true);
});

test("a drag from outside the canvas, such as the palette, is armed everywhere", () => {
  const fromPalette = startEdgeArming(20, 300, 1200);
  assert.deepEqual(
    { low: fromPalette.low, high: fromPalette.high },
    { low: true, high: true },
  );
  const middle = startEdgeArming(480, 60, 900);
  assert.ok(middle.low && middle.high);
  assert.equal(updateEdgeArming(middle, 500, 60, 900), middle);
});

// --- search ------------------------------------------------------------------

test("the palette's search ignores case and accents, in the reader's language", () => {
  assert.equal(searchKey("  Seção GALERÍA "), "secao galeria");
  // The gallery block is found by the collection's name in every language,
  // and by what it holds.
  assert.ok(searchBlockTypes("galeria", 0).includes("screenshots"));
  assert.ok(searchBlockTypes("GALERÍA", 2).includes("screenshots"));
  assert.ok(searchBlockTypes("clips", 1).includes("screenshots"));
  assert.deepEqual(searchBlockTypes("", 0), [...BLOCK_TYPES]);
  assert.deepEqual(searchBlockTypes("   ", 1), [...BLOCK_TYPES]);
  assert.ok(searchBlockTypes("cabecalho", 0).includes("identity"));
  assert.ok(searchBlockTypes("CABEÇALHO", 0).includes("identity"));
  assert.ok(searchBlockTypes("header", 1).includes("identity"));
  assert.ok(searchBlockTypes("comment", 1).includes("comments"));
  // Every word has to be there, anywhere in the name or the description.
  assert.ok(
    searchBlockTypes("comment wall", 1).length <=
      searchBlockTypes("comment", 1).length,
  );
  assert.deepEqual(searchBlockTypes("zzzz nothing", 0), []);
  // The order is the registry's, so results do not jump around as you type.
  const found = searchBlockTypes("a", 0);
  assert.deepEqual(
    found,
    BLOCK_TYPES.filter((type) => found.includes(type)),
  );
});

test("a palette category groups several blocks, never one block under its own name", () => {
  // "Números" was a category holding only the block "Números": titled, it
  // said the word twice, and untitled it read as one more row of
  // "Comunidade" above it (2026-10-26). The counts sit under "Identidade".
  for (const category of BLOCK_CATEGORIES)
    assert.ok(
      BLOCK_TYPES.filter((type) => BLOCKS[type].category === category).length >
        1,
      category,
    );
  assert.equal(BLOCKS.stats.category, "identity");
  for (const lang of [0, 1, 2] as const)
    for (const category of BLOCK_CATEGORIES)
      assert.notEqual(
        CATEGORY_NAMES[category][lang],
        BLOCKS.stats.name[lang],
        `${category} ${lang}`,
      );
});

// --- panels ------------------------------------------------------------------

test("panels start open from xl, and below it the palette folds", () => {
  const none = { prefs: {}, selected: false };
  assert.equal(panelOpen("insert", { ...none, wide: true }), true);
  assert.equal(panelOpen("properties", { ...none, wide: true }), true);
  assert.equal(panelOpen("insert", { ...none, wide: false }), false);
  assert.equal(panelOpen("properties", { ...none, wide: false }), false);
  // Below xl the properties open while something is selected.
  assert.equal(
    panelOpen("properties", { prefs: {}, wide: false, selected: true }),
    true,
  );
  assert.equal(
    panelOpen("insert", { prefs: {}, wide: false, selected: true }),
    false,
  );
});

test("the owner's own choice wins over the defaults", () => {
  assert.equal(
    panelOpen("insert", {
      prefs: { insert: true },
      wide: false,
      selected: false,
    }),
    true,
  );
  assert.equal(
    panelOpen("properties", {
      prefs: { properties: false },
      wide: true,
      selected: true,
    }),
    false,
  );
});

test("stored panel choices are read defensively", () => {
  assert.deepEqual(parsePanelPrefs(null), {});
  assert.deepEqual(parsePanelPrefs("not json"), {});
  assert.deepEqual(parsePanelPrefs("[true]"), {});
  assert.deepEqual(
    parsePanelPrefs('{"insert":false,"properties":"yes","other":true}'),
    { insert: false },
  );
});

// --- keys --------------------------------------------------------------------

test("? opens the shortcuts, but never while typing", () => {
  assert.equal(workspaceCommand(key("?", { shiftKey: true }), false), "help");
  assert.equal(workspaceCommand(key("?"), false), "help");
  assert.equal(workspaceCommand(key("?", { shiftKey: true }), true), null);
  assert.equal(workspaceCommand(key("?", { ctrlKey: true }), false), null);
  assert.equal(workspaceCommand(key("?", { altKey: true }), false), null);
  assert.equal(workspaceCommand(key("/"), false), null);
});

test("Escape in the properties goes back to the selection before letting go", () => {
  assert.equal(
    escapeAction({ preview: false, selected: true, inProperties: true }),
    "return-to-canvas",
  );
  assert.equal(
    escapeAction({ preview: false, selected: true, inProperties: false }),
    "deselect",
  );
  assert.equal(
    escapeAction({ preview: false, selected: false, inProperties: true }),
    "deselect",
  );
  assert.equal(
    escapeAction({ preview: true, selected: true, inProperties: true }),
    "leave-preview",
  );
});

// --- refusals ----------------------------------------------------------------

test("a refused section copy names the block that may appear only once", () => {
  const layout = defaultLayout();
  // The header's section holds the header, which may appear once.
  const outcome = duplicateSection(layout, layout.sections[0].id);
  assert.equal(outcome.ok, false);
  if (outcome.ok) return;
  const type = refusedType(outcome);
  assert.ok(type, "the type comes from the refusal's detail");
  assert.match(refusalMessage("pt-BR", outcome.reason, { type }), /uma vez/);
  // Other details (a field's message) are never taken for a type.
  assert.equal(
    refusedType({ reason: "invalid", detail: "identity" }),
    undefined,
  );
  assert.equal(
    refusedType({ reason: "max_of_type", detail: "not-a-type" }, "text"),
    "text",
  );
});
