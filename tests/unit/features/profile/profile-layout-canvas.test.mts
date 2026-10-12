import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCKS,
  createBlock,
  type CanvasSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  CASCADE_STEP,
  EMBEDDABLE_BLOCK_TYPES,
  ELEMENT_DEFAULTS,
  ELEMENT_NAMES,
  ELEMENT_TYPES,
  clampBox,
  normalizeRotation,
  spotTaken,
} from "@/features/profile/layout/layout-canvas.ts";
import {
  CANVAS_ASPECT,
  LAYOUT_LIMITS,
  LAYOUT_SCHEMA,
  MIN_ELEMENT_SIZE,
} from "@/features/profile/layout/profile-layout.ts";
import {
  layoutBlocks,
  readStoredLayout,
  readStoredLayoutReport,
  upgradeLayout,
  validateLayout,
} from "@/features/profile/layout/layout-validation.ts";
import {
  addBlock,
  countOfType,
  duplicateBlock,
  duplicateSection,
  findBlock,
  findEmbeddedBlock,
  layoutIds,
  moveBlock,
  removeBlock,
  removeSection,
  setBlockHidden,
  setBlockVisibility,
  stepBlock,
  updateBlockConfig,
  updateBlockStyle,
  updateSection,
  updatePage,
  type Outcome,
} from "@/features/profile/layout/layout-operations.ts";
import {
  addCanvasSection,
  addElement,
  cannotAddElement,
  copyElements,
  duplicateElements,
  moveElements,
  pasteElements,
  removeElements,
  reorderElement,
  resizeElement,
  rotateElement,
  setElementHidden,
  setElementLocked,
  setElementOpacity,
  setElementVisibility,
  updateCanvas,
  updateElementBox,
  updateElementConfig,
  updatePageBackground,
  updateSectionBackground,
} from "@/features/profile/layout/canvas-operations.ts";
import { blockedLayout } from "@/features/profile/layout/blocked-layout.ts";
import {
  alignBoxes,
  distributeBoxes,
  nudge,
  snapBox,
} from "@/features/profile/studio/studio-geometry.ts";

/**
 * Schema 2: the canvas, its elements, the backgrounds and the new style
 * fields; the upgrade of a stored schema 1 document; and every canvas
 * operation. The same three gates as the flow tests: what the server lets
 * through, what the page reads, what an edit can produce.
 */

function ok(outcome: Outcome): ProfileLayout {
  if (!outcome.ok)
    assert.fail(`refused: ${outcome.reason} ${outcome.detail ?? ""}`);
  assert.equal(validateLayout(outcome.layout).ok, true, "result must validate");
  return outcome.layout;
}

function refused(outcome: Outcome, reason: string) {
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.reason, reason);
}

/** The default layout with an empty canvas at the end, and the canvas's id. */
function withCanvas(aspect = 0.5) {
  const outcome = addCanvasSection(defaultLayout(), { aspect });
  const layout = ok(outcome);
  const canvasId = outcome.ok ? outcome.focus! : "";
  return { layout, canvasId };
}

const canvasOf = (layout: ProfileLayout, id: string): CanvasSection => {
  const section = layout.sections.find((section) => section.id === id);
  if (!section || section.kind !== "canvas") assert.fail(`${id} is no canvas`);
  return section;
};

const elementIds = (layout: ProfileLayout, canvasId: string) =>
  canvasOf(layout, canvasId).elements.map((element) => element.id);

const focusOf = (outcome: Outcome) => (outcome.ok ? outcome.focus! : "");

/** A schema 1 document exactly as a replica of that build stored it. */
const STORED_V1 = {
  schema: 1,
  page: { width: "wide", density: "compact" },
  sections: [
    {
      id: "headersection",
      gap: "md",
      tablet: "columns",
      stackOrder: "natural",
      surface: "none",
      valign: "start",
      columns: [
        {
          id: "headercolumn",
          span: 12,
          blocks: [
            {
              id: "identity",
              type: "identity",
              visibility: { mobile: true, tablet: true, desktop: true },
              style: {
                surface: "none",
                padding: "none",
                align: "start",
                height: "auto",
              },
              config: {
                variant: "hero",
                banner: true,
                bio: true,
                connections: true,
                social: true,
              },
            },
            {
              id: "oldimage",
              type: "image",
              visibility: { mobile: true, tablet: false, desktop: true },
              style: {
                surface: "panel",
                padding: "md",
                align: "center",
                height: "auto",
              },
              config: {
                screenshot: "AbCdEf123",
                aspect: "4/3",
                fit: "contain",
                caption: "Antiga",
              },
            },
            {
              id: "emptyimage",
              type: "image",
              visibility: { mobile: true, tablet: true, desktop: true },
              style: {
                surface: "none",
                padding: "none",
                align: "start",
                height: "auto",
              },
              config: {
                screenshot: null,
                aspect: "16/9",
                fit: "cover",
                caption: "",
              },
            },
          ],
        },
      ],
    },
  ],
};

test("the schema is 2 and a stored schema 1 document is upgraded on read", () => {
  assert.equal(LAYOUT_SCHEMA, 2);
  assert.equal(defaultLayout().schema, 2);
  // The strict gate alone refuses schema 1: a save upgrades it first
  // (profile-layout-api.test.mts holds that path).
  assert.equal(validateLayout(STORED_V1).ok, false);
  const report = readStoredLayoutReport(STORED_V1);
  const read = report.layout;
  assert.ok(read, "the old document reads");
  assert.equal(report.incomplete, false, "nothing was dropped");
  assert.equal(read.schema, 2);
  assert.deepEqual(read.page, {
    width: "wide",
    density: "compact",
    background: null,
  });
  const section = read.sections[0];
  assert.equal(section.kind, "flow");
  assert.equal(section.background, null);
  if (section.kind !== "flow") return;
  const [identity, image, empty] = section.columns[0].blocks;
  // The new style fields at "nothing"; the old ones as they were.
  assert.deepEqual(image.style, {
    surface: "panel",
    padding: "md",
    align: "center",
    height: "auto",
    background: null,
    radius: "none",
    border: "none",
    shadow: "none",
  });
  assert.equal(identity.style.radius, "none");
  // The image's screenshot became a source of that kind, and nothing else moved.
  assert.equal(image.type, "image");
  if (image.type === "image")
    assert.deepEqual(image.config, {
      source: { kind: "screenshot", id: "AbCdEf123" },
      alt: "",
      aspect: "4/3",
      fit: "contain",
      caption: "Antiga",
    });
  assert.equal(image.visibility.tablet, false);
  if (empty.type === "image") assert.equal(empty.config.source, null);
  // What was read is a document the server now accepts.
  assert.equal(validateLayout(read).ok, true);
  // An unknown schema still falls back.
  assert.equal(readStoredLayout({ ...STORED_V1, schema: 3 }), null);
});

/**
 * A schema 2 document with nothing the owner no longer chooses: a picture
 * behind a section and a block, a canvas with a text, a coloured shape and
 * an embedded block.
 */
function withoutColoursYet(): ProfileLayout {
  const { layout, canvasId } = withCanvas(0.5);
  let next = ok(
    addElement(layout, canvasId, {
      type: "text",
      box: { x: 0.1, y: 0.1, w: 0.5, h: 0.1 },
      config: { text: "Olá", padding: "sm" },
    }),
  );
  next = ok(
    addElement(next, canvasId, {
      type: "shape",
      box: { x: 0, y: 0, w: 1, h: 0.5 },
      config: { fill: "#112233", stroke: "#abcdef", strokeWidth: 2 },
    }),
  );
  next = ok(removeBlock(next, "shortcuts"));
  next = ok(
    addElement(next, canvasId, {
      type: "block",
      block: "shortcuts",
      box: { x: 0.5, y: 0.3, w: 0.4, h: 0.15 },
    }),
  );
  const picture = {
    media: { kind: "cover", slug: "celeste" },
    fit: "cover",
    position: "top",
    dim: 60,
    tone: "auto",
  } as const;
  next = ok(updateSectionBackground(next, "mainsection", picture));
  return ok(updateBlockStyle(next, "identity", { background: picture }));
}

/** The same document as a build that still offered colours saved it. */
function withOldColours(clean: ProfileLayout) {
  const old = JSON.parse(JSON.stringify(clean));
  const tint = { fit: "cover", position: "center", dim: 0, tone: "auto" };
  // A colour alone, which the current model has nothing left of.
  old.page.background = { color: "#101010", media: null, ...tint };
  for (const section of old.sections) {
    if (section.background) section.background.color = "#202020";
    else section.background = { color: "#303030", media: null, ...tint };
    for (const column of section.columns ?? [])
      for (const block of column.blocks) block.style.textColor = "#eeeeee";
    for (const element of section.elements ?? []) {
      if (element.type === "text")
        Object.assign(element.config, {
          color: "#ff0000",
          background: "#000000",
          radius: "md",
        });
      if (element.type === "block") {
        element.config.block.style.textColor = null;
        element.config.block.style.background = {
          color: "#404040",
          media: null,
          ...tint,
        };
      }
    }
  }
  return old;
}

test("a document saved with colours loses them, and nothing else, on every path in", () => {
  const clean = withoutColoursYet();
  const old = withOldColours(clean);
  // Refused as it is: the strict gate knows none of those keys...
  assert.equal(validateLayout(old).ok, false);
  // ...but every way in takes them out first. A stored draft or published
  // copy reads as the clean document, with nothing reported as dropped.
  const report = readStoredLayoutReport(old);
  assert.equal(report.incomplete, false);
  assert.deepEqual(report.layout, clean);
  // A save (an older editor, an API client) is upgraded the same way.
  const saved = validateLayout(upgradeLayout(old));
  assert.ok(saved.ok);
  if (saved.ok) assert.deepEqual(saved.layout, clean);
  // The shape keeps its colours; the text keeps everything that is not one.
  const canvas = report.layout?.sections.find(
    (section) => section.kind === "canvas",
  );
  assert.ok(canvas?.kind === "canvas");
  const [text, shape] = canvas.elements;
  assert.deepEqual(text.config, {
    ...ELEMENT_DEFAULTS.text(),
    text: "Olá",
    padding: "sm",
  });
  assert.ok(shape.type === "shape");
  assert.equal(shape.config.fill, "#112233");
  assert.equal(shape.config.stroke, "#abcdef");
  // A background left with no picture is no background; one with a picture
  // keeps it, darkened as it was.
  assert.equal(report.layout?.page.background, null);
  assert.equal(report.layout?.sections[0].background, null);
  assert.deepEqual(
    report.layout?.sections[1].background,
    clean.sections[1].background,
  );
  // And it round-trips: what was read reads again as itself, and a clean
  // document passes the upgrade untouched.
  const again = readStoredLayout(JSON.parse(JSON.stringify(report.layout)));
  assert.deepEqual(again, clean);
  assert.deepEqual(upgradeLayout(clean), clean);
  // A schema 1 document has no colours to lose and still upgrades.
  assert.ok(readStoredLayout(STORED_V1));
});

test("a background waiting for its picture is kept, one that only had a colour is not", () => {
  const { layout, canvasId } = withCanvas();
  const waiting = {
    media: null,
    fit: "cover",
    position: "center",
    dim: 60,
    tone: "auto",
  } as const;
  const next = ok(updateSectionBackground(layout, canvasId, waiting));
  assert.deepEqual(readStoredLayout(next), next);
  const coloured = JSON.parse(JSON.stringify(next));
  coloured.sections[2].background.color = null;
  assert.equal(readStoredLayout(coloured)?.sections[2].background, null);
});

test("a canvas section validates with its elements and refuses what is outside", () => {
  const { layout, canvasId } = withCanvas(0.5);
  const canvas = canvasOf(layout, canvasId);
  assert.equal(canvas.aspect, 0.5);
  assert.equal(canvas.phone, "scale");
  assert.deepEqual(canvas.elements, []);
  const loose = () => JSON.parse(JSON.stringify(layout));

  const outside = loose();
  outside.sections[2].elements.push({
    id: "elementone",
    type: "shape",
    box: { x: 0.9, y: 0, w: 0.2, h: 0.1 },
    rotation: 0,
    opacity: 1,
    locked: false,
    visibility: { mobile: true, tablet: true, desktop: true },
    config: {
      shape: "rect",
      fill: "#112233",
      stroke: null,
      strokeWidth: 0,
      radius: "none",
    },
  });
  const result = validateLayout(outside);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.issues[0].code, "out_of_bounds");

  const tall = loose();
  tall.sections[2].elements.push({
    ...outside.sections[2].elements[0],
    box: { x: 0, y: 0.45, w: 0.2, h: 0.1 },
  });
  assert.equal(validateLayout(tall).ok, false, "y + h past the aspect");

  for (const aspect of [CANVAS_ASPECT.min - 0.01, CANVAS_ASPECT.max + 0.01]) {
    const bad = loose();
    bad.sections[2].aspect = aspect;
    assert.equal(validateLayout(bad).ok, false, `aspect ${aspect}`);
  }

  // Unknown element types and unknown keys are refused like blocks.
  const script = loose();
  script.sections[2].elements.push({
    ...outside.sections[2].elements[0],
    box: { x: 0, y: 0, w: 0.2, h: 0.1 },
    type: "iframe",
    config: { src: "https://evil.example" },
  });
  assert.equal(validateLayout(script).ok, false);
  const extra = loose();
  extra.sections[2].elements.push({
    ...outside.sections[2].elements[0],
    box: { x: 0, y: 0, w: 0.2, h: 0.1 },
    href: "https://evil.example",
  });
  assert.equal(validateLayout(extra).ok, false);
  // A stored document with an element this build does not know keeps the rest.
  const stored = readStoredLayoutReport(script);
  assert.ok(stored.layout);
  assert.equal(stored.incomplete, true);
  assert.deepEqual(canvasOf(stored.layout, canvasId).elements, []);
});

test("shape colours are #rrggbb, text has none, alt text is one line, canvas text keeps its line breaks", () => {
  const { layout, canvasId } = withCanvas();
  const added = addElement(layout, canvasId, { type: "text" });
  const withText = ok(added);
  const textId = focusOf(added);
  // A text has no colour, background or corners of its own to set.
  for (const patch of [
    { color: "#a1b2c3" },
    { background: "#000000" },
    { radius: "md" },
  ])
    refused(updateElementConfig(withText, textId, patch), "invalid");
  const shaped = addElement(withText, canvasId, { type: "shape" });
  const shapeId = focusOf(shaped);
  ok(updateElementConfig(ok(shaped), shapeId, { fill: "#A1b2C3" }));
  ok(updateElementConfig(ok(shaped), shapeId, { stroke: null }));
  for (const fill of ["#abc", "red", "#aabbccdd"])
    refused(updateElementConfig(ok(shaped), shapeId, { fill }), "invalid");
  ok(updateElementConfig(withText, textId, { text: "Oi\ntudo bem?" }));
  refused(
    updateElementConfig(withText, textId, { text: "x\u0000" }),
    "invalid",
  );
  refused(
    updateElementConfig(withText, textId, {
      text: "x".repeat(LAYOUT_LIMITS.canvasText + 1),
    }),
    "invalid",
  );
  refused(updateElementConfig(withText, textId, { size: 0.5 }), "invalid");
  refused(updateElementConfig(withText, textId, { font: "comic" }), "invalid");

  const image = addElement(withText, canvasId, { type: "image" });
  const withImage = ok(image);
  const imageId = focusOf(image);
  ok(updateElementConfig(withImage, imageId, { alt: "Minha foto é 🎮" }));
  refused(
    updateElementConfig(withImage, imageId, { alt: "duas\nlinhas" }),
    "invalid",
  );
  refused(
    updateElementConfig(withImage, imageId, {
      alt: "x".repeat(LAYOUT_LIMITS.alt + 1),
    }),
    "invalid",
  );
  // Sources are references, never URLs.
  ok(
    updateElementConfig(withImage, imageId, {
      source: { kind: "cover", slug: "hollow-knight" },
    }),
  );
  ok(
    updateElementConfig(withImage, imageId, {
      source: { kind: "media", id: "MediaOne1" },
    }),
  );
  refused(
    updateElementConfig(withImage, imageId, {
      source: { kind: "url", url: "https://evil.example/x.png" },
    }),
    "invalid",
  );
  refused(
    updateElementConfig(withImage, imageId, {
      source: { kind: "cover", slug: "Bad Slug" },
    }),
    "invalid",
  );
  // Block styles have no text colour, and backgrounds no colour, any more.
  refused(
    updateBlockStyle(layout, "shortcuts", {
      textColor: "#ffffff",
    } as never),
    "invalid",
  );
  refused(
    updateBlockStyle(layout, "shortcuts", { radius: "huge" as never }),
    "invalid",
  );
  const background = {
    media: { kind: "cover", slug: "celeste" } as const,
    fit: "cover" as const,
    position: "center" as const,
    dim: 30,
    tone: "auto" as const,
  };
  ok(updatePageBackground(layout, background));
  ok(updateSectionBackground(layout, "mainsection", background));
  ok(updateSectionBackground(layout, canvasId, background));
  refused(updatePageBackground(layout, { ...background, dim: 90 }), "invalid");
  // The tone is one of three, and a background without one is not a background.
  for (const tone of ["light", "dark"] as const)
    ok(updatePageBackground(layout, { ...background, tone }));
  refused(
    updatePageBackground(layout, { ...background, tone: "dim" as never }),
    "invalid",
  );
  const toneless: Record<string, unknown> = { ...background };
  delete toneless.tone;
  refused(updatePageBackground(layout, toneless as never), "invalid");
  refused(
    updatePageBackground(layout, {
      ...background,
      color: "#101010",
    } as never),
    "invalid",
  );
  refused(updateSectionBackground(layout, "nowhere", background), "not_found");
  refused(
    updatePage(layout, { background: { ...background, dim: -1 } }),
    "invalid",
  );
  ok(updatePageBackground(ok(updatePageBackground(layout, background)), null));
});

test("every element type has a name in three languages and defaults that validate", () => {
  for (const type of ELEMENT_TYPES) assert.equal(ELEMENT_NAMES[type].length, 3);
  const { layout, canvasId } = withCanvas(1);
  // The shortcuts are a singleton the default layout already holds.
  let next = ok(removeBlock(layout, "shortcuts"));
  for (const type of ["image", "text", "shape"] as const)
    next = ok(addElement(next, canvasId, { type }));
  for (const block of EMBEDDABLE_BLOCK_TYPES)
    next = ok(addElement(next, canvasId, { type: "block", block }));
  assert.equal(canvasOf(next, canvasId).elements.length, 8);
  // A block type a canvas cannot hold is refused by the types, and at runtime.
  refused(
    addElement(next, canvasId, {
      type: "block",
      block: "activity" as never,
    }),
    "invalid",
  );
});

test("counts and singleton rules span the flow and the canvases", () => {
  const { layout, canvasId } = withCanvas();
  // Shortcuts is a singleton already in the flow: no second one in a canvas.
  refused(
    addElement(layout, canvasId, { type: "block", block: "shortcuts" }),
    "max_of_type",
  );
  assert.equal(
    cannotAddElement(layout, canvasId, { type: "block", block: "shortcuts" }),
    "max_of_type",
  );
  // Stats allow four, across both.
  let next = layout;
  for (let count = 0; count < 2; count++)
    next = ok(addElement(next, canvasId, { type: "block", block: "stats" }));
  next = ok(addBlock(next, "stats"));
  assert.equal(countOfType(next, "stats"), 3);
  next = ok(addBlock(next, "stats"));
  refused(addBlock(next, "stats"), "max_of_type");
  refused(
    addElement(next, canvasId, { type: "block", block: "stats" }),
    "max_of_type",
  );
  assert.equal(
    [...layoutBlocks(next)].filter((b) => b.type === "stats").length,
    4,
  );
  // Every id is in the set, the embedded blocks' included.
  const ids = layoutIds(next);
  for (const { element } of canvasOf(next, canvasId).elements.map(
    (element) => ({ element }),
  ))
    if (element.type === "block") assert.ok(ids.has(element.config.block.id));
  assert.equal(ids.size, new Set(ids).size);
  // Removing a canvas section frees its blocks.
  const gone = ok(removeSection(next, canvasId));
  assert.equal(countOfType(gone, "stats"), 2);
});

test("blocks are not added to a canvas; a canvas is not treated as columns", () => {
  const { layout, canvasId } = withCanvas();
  refused(addBlock(layout, "heading", { columnId: canvasId }), "canvas");
  refused(updateSection(layout, canvasId, { gap: "lg" }), "canvas");
  refused(updateCanvas(layout, "mainsection", { aspect: 1 }), "canvas");
  refused(addElement(layout, "mainsection", { type: "text" }), "canvas");
  refused(addElement(layout, "nowhere", { type: "text" }), "not_found");
  // Without a place, a block still goes to the last flow section.
  const added = addBlock(layout, "heading");
  const placed = ok(added);
  assert.ok(findBlock(placed, focusOf(added))?.section.id === "mainsection");
});

test("an embedded block is configured and styled like any other, placed by its element", () => {
  const { layout, canvasId } = withCanvas();
  const added = addElement(layout, canvasId, {
    type: "block",
    block: "heading",
  });
  const next = ok(added);
  const elementId = focusOf(added);
  const embedded = findEmbeddedBlock(next, elementId);
  assert.equal(embedded, null, "the element id is not a block id");
  const element = canvasOf(next, canvasId).elements[0];
  assert.equal(element.type, "block");
  if (element.type !== "block") return;
  const blockId = element.config.block.id;
  assert.equal(findBlock(next, blockId), null, "not in any column");
  assert.equal(findEmbeddedBlock(next, blockId)?.element.id, elementId);
  const titled = ok(updateBlockConfig(next, blockId, { text: "Olá" }));
  // The input is untouched: the editor keeps it as the undo step.
  const before = findEmbeddedBlock(next, blockId)!.block;
  if (before.type === "heading") assert.equal(before.config.text, "");
  const block = findEmbeddedBlock(titled, blockId)!.block;
  if (block.type === "heading") assert.equal(block.config.text, "Olá");
  const styled = ok(updateBlockStyle(titled, blockId, { shadow: "md" }));
  assert.equal(findEmbeddedBlock(styled, blockId)!.block.style.shadow, "md");
  // Visibility is the element's.
  const hidden = ok(setBlockVisibility(styled, blockId, "mobile", false));
  assert.equal(canvasOf(hidden, canvasId).elements[0].visibility.mobile, false);
  assert.equal(
    findEmbeddedBlock(hidden, blockId)!.block.visibility.mobile,
    true,
    "the block's own flag is not what is drawn",
  );
  const everywhere = ok(setBlockHidden(hidden, blockId, true));
  assert.deepEqual(canvasOf(everywhere, canvasId).elements[0].visibility, {
    mobile: false,
    tablet: false,
    desktop: false,
  });
  // Its place, copy and removal belong to the element.
  const canvasRefusal = removeBlock(styled, blockId);
  refused(canvasRefusal, "canvas");
  if (!canvasRefusal.ok) assert.equal(canvasRefusal.detail, elementId);
  refused(duplicateBlock(styled, blockId), "canvas");
  refused(
    moveBlock(styled, blockId, { columnId: "maincolumn", before: null }),
    "canvas",
  );
  refused(stepBlock(styled, blockId, 1), "canvas");
  refused(removeBlock(styled, "ghost"), "not_found");
});

test("elements are placed, moved, resized and rotated inside the canvas", () => {
  const { layout, canvasId } = withCanvas(0.5);
  const added = addElement(layout, canvasId, {
    type: "shape",
    box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
  });
  let next = ok(added);
  const id = focusOf(added);
  const box = () => canvasOf(next, canvasId).elements[0].box;
  assert.deepEqual(box(), { x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
  // Past the edge lands against it.
  next = ok(updateElementBox(next, id, { x: 0.95 }));
  assert.deepEqual(box(), { x: 0.8, y: 0.1, w: 0.2, h: 0.2 });
  next = ok(updateElementBox(next, id, { y: 2 }));
  assert.equal(box().y, 0.3);
  // Too large shrinks to the canvas; too small grows to the minimum.
  next = ok(resizeElement(next, id, { x: 0, y: 0, w: 3, h: 3 }));
  assert.deepEqual(box(), { x: 0, y: 0, w: 1, h: 0.5 });
  next = ok(resizeElement(next, id, { x: 0.5, y: 0.2, w: 0, h: 0 }));
  assert.deepEqual(box(), {
    x: 0.5,
    y: 0.2,
    w: MIN_ELEMENT_SIZE,
    h: MIN_ELEMENT_SIZE,
  });
  // Precision is a ten-thousandth of the width.
  next = ok(updateElementBox(next, id, { x: 0.123456789, w: 0.2 }));
  assert.equal(box().x, 0.1235);
  // Group moves stop at the first member's edge.
  const second = addElement(next, canvasId, {
    type: "shape",
    box: { x: 0.7, y: 0, w: 0.2, h: 0.2 },
  });
  next = ok(second);
  const secondId = focusOf(second);
  next = ok(moveElements(next, [id, secondId], 0.5, 0.1));
  assert.equal(canvasOf(next, canvasId).elements[1].box.x, 0.8);
  assert.equal(canvasOf(next, canvasId).elements[0].box.x, 0.2235);
  refused(moveElements(next, [id, secondId], 0.5, 0), "edge");
  refused(moveElements(next, ["ghost"], 0.1, 0), "not_found");
  // Rotation folds into -180..180.
  next = ok(rotateElement(next, id, 450));
  assert.equal(canvasOf(next, canvasId).elements[0].rotation, 90);
  next = ok(rotateElement(next, id, -190));
  assert.equal(canvasOf(next, canvasId).elements[0].rotation, 170);
  assert.equal(normalizeRotation(180), 180);
  assert.equal(normalizeRotation(-180), -180);
  assert.equal(normalizeRotation(360), 0);
  next = ok(setElementOpacity(next, id, 0.03));
  assert.equal(canvasOf(next, canvasId).elements[0].opacity, 0.1);
  refused(setElementOpacity(next, id, Number.NaN), "invalid");
  // A locked element stays where it is, and says so.
  next = ok(setElementLocked(next, id, true));
  refused(updateElementBox(next, id, { x: 0 }), "locked");
  refused(rotateElement(next, id, 10), "locked");
  refused(moveElements(next, [id], 0.1, 0), "locked");
  // ...but the others in a group still move.
  next = ok(moveElements(next, [id, secondId], -0.1, 0));
  assert.equal(canvasOf(next, canvasId).elements[1].box.x, 0.7);
  next = ok(setElementLocked(next, id, false));
  next = ok(updateElementBox(next, id, { x: 0 }));
  assert.equal(box().x, 0);
});

test("the elements' order is the z-order and the reading order", () => {
  const { layout, canvasId } = withCanvas();
  let next = layout;
  const ids: string[] = [];
  for (let count = 0; count < 4; count++) {
    const added = addElement(next, canvasId, { type: "shape" });
    next = ok(added);
    ids.push(focusOf(added));
  }
  assert.deepEqual(elementIds(next, canvasId), ids);
  next = ok(reorderElement(next, ids[0], "front"));
  assert.deepEqual(elementIds(next, canvasId), [
    ids[1],
    ids[2],
    ids[3],
    ids[0],
  ]);
  next = ok(reorderElement(next, ids[0], "backward"));
  assert.deepEqual(elementIds(next, canvasId), [
    ids[1],
    ids[2],
    ids[0],
    ids[3],
  ]);
  next = ok(reorderElement(next, ids[3], "back"));
  assert.deepEqual(elementIds(next, canvasId), [
    ids[3],
    ids[1],
    ids[2],
    ids[0],
  ]);
  next = ok(reorderElement(next, ids[3], 2));
  assert.deepEqual(elementIds(next, canvasId), [
    ids[1],
    ids[2],
    ids[3],
    ids[0],
  ]);
  refused(reorderElement(next, ids[0], "forward"), "edge");
  refused(reorderElement(next, ids[1], "backward"), "edge");
  refused(reorderElement(next, "ghost", "front"), "not_found");
  // Added at an index, when asked.
  const inserted = addElement(next, canvasId, { type: "text" }, 0);
  next = ok(inserted);
  assert.equal(elementIds(next, canvasId)[0], focusOf(inserted));
});

test("duplicating, copying and pasting give fresh ids and keep the limits", () => {
  const { layout, canvasId } = withCanvas(1);
  const image = addElement(layout, canvasId, {
    type: "image",
    box: { x: 0.5, y: 0.5, w: 0.4, h: 0.4 },
  });
  let next = ok(image);
  const imageId = focusOf(image);
  const stats = addElement(next, canvasId, { type: "block", block: "stats" });
  next = ok(stats);
  const statsId = focusOf(stats);
  const doubled = duplicateElements(next, [imageId, statsId]);
  next = ok(doubled);
  assert.ok(doubled.ok && doubled.created?.length === 2);
  const order = elementIds(next, canvasId);
  // Each copy is right in front of its original.
  assert.equal(order[0], imageId);
  assert.equal(order[2], statsId);
  assert.equal(order[1], doubled.ok ? doubled.created![0] : "");
  // Offset a little, and clamped into the canvas.
  const copyBox = canvasOf(next, canvasId).elements[1].box;
  assert.deepEqual(copyBox, { x: 0.52, y: 0.52, w: 0.4, h: 0.4 });
  assert.equal(countOfType(next, "stats"), 2);
  const all = [...layoutIds(next)];
  assert.equal(new Set(all).size, all.length);
  // Four stats at most: two more copies pass, a third does not.
  next = ok(duplicateElements(next, [statsId]));
  next = ok(duplicateElements(next, [statsId]));
  refused(duplicateElements(next, [statsId]), "max_of_type");
  refused(duplicateElements(next, ["ghost"]), "not_found");

  // Copy and paste into another canvas, at the pointer.
  const other = addCanvasSection(next, { aspect: 0.5 });
  next = ok(other);
  const otherId = focusOf(other);
  const clipboard = copyElements(next, [imageId]);
  assert.ok(clipboard);
  assert.equal(clipboard.elements.length, 1);
  assert.equal(clipboard.aspect, 1);
  assert.equal(copyElements(next, ["ghost"]), null);
  const pasted = pasteElements(next, otherId, clipboard, { x: 0.1, y: 0.05 });
  next = ok(pasted);
  const landed = canvasOf(next, otherId).elements[0];
  assert.notEqual(landed.id, imageId);
  assert.deepEqual(landed.box, { x: 0.1, y: 0.05, w: 0.4, h: 0.4 });
  // Without a place: where it was, nudged, and clamped into a shorter canvas.
  next = ok(pasteElements(next, otherId, clipboard));
  assert.deepEqual(canvasOf(next, otherId).elements[1].box, {
    x: 0.52,
    y: 0.1,
    w: 0.4,
    h: 0.4,
  });
  refused(pasteElements(next, "mainsection", clipboard), "canvas");
  refused(
    pasteElements(next, otherId, { elements: [], aspect: 1 }),
    "not_found",
  );
  // A whole canvas section copies with new ids for elements and embedded blocks.
  const section = duplicateSection(next, otherId);
  next = ok(section);
  const copied = canvasOf(next, focusOf(section));
  assert.equal(copied.elements.length, 2);
  for (const element of copied.elements)
    assert.ok(!layoutIds(layout).has(element.id));
});

test("copies and pastes never land exactly on top of what is there", () => {
  const { layout, canvasId } = withCanvas(0.5);
  const added = addElement(layout, canvasId, {
    type: "shape",
    box: { x: 0.2, y: 0.1, w: 0.2, h: 0.2 },
  });
  let next = ok(added);
  const shapeId = focusOf(added);
  /** No two boxes of the canvas share a corner or a centre (within half a step). */
  const apart = (doc: ProfileLayout, id: string) => {
    const all = canvasOf(doc, id).elements.map((element) => element.box);
    all.forEach((box, index) => {
      const others = all.filter((_, other) => other !== index);
      assert.equal(spotTaken(box, others), false, JSON.stringify(box));
    });
  };
  // The same element duplicated twice: the second copy steps past the first.
  next = ok(duplicateElements(next, [shapeId]));
  next = ok(duplicateElements(next, [shapeId]));
  apart(next, canvasId);
  // Pasted again and again, with no pointer (the menu's "Colar") and at the
  // same resting pointer (Ctrl+V): each lands somewhere of its own.
  const clipboard = copyElements(next, [shapeId])!;
  for (let n = 0; n < 3; n++)
    next = ok(pasteElements(next, canvasId, clipboard));
  for (let n = 0; n < 3; n++)
    next = ok(pasteElements(next, canvasId, clipboard, { x: 0.6, y: 0.2 }));
  apart(next, canvasId);
  // The first paste at a free pointer still lands exactly there.
  const fresh = withCanvas(0.5);
  const there = ok(
    pasteElements(fresh.layout, fresh.canvasId, clipboard, { x: 0.6, y: 0.2 }),
  );
  assert.deepEqual(canvasOf(there, fresh.canvasId).elements[0].box, {
    x: 0.6,
    y: 0.2,
    w: 0.2,
    h: 0.2,
  });

  // Held against the bottom right corner, a copy cannot go further that
  // way: it steps up and across instead of sitting on its original.
  const cornered = withCanvas(0.5);
  const inCorner = addElement(cornered.layout, cornered.canvasId, {
    type: "shape",
    box: { x: 0.8, y: 0.3, w: 0.2, h: 0.2 },
  });
  const copied = ok(duplicateElements(ok(inCorner), [focusOf(inCorner)]));
  const [original, copy] = canvasOf(copied, cornered.canvasId).elements.map(
    (element) => element.box,
  );
  assert.ok(copy.x + copy.w <= 1 && copy.y + copy.h <= 0.5);
  assert.ok(
    Math.abs(original.x - copy.x - CASCADE_STEP) < 1e-9 &&
      Math.abs(original.y - copy.y - CASCADE_STEP) < 1e-9,
    "one step up and across",
  );

  // A group keeps its arrangement as it steps aside.
  const two = withCanvas(0.5);
  let pair = ok(
    addElement(two.layout, two.canvasId, {
      type: "shape",
      box: { x: 0.1, y: 0.1, w: 0.1, h: 0.1 },
    }),
  );
  pair = ok(
    addElement(pair, two.canvasId, {
      type: "shape",
      box: { x: 0.3, y: 0.1, w: 0.1, h: 0.1 },
    }),
  );
  const originals = canvasOf(pair, two.canvasId).elements.map(
    (element) => element.id,
  );
  const first = duplicateElements(pair, originals);
  pair = ok(first);
  const second = duplicateElements(pair, originals);
  pair = ok(second);
  apart(pair, two.canvasId);
  for (const outcome of [first, second]) {
    assert.ok(outcome.ok && outcome.created?.length === 2);
    if (!outcome.ok) continue;
    const [left, right] = outcome.created!.map(
      (id) =>
        canvasOf(pair, two.canvasId).elements.find(
          (element) => element.id === id,
        )!.box,
    );
    assert.equal(Math.round((right.x - left.x) * 1e4) / 1e4, 0.2);
    assert.equal(right.y, left.y);
  }
});

test("removing, hiding and the canvas's own settings", () => {
  const { layout, canvasId } = withCanvas(0.5);
  const a = addElement(layout, canvasId, {
    type: "shape",
    box: { x: 0, y: 0.3, w: 0.2, h: 0.2 },
  });
  let next = ok(a);
  const b = addElement(next, canvasId, { type: "text" });
  next = ok(b);
  const [aId, bId] = [focusOf(a), focusOf(b)];
  next = ok(setElementVisibility(next, aId, "tablet", false));
  assert.equal(canvasOf(next, canvasId).elements[0].visibility.tablet, false);
  next = ok(setElementHidden(next, bId, true));
  assert.deepEqual(canvasOf(next, canvasId).elements[1].visibility, {
    mobile: false,
    tablet: false,
    desktop: false,
  });
  refused(setElementVisibility(next, "ghost", "mobile", false), "not_found");
  // Shortening the canvas moves what would hang out, then shrinks it.
  next = ok(updateCanvas(next, canvasId, { aspect: 0.4, phone: "stack" }));
  assert.equal(canvasOf(next, canvasId).phone, "stack");
  assert.deepEqual(canvasOf(next, canvasId).elements[0].box, {
    x: 0,
    y: 0.2,
    w: 0.2,
    h: 0.2,
  });
  next = ok(updateCanvas(next, canvasId, { aspect: 0.25 }));
  assert.deepEqual(canvasOf(next, canvasId).elements[0].box, {
    x: 0,
    y: 0.05,
    w: 0.2,
    h: 0.2,
  });
  refused(updateCanvas(next, canvasId, { aspect: 5 }), "invalid");
  refused(addCanvasSection(next, { aspect: 0 }), "invalid");
  const removed = ok(removeElements(next, [aId, "ghost"]));
  assert.deepEqual(elementIds(removed, canvasId), [bId]);
  refused(removeElements(removed, ["ghost"]), "not_found");
  // A canvas counts as a section.
  let full = removed;
  while (full.sections.length < LAYOUT_LIMITS.sections)
    full = ok(addCanvasSection(full));
  refused(addCanvasSection(full), "limit");
});

test("elements stop at the per-canvas and per-profile limits", () => {
  const { layout, canvasId } = withCanvas();
  let next = layout;
  for (let count = 0; count < LAYOUT_LIMITS.elementsPerCanvas; count++)
    next = ok(addElement(next, canvasId, { type: "shape" }));
  refused(addElement(next, canvasId, { type: "shape" }), "limit");
  assert.equal(cannotAddElement(next, canvasId, { type: "shape" }), "limit");
  // Across canvases, eighty in all.
  const perCanvas = LAYOUT_LIMITS.elementsPerCanvas;
  const canvases = Math.ceil(LAYOUT_LIMITS.elements / perCanvas);
  for (let index = 1; index < canvases; index++) {
    const added = addCanvasSection(next);
    next = ok(added);
    const id = focusOf(added);
    for (let count = 0; count < perCanvas; count++) {
      const total = next.sections
        .filter((section) => section.kind === "canvas")
        .reduce(
          (sum, section) =>
            sum + (section.kind === "canvas" ? section.elements.length : 0),
          0,
        );
      const outcome = addElement(next, id, { type: "shape" });
      if (total >= LAYOUT_LIMITS.elements) {
        refused(outcome, "limit");
        return;
      }
      next = ok(outcome);
    }
  }
  assert.fail("the total should have been reached");
});

test("a blocked viewer sees a canvas only for the shortcuts it embeds", () => {
  const { layout, canvasId } = withCanvas();
  let next = ok(removeBlock(layout, "shortcuts"));
  next = ok(
    addElement(next, canvasId, { type: "text", config: { text: "oi" } }),
  );
  next = ok(addElement(next, canvasId, { type: "block", block: "shortcuts" }));
  next = ok(addElement(next, canvasId, { type: "block", block: "stats" }));
  const shown = blockedLayout(next);
  const canvas = shown.sections.find((section) => section.id === canvasId);
  assert.ok(canvas && canvas.kind === "canvas");
  assert.equal(canvas.elements.length, 1);
  assert.equal(
    canvas.elements[0].type === "block" && canvas.elements[0].config.block.type,
    "shortcuts",
  );
  assert.equal(validateLayout(shown).ok, true);
  // A canvas with nothing a blocked viewer may see is gone.
  const bare = blockedLayout(withCanvas().layout);
  assert.equal(
    bare.sections.some((section) => section.kind === "canvas"),
    false,
  );
});

test("snapping, aligning, distributing and nudging stay in canvas units", () => {
  const others = [{ x: 0.5, y: 0.1, w: 0.2, h: 0.2 }];
  // The left edge is within a hundredth of the other's left: it snaps there.
  const snapped = snapBox({ x: 0.505, y: 0.42, w: 0.1, h: 0.1 }, others, 1);
  assert.equal(snapped.box.x, 0.5);
  assert.deepEqual(snapped.guides, [{ axis: "x", at: 0.5 }]);
  // The canvas centre and edges count too, on both axes, and the nearest
  // line wins: the centre on x (0.002 away), the top edge on y (0.004).
  const centred = snapBox({ x: 0.452, y: 0.496, w: 0.1, h: 0.1 }, [], 1);
  assert.equal(centred.box.x, 0.45);
  assert.equal(centred.box.y, 0.5);
  assert.deepEqual(centred.guides, [
    { axis: "x", at: 0.5 },
    { axis: "y", at: 0.5 },
  ]);
  // Nothing near: the box comes back as it was.
  const free = snapBox({ x: 0.3, y: 0.7, w: 0.1, h: 0.1 }, others, 1);
  assert.deepEqual(free.box, { x: 0.3, y: 0.7, w: 0.1, h: 0.1 });
  assert.deepEqual(free.guides, []);
  // Never outside the canvas, whatever the snap.
  const edge = snapBox({ x: 0.95, y: 0, w: 0.1, h: 0.1 }, [], 0.5);
  assert.equal(edge.box.x, 0.9);

  const boxes = [
    { x: 0.1, y: 0.1, w: 0.2, h: 0.1 },
    { x: 0.5, y: 0.3, w: 0.1, h: 0.2 },
  ];
  assert.deepEqual(
    alignBoxes(boxes, "left", 1).map((box) => box.x),
    [0.1, 0.1],
  );
  assert.deepEqual(
    alignBoxes(boxes, "right", 1).map((box) => box.x),
    [0.4, 0.5],
  );
  assert.deepEqual(
    alignBoxes(boxes, "center", 1).map((box) => box.x),
    [0.25, 0.3],
  );
  assert.deepEqual(
    alignBoxes(boxes, "top", 1).map((box) => box.y),
    [0.1, 0.1],
  );
  assert.deepEqual(
    alignBoxes(boxes, "bottom", 1).map((box) => box.y),
    [0.4, 0.3],
  );
  assert.deepEqual(
    alignBoxes(boxes, "middle", 1).map((box) => box.y),
    [0.25, 0.2],
  );
  // One box aligns to the canvas.
  assert.equal(alignBoxes([boxes[0]], "center", 1)[0].x, 0.4);
  assert.equal(alignBoxes([boxes[0]], "bottom", 0.5)[0].y, 0.4);
  assert.deepEqual(alignBoxes([], "left", 1), []);

  const three = [
    { x: 0, y: 0, w: 0.1, h: 0.1 },
    { x: 0.8, y: 0, w: 0.2, h: 0.1 },
    { x: 0.2, y: 0, w: 0.1, h: 0.1 },
  ];
  // Equal gaps of 0.3 between 0..0.1, 0.4..0.5 and 0.8..1; the order given is kept.
  assert.deepEqual(
    distributeBoxes(three, "x", 1).map((box) => box.x),
    [0, 0.8, 0.4],
  );
  assert.deepEqual(distributeBoxes(boxes, "x", 1), boxes);

  assert.deepEqual(nudge({ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, 10, -1, 1), {
    x: 0.51,
    y: 0.499,
    w: 0.1,
    h: 0.1,
  });
  assert.equal(nudge({ x: 0.9, y: 0, w: 0.1, h: 0.1 }, 5, 0, 1).x, 0.9);
  assert.deepEqual(clampBox({ x: -1, y: -1, w: 0.5, h: 0.5 }, 0.5), {
    x: 0,
    y: 0,
    w: 0.5,
    h: 0.5,
  });
});

test("an image block takes any of the three sources and the old field is gone", () => {
  const layout = defaultLayout();
  const added = addBlock(layout, "image");
  const next = ok(added);
  const id = focusOf(added);
  ok(
    updateBlockConfig(next, id, {
      source: { kind: "screenshot", id: "AbCdEf123" },
    }),
  );
  ok(
    updateBlockConfig(next, id, { source: { kind: "cover", slug: "celeste" } }),
  );
  ok(updateBlockConfig(next, id, { source: null, alt: "Nada" }));
  refused(updateBlockConfig(next, id, { screenshot: "AbCdEf123" }), "invalid");
  assert.equal(BLOCKS.image.defaults().source, null);
  assert.equal(createBlock("image", "imageone").config.alt, "");
});
