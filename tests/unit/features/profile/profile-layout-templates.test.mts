import assert from "node:assert/strict";
import test from "node:test";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCKS,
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
import { LAYOUT_TEMPLATES } from "@/features/profile/layout/layout-templates.ts";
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

test("every template builds a valid layout with one header and fresh ids", () => {
  const seen = new Set<string>();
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
      built.sections.map((section) => section.columns.map((c) => c.span)),
      template.outline.map((spans) => [...spans]),
      `${template.id}: outline matches the sections`,
    );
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
    sidebar.sections.map((section) => section.columns.map((c) => c.span)),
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
    columnId: source.columns[0].id,
  });
  layout = ok(heading0);
  layout = ok(addBlock(layout, "text", { columnId: source.columns[1].id }));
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
    copy.columns.map((column) => column.span),
    [4, 8],
  );
  assert.deepEqual(
    copy.columns.map((column) => column.blocks.map((block) => block.type)),
    twice.sections[2].columns.map((column) =>
      column.blocks.map((block) => block.type),
    ),
  );
  const heading = copy.columns[0].blocks[0];
  assert.equal(heading.type, "heading");
  if (heading.type === "heading")
    assert.equal(heading.config.text, "Favoritos");
  const all = ids(twice);
  assert.equal(new Set(all).size, all.length, "every id is unique");
  const original = new Set(ids(layout));
  for (const id of [copy.id, ...copy.columns.map((c) => c.id)])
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
  const column = games.sections[2].columns[0].id;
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
