import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCKS,
  type FlowSection,
  type LayoutSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import {
  addBlock,
  addSection,
  applyTemplate,
  duplicateSection,
  findBlock,
  layoutIds,
  updateBlockConfig,
  updatePage,
  type Outcome,
} from "@/features/profile/layout/layout-operations.ts";
import {
  ALL_TEMPLATES,
  CANVAS_TEMPLATES,
  LAYOUT_TEMPLATES,
  type SectionOutline,
} from "@/features/profile/layout/layout-templates.ts";
import { layoutElements } from "@/features/profile/layout/layout-validation.ts";
import {
  layoutBlocks,
  validateLayout,
} from "@/features/profile/layout/layout-validation.ts";
import { LAYOUT_LIMITS } from "@/features/profile/layout/profile-layout.ts";

/**
 * Whole-section copies and whole-layout templates: the two edits that touch
 * many blocks at once, so the two where a duplicate id, a second header or a
 * lost configuration would come from.
 */

function ok(outcome: Outcome): ProfileLayout {
  if (!outcome.ok)
    assert.fail(`refused: ${outcome.reason} ${outcome.detail ?? ""}`);
  assert.equal(validateLayout(outcome.layout).ok, true, "result must validate");
  return outcome.layout;
}

const ids = (layout: ProfileLayout) => [...layoutIds(layout)];

/** The columns of a section that has them. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  if (section.kind !== "flow") throw new Error(`${section.id} is a canvas`);
  return section.columns;
}

/** A section as its outline would describe it. */
const outlineOf = (section: LayoutSection): SectionOutline =>
  section.kind === "canvas"
    ? { canvas: section.aspect }
    : columnsOf(section).map((column) => column.span);

test("every template builds a valid layout with one header and fresh ids", () => {
  const seen = new Set<string>();
  assert.equal(
    ALL_TEMPLATES.length,
    LAYOUT_TEMPLATES.length + CANVAS_TEMPLATES.length,
  );
  for (const template of ALL_TEMPLATES) {
    assert.ok(!seen.has(template.id), `duplicate template id ${template.id}`);
    seen.add(template.id);
    assert.equal(template.name.length, 3);
    assert.equal(template.description.length, 3);
    let counter = 0;
    const built = template.build(
      () => `t${String(++counter).padStart(5, "0")}`,
    );
    const result = validateLayout(built);
    assert.equal(
      result.ok,
      true,
      `${template.id}: ${JSON.stringify(!result.ok && result.issues)}`,
    );
    const headers = [...layoutBlocks(built)].filter(
      (block) => block.type === "identity",
    );
    assert.equal(headers.length, 1, template.id);
    assert.deepEqual(
      built.sections.map(outlineOf),
      template.outline.map((outline) =>
        Array.isArray(outline) ? [...outline] : outline,
      ),
      `${template.id}: outline matches the sections`,
    );
  }
});

test("the canvas templates place placeholders, words in the reader's language and real blocks", () => {
  for (const template of CANVAS_TEMPLATES) {
    let counter = 0;
    const id = () => `c${String(++counter).padStart(5, "0")}`;
    const built = template.build(id, "es");
    const canvas = built.sections.find((section) => section.kind === "canvas");
    assert.ok(canvas && canvas.kind === "canvas", template.id);
    // Pictures are placeholders the owner fills (an image with no source,
    // or a canvas background with no image yet): nothing drawn until then.
    const images = canvas.elements.filter(
      (element) => element.type === "image",
    );
    assert.ok(
      images.length >= 1 || canvas.background?.media === null,
      template.id,
    );
    for (const image of images)
      if (image.type === "image") assert.equal(image.config.source, null);
    // Every box lies inside the canvas.
    for (const element of canvas.elements) {
      assert.ok(element.box.x + element.box.w <= 1 + 1e-9, element.id);
      assert.ok(
        element.box.y + element.box.h <= canvas.aspect + 1e-9,
        element.id,
      );
    }
    // Words follow the locale asked for.
    const words = canvas.elements.flatMap((element) =>
      element.type === "text" ? [element.config.text] : [],
    );
    assert.ok(words.length >= 1, template.id);
    const portuguese = template
      .build(() => `p${String(++counter).padStart(5, "0")}`, "pt-BR")
      .sections.flatMap((section) =>
        section.kind === "canvas"
          ? section.elements.flatMap((element) =>
              element.type === "text" ? [element.config.text] : [],
            )
          : [],
      );
    assert.notDeepEqual(words, portuguese, `${template.id} is translated`);
    // The embedded blocks count like any other: one of each here.
    const embedded = [...layoutElements(built)].filter(
      ({ element }) => element.type === "block",
    );
    assert.ok(embedded.length >= 1, template.id);
  }
});

/** Whether two boxes overlap at all. */
const overlap = (
  a: { x: number; y: number; w: number; h: number },
  b: { x: number; y: number; w: number; h: number },
) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

test("every canvas template reads in every theme, with or without its pictures", () => {
  // Text has no colour of its own: it is the theme's, turned light only by
  // a background picture darkened enough. So no words sit on a shape that
  // is more than a faint tint (a shape cannot tone what is over it), and a
  // background waiting for its picture is already darkened past the half
  // that tones it dark, so the words turn light the moment one is chosen
  // and read as on the page until then.
  for (const template of CANVAS_TEMPLATES) {
    let counter = 0;
    const built = template.build(
      () => `r${String(++counter).padStart(5, "0")}`,
      "pt-BR",
    );
    for (const section of built.sections) {
      if (section.kind !== "canvas") continue;
      if (section.background) {
        assert.equal(section.background.tone, "auto", template.id);
        assert.ok(section.background.dim >= 50, template.id);
      }
      section.elements.forEach((element, index) => {
        if (element.type !== "text" && element.type !== "block") return;
        if (element.type === "text")
          for (const key of ["color", "background"])
            assert.equal(key in element.config, false, `${template.id} ${key}`);
        for (const under of section.elements.slice(0, index)) {
          if (under.type !== "shape" || !overlap(under.box, element.box))
            continue;
          assert.ok(
            under.config.fill === null || under.opacity <= 0.2,
            `${template.id}: words over a solid shape`,
          );
        }
      });
    }
  }
});

test("applying a canvas template keeps the owner's header and takes the locale", () => {
  const layout = ok(
    updateBlockConfig(defaultLayout(), "identity", { bio: false }),
  );
  const poster = ok(applyTemplate(layout, "poster", "en"));
  const header = findBlock(poster, "identity");
  assert.ok(header && header.block.type === "identity");
  if (header.block.type === "identity")
    assert.equal(header.block.config.bio, false);
  const words = poster.sections.flatMap((section) =>
    section.kind === "canvas"
      ? section.elements.flatMap((element) =>
          element.type === "text" ? [element.config.text] : [],
        )
      : [],
  );
  assert.deepEqual(words, ["Playing since forever"]);
});

test("a template keeps the owner's header and page, and nothing else", () => {
  let layout = defaultLayout();
  layout = ok(
    updateBlockConfig(layout, "identity", { bio: false, social: false }),
  );
  layout = ok(updatePage(layout, { width: "wide", density: "spacious" }));
  const sidebar = ok(applyTemplate(layout, "sidebar"));
  const header = findBlock(sidebar, "identity");
  assert.ok(header, "the header keeps its identity");
  assert.equal(header.block.type, "identity");
  if (header.block.type === "identity") {
    assert.equal(header.block.config.bio, false);
    assert.equal(header.block.config.social, false);
    // The template decides the header's shape.
    assert.equal(header.block.config.variant, "card");
  }
  assert.deepEqual(sidebar.page, {
    width: "wide",
    density: "spacious",
    background: null,
  });
  assert.deepEqual(
    sidebar.sections.map((section) => columnsOf(section).map((c) => c.span)),
    [[4, 8], [12]],
  );
  // Nothing else from the old layout survives under its old id.
  const before = new Set(ids(layout));
  for (const id of ids(sidebar))
    if (id !== "identity") assert.ok(!before.has(id), `reused id ${id}`);
  // The input is untouched, so undo can put it back.
  assert.equal(defaultLayout().sections.length, layout.sections.length);
});

test("applying an unknown template is refused", () => {
  const outcome = applyTemplate(defaultLayout(), "nope");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) assert.equal(outcome.reason, "not_found");
});

test("a section is duplicated whole, right after itself, with new ids", () => {
  let layout = ok(addSection(defaultLayout(), [4, 8], 2));
  const source = layout.sections[2];
  const heading0 = addBlock(layout, "heading", {
    columnId: columnsOf(source)[0].id,
  });
  layout = ok(heading0);
  layout = ok(addBlock(layout, "text", { columnId: columnsOf(source)[1].id }));
  layout = ok(
    updateBlockConfig(layout, heading0.ok ? heading0.focus! : "", {
      text: "Favoritos",
    }),
  );
  const outcome = duplicateSection(layout, source.id);
  const twice = ok(outcome);
  assert.equal(twice.sections.length, layout.sections.length + 1);
  const copy = twice.sections[3];
  assert.ok(outcome.ok && outcome.focus === copy.id);
  assert.deepEqual(
    columnsOf(copy).map((column) => column.span),
    [4, 8],
  );
  assert.deepEqual(
    columnsOf(copy).map((column) => column.blocks.map((block) => block.type)),
    columnsOf(twice.sections[2]).map((column) =>
      column.blocks.map((block) => block.type),
    ),
  );
  const heading = columnsOf(copy)[0].blocks[0];
  assert.equal(heading.type, "heading");
  if (heading.type === "heading")
    assert.equal(heading.config.text, "Favoritos");
  const all = ids(twice);
  assert.equal(new Set(all).size, all.length, "every id is unique");
  const original = new Set(ids(layout));
  for (const id of [copy.id, ...columnsOf(copy).map((c) => c.id)])
    assert.ok(!original.has(id));
});

test("a section holding a single-instance block is refused whole", () => {
  const outcome = duplicateSection(defaultLayout(), "headersection");
  assert.equal(outcome.ok, false);
  if (!outcome.ok) {
    assert.equal(outcome.reason, "max_of_type");
    assert.ok(outcome.detail && BLOCKS[outcome.detail as "identity"].max === 1);
  }
  const missing = duplicateSection(defaultLayout(), "nowhere");
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.reason, "not_found");
});

test("duplicating stops at the section and per-type limits", () => {
  let layout = defaultLayout();
  while (layout.sections.length < LAYOUT_LIMITS.sections)
    layout = ok(addSection(layout));
  const full = duplicateSection(layout, layout.sections.at(-1)!.id);
  assert.equal(full.ok, false);
  if (!full.ok) assert.equal(full.reason, "limit");

  // Games allow six: a section with four cannot be copied.
  let games = ok(addSection(defaultLayout(), [12], 2));
  const column = columnsOf(games.sections[2])[0].id;
  for (let count = 0; count < 4; count++) games = ok(addGames(games, column));
  const refused = duplicateSection(games, games.sections[2].id);
  assert.equal(refused.ok, false);
  if (!refused.ok) {
    assert.equal(refused.reason, "max_of_type");
    assert.equal(refused.detail, "games");
  }
});

function addGames(layout: ProfileLayout, columnId: string): Outcome {
  return addBlock(layout, "games", { columnId });
}
