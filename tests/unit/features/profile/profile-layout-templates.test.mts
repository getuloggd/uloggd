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
  LAYOUT_TEMPLATES,
  type SectionOutline,
} from "@/features/profile/layout/layout-templates.ts";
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

/** The columns of a section. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  return section.columns;
}

/** A section as its outline would describe it. */
const outlineOf = (section: LayoutSection): SectionOutline =>
  columnsOf(section).map((column) => column.span);

test("every template builds a valid layout with one header and fresh ids", () => {
  const seen = new Set<string>();
  // Five layouts of sections and columns; the two that opened with a canvas
  // ("poster" and "card") went with the canvas sections.
  assert.deepEqual(
    LAYOUT_TEMPLATES.map((template) => template.id),
    ["classic", "sidebar", "centered", "spotlight", "collection"],
  );
  for (const template of LAYOUT_TEMPLATES) {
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
      template.outline.map((outline) => [...outline]),
      `${template.id}: outline matches the sections`,
    );
    // Nothing a template builds is a canvas, and its page is the default's.
    assert.ok(
      built.sections.every((section) => section.kind === "flow"),
      template.id,
    );
    assert.deepEqual(built.page, defaultLayout().page, template.id);
  }
});

test("the templates that opened with a canvas are gone", () => {
  for (const id of ["poster", "card"]) {
    const outcome = applyTemplate(defaultLayout(), id);
    assert.equal(outcome.ok, false, id);
    if (!outcome.ok) assert.equal(outcome.reason, "not_found");
  }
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
  assert.deepEqual(sidebar.page, { width: "wide", density: "spacious" });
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
